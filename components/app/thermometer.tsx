import { AXIS_LABELS } from "@/lib/scan/labels";
import { AXES, type AxisWord, type ThermometerResult } from "@/lib/visa-engine/types";

const WORD_TONE: Record<AxisWord, string> = {
  Sólido: "text-petroleo",
  Mejorable: "text-alerta",
  Revisar: "text-riesgo",
};

export function Thermometer({
  result,
  compact = false,
}: {
  result: ThermometerResult;
  compact?: boolean;
}) {
  return (
    <section
      aria-labelledby="thermo-h"
      className="rounded-[22px] border border-linea bg-blanco p-5 md:p-6"
    >
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 id="thermo-h" className="text-[20px] tracking-[-0.02em]">
          Tu Termómetro
        </h2>
        <p className="text-[13px] text-tinta-2">Se mueve con cada respuesta</p>
      </div>
      <dl className={"mt-5 grid gap-4 " + (compact ? "" : "md:grid-cols-2")}>
        {AXES.map((axis) => {
          const word = result.axes[axis].word;
          return (
            <div key={axis} className="border-t border-linea pt-3">
              <dt className="text-[14px] text-tinta-2">{AXIS_LABELS[axis]}</dt>
              <dd className={"mt-1 text-[22px] font-semibold tracking-[-0.02em] " + WORD_TONE[word]}>
                {word}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
