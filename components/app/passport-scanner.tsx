"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { VkIcon } from "@/components/app/visual-kit";
import {
  codeBand,
  frameToSource,
  looksLikeCodes,
  measureQuality,
  nextHint,
  SCAN_HINTS,
  type ScanHint,
} from "@/lib/mrz/capture";
import { createCollector, type CollectedFields, type Collector } from "@/lib/mrz/collect";
import {
  canvasFromFile,
  canvasFromVideo,
  cropCanvas,
  readPhoto,
  type MrzOcrResult,
  type MrzReader,
} from "@/lib/mrz/ocr";

type Phase = "starting" | "live" | "reading" | "success" | "failed" | "blocked" | "missing";

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };

const READ_PAUSE_MS = 180;
const SUCCESS_HOLD_MS = 900;
/** A hand shakes, so one tap keeps a few frames and the best one counts. */
const PHOTO_FRAMES = 3;

/** The photo may be perfect here, so nobody is told to take a better one. */
const NOT_LOADED = { title: "El lector no cargó", text: "Revisa tu conexión e inténtalo de nuevo." };

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function PassportScanner({
  getReader,
  onRead,
  onManual,
  onVision,
}: {
  /** Shared with the step before, where the reader starts to load. Fails when it cannot load. */
  getReader: () => Promise<MrzReader>;
  onRead: (fields: CollectedFields, page: HTMLCanvasElement) => void;
  onManual: () => void;
  /** Present only when the external reader is configured. Resolves to an error message, or null when it worked. */
  onVision?: (page: HTMLCanvasElement) => Promise<string | null>;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** What every frame and photo of this try has shown so far. */
  const collectorRef = useRef<Collector>(createCollector());
  const pageRef = useRef<HTMLCanvasElement | null>(null);
  const aliveRef = useRef(true);

  const [phase, setPhase] = useState<Phase>("starting");
  const [hint, setHint] = useState<ScanHint>("place");
  const [attempt, setAttempt] = useState(0);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ title: string; text: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [hasPage, setHasPage] = useState(false);

  useEffect(() => {
    aliveRef.current = true;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      aliveRef.current = false;
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPhase("missing");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // The code letters are 3 mm tall, so the default 640 px stream is not enough to read them.
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const capabilities = track?.getCapabilities?.() as TorchCapabilities | undefined;
        setTorch(capabilities?.torch ? false : null);
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (!cancelled) setPhase((current) => (current === "starting" ? "live" : current));
      } catch (error) {
        if (cancelled) return;
        const name = error instanceof DOMException ? error.name : "";
        const next: Phase = name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "missing";
        setPhase((current) => (current === "starting" ? next : current));
      }
    }
    void start();
    // Phones end the camera when the browser goes to the background.
    function resume() {
      if (document.visibilityState !== "visible") return;
      if (streamRef.current?.getVideoTracks().some((track) => track.readyState === "ended")) {
        setPhase("starting");
        setAttempt((value) => value + 1);
      }
    }
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", resume);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [attempt]);

  const grab = useCallback(() => {
    const video = videoRef.current;
    const stage = stageRef.current;
    const frame = frameRef.current;
    if (!video?.videoWidth || !stage || !frame) return null;
    const source = canvasFromVideo(video);
    const page = frameToSource(
      frame.getBoundingClientRect(),
      stage.getBoundingClientRect(),
      source.width,
      source.height,
    );
    return { source, page, band: codeBand(page, source.width, source.height) };
  }, []);

  const finish = useCallback(
    async (fields: CollectedFields, page: HTMLCanvasElement) => {
      videoRef.current?.pause();
      setPhase("success");
      navigator.vibrate?.(60);
      await wait(SUCCESS_HOLD_MS);
      if (aliveRef.current) onRead(fields, page);
    },
    [onRead],
  );

  useEffect(() => {
    if (phase !== "live") return;
    let stopped = false;
    async function watch() {
      const collector = collectorRef.current;
      let failed = 0;
      let frames = 0;
      let sawCodes = false;
      let reader: MrzReader;
      try {
        reader = await getReader();
      } catch {
        if (!stopped) {
          setFailure(NOT_LOADED);
          setPhase("failed");
        }
        return;
      }
      setReady(true);
      while (!stopped) {
        const shot = grab();
        if (!shot) {
          await wait(READ_PAUSE_MS);
          continue;
        }
        const sample = cropCanvas(shot.source, shot.band);
        const pixels = sample.getContext("2d")!.getImageData(0, 0, sample.width, sample.height);
        const quality = measureQuality(pixels);
        let result: MrzOcrResult;
        try {
          result = await reader.read(shot.source, shot.band, frames % 3 === 2 ? "plain" : "flat");
          frames += 1;
        } catch {
          if (!stopped) {
            setFailure(NOT_LOADED);
            setPhase("failed");
          }
          return;
        }
        if (stopped) return;
        collector.add(result);
        const fields = collector.read();
        if (fields) {
          await finish(fields, cropCanvas(shot.source, shot.page));
          return;
        }
        const seen = result.ok || looksLikeCodes(result.rawText);
        failed = result.ok || seen !== sawCodes ? 0 : failed + 1;
        sawCodes = seen;
        setHint(nextHint(quality, seen, failed));
        await wait(READ_PAUSE_MS);
      }
    }
    void watch();
    return () => {
      stopped = true;
    };
  }, [phase, getReader, grab, finish]);

  async function readStill(photos: HTMLCanvasElement[], page: HTMLCanvasElement, band?: ReturnType<typeof codeBand>) {
    pageRef.current = page;
    setHasPage(true);
    setFailure(null);
    setPhase("reading");
    try {
      const reader = await getReader();
      if (!aliveRef.current) return;
      setReady(true);
      const fields = await readPhoto(reader, photos, band, collectorRef.current);
      if (!aliveRef.current) return;
      if (fields) {
        await finish(fields, page);
        return;
      }
      setFailure({ title: "No pudimos leerlo", text: "Deben verse completas las dos líneas de letras y números de abajo, sin reflejos." });
    } catch {
      if (!aliveRef.current) return;
      setFailure(NOT_LOADED);
    }
    setPhase("failed");
  }

  async function takePhoto() {
    const shot = grab();
    if (!shot) return;
    setPhase("reading");
    const photos = [shot.source];
    while (photos.length < PHOTO_FRAMES) {
      await wait(READ_PAUSE_MS);
      const next = grab();
      if (!next) break;
      photos.push(next.source);
    }
    videoRef.current?.pause();
    await readStill(photos, cropCanvas(shot.source, shot.page), shot.band);
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    videoRef.current?.pause();
    try {
      if (!file.type.startsWith("image/")) throw new Error("not an image");
      const photo = await canvasFromFile(file);
      setPhotoUrl(photo.toDataURL("image/jpeg", 0.8));
      collectorRef.current = createCollector();
      await readStill([photo], photo);
    } catch {
      setHasPage(false);
      setFailure({ title: "No pudimos abrirla", text: "Usa una foto JPG o PNG del pasaporte." });
      setPhase("failed");
    }
  }

  function retry() {
    collectorRef.current = createCollector();
    setPhotoUrl(null);
    setFailure(null);
    setHint("place");
    setHasPage(false);
    if (streamRef.current?.getVideoTracks().some((track) => track.readyState === "live")) {
      void videoRef.current?.play().catch(() => undefined);
      setPhase("live");
      return;
    }
    setPhase("starting");
    setAttempt((value) => value + 1);
  }

  async function sendToVision() {
    const page = pageRef.current;
    if (!page || !onVision) return;
    setPhase("reading");
    const message = await onVision(page);
    if (!aliveRef.current || !message) return;
    setFailure({ title: "No pudimos leerlo", text: message });
    setPhase("failed");
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }

  const noCamera = phase === "blocked" || phase === "missing";
  const message =
    phase === "success"
      ? "Listo, lo leímos"
      : phase === "reading"
        ? ready
          ? "Leyendo tu pasaporte"
          : "Preparando el lector"
        : phase === "starting"
          ? "Abriendo la cámara"
          : phase === "live"
            ? SCAN_HINTS[hint]
            : "";

  return (
    <div className="ps-stage" ref={stageRef} data-phase={phase} data-hint={hint}>
      <h1 className="ps-sr">Escanea tu pasaporte</h1>
      <video ref={videoRef} className="ps-video" playsInline muted autoPlay aria-hidden="true" />
      {photoUrl ? (
        // Local preview only; the image never leaves the device on this path.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ps-photo" src={photoUrl} alt="Foto que elegiste" />
      ) : null}

      <div className="ps-top">
        <Link href="/cuenta" className="ps-round" aria-label="Salir">
          <VkIcon name="close" size={22} />
        </Link>
        {torch !== null && phase === "live" ? (
          <button
            type="button"
            className="ps-round"
            aria-label="Linterna"
            aria-pressed={torch}
            onClick={() => void toggleTorch()}
          >
            <VkIcon name="torch" size={22} />
          </button>
        ) : null}
      </div>

      {noCamera ? (
        <div className="ps-empty">
          <span className="ps-empty-icon">
            <VkIcon name="camera" size={32} />
          </span>
          <h2>{phase === "blocked" ? "Activa la cámara" : "No encontramos una cámara"}</h2>
          <p>
            {phase === "blocked"
              ? "Permite la cámara para este sitio en los ajustes de tu navegador."
              : "Usa una foto del pasaporte o escribe los datos."}
          </p>
          <div className="ps-empty-actions">
            {phase === "blocked" ? (
              <button type="button" className="ps-btn primary" onClick={retry}>
                Intentar de nuevo
              </button>
            ) : null}
            <button
              type="button"
              className={`ps-btn${phase === "missing" ? " primary" : ""}`}
              onClick={() => fileRef.current?.click()}
            >
              Subir una foto
            </button>
            <button type="button" className="ps-btn quiet" onClick={onManual}>
              Escribir los datos a mano
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="ps-message" role="status">
            {message}
          </p>
          <div className="ps-frame" ref={frameRef}>
            <svg className="ps-ghost" viewBox="0 0 125 88" aria-hidden="true">
              <rect x="8" y="14" width="31" height="40" rx="3" />
              <circle cx="23.5" cy="29" r="6.5" />
              <path d="M12.5 53.5c1.4-7.6 5-11.6 11-11.6s9.6 4 11 11.6" />
              <path d="M48 19h36M48 30h58M48 41h44M48 52h52" />
              <path className="codes" d="M8 70h109M8 78h109" />
            </svg>
            {phase === "success" ? (
              <span className="ps-done">
                <VkIcon name="check" size={40} />
              </span>
            ) : null}
          </div>
          <div className="ps-bottom">
            {phase === "failed" ? null : (
                <div className="ps-controls">
                  <button
                    type="button"
                    className="ps-side"
                    disabled={phase === "reading" || phase === "success"}
                    onClick={() => fileRef.current?.click()}
                  >
                    <span>
                      <VkIcon name="image" size={24} />
                    </span>
                    Galería
                  </button>
                  <button
                    type="button"
                    className="ps-shutter"
                    aria-label="Tomar foto del pasaporte"
                    disabled={phase !== "live"}
                    onClick={() => void takePhoto()}
                  />
                  <button
                    type="button"
                    className="ps-side"
                    aria-label="Escribir los datos a mano"
                    disabled={phase === "success"}
                    onClick={onManual}
                  >
                    <span>
                      <VkIcon name="edit" size={24} />
                    </span>
                    A mano
                  </button>
                </div>
            )}
          </div>
        </>
      )}

      {phase === "failed" ? (
        <div className="ps-sheet" role="alert">
          <h2>{failure?.title}</h2>
          <p>{failure?.text}</p>
          <button type="button" className="pp-btn-primary" onClick={retry}>
            Intentar de nuevo
          </button>
          <button type="button" className="pp-btn-secondary" onClick={onManual}>
            Escribir los datos a mano
          </button>
          {onVision && hasPage ? (
            <p className="ps-vision">
              ¿La foto se ve bien? La inteligencia artificial puede leerla. Para eso tenemos que enviarle la foto.{" "}
              <button type="button" className="pp-link-btn" onClick={() => void sendToVision()}>
                Leer con inteligencia artificial
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      <input
        ref={fileRef}
        className="ps-sr"
        type="file"
        accept="image/*"
        aria-label="Foto del pasaporte"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void pickPhoto(file);
        }}
      />
    </div>
  );
}
