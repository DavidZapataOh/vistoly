import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

const BANNED = ["1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo"];

async function assertBannedCopyAbsent(page: Page) {
  const text = await page.locator("body").innerText();
  for (const phrase of BANNED) {
    expect(text).not.toContain(phrase);
  }
  expect(text).not.toMatch(/\d+\s*%\s*(de\s+)?aprobaci[oó]n/i);
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

async function continueStep(page: Page) {
  await page.getByRole("button", { name: /Continuar|Ver mi diagnóstico/ }).click();
}

async function completeScan(page: Page) {
  await page.getByRole("button", { name: /Turismo o vacaciones/ }).click();
  await continueStep(page);
  await expect(page.getByRole("heading", { name: "¿Cuánto tiempo planeas quedarte?" })).toBeVisible();
  await page.getByRole("button", { name: /1 a 2 semanas/ }).click();
  await continueStep(page);
  await page.getByRole("button", { name: /Solo o sola/ }).click();
  await continueStep(page);
  await page.getByRole("button", { name: /Empleado con contrato/ }).click();
  await continueStep(page);
  await page.getByRole("button", { name: /2 a 5 años/ }).click();
  await continueStep(page);
  await page.getByRole("button", { name: /Yo con mis ingresos/ }).click();
  await continueStep(page);
  await expect(page.getByRole("heading", { name: "¿Qué te hace volver después del viaje?" })).toBeVisible();
  await page.getByRole("button", { name: /Trabajo o negocio activo/ }).click();
  await page.getByRole("button", { name: /Familia o hijos en Colombia/ }).click();
  await continueStep(page);
  await page.getByRole("button", { name: /Latinoamérica o el Caribe/ }).click();
  await continueStep(page);
  await page.getByRole("button", { name: /Es mi primera vez aplicando/ }).click();
  await page.getByRole("button", { name: /Ver mi diagnóstico/ }).click();
}

async function dispatchInstallPrompt(page: Page) {
  await expect
    .poll(async () => {
      await page.evaluate(() => {
        const event = new Event("beforeinstallprompt");
        Object.assign(event, {
          prompt: async () => undefined,
          userChoice: Promise.resolve({ outcome: "dismissed" }),
        });
        window.dispatchEvent(event);
      });
      return page.getByRole("heading", { name: "Instala Vistoly" }).count();
    })
    .toBeGreaterThan(0);
}

const radarSubscription = {
  id: "radar-1",
  groupId: "group-1",
  status: "awaiting_confirmation",
  mode: "alert_only",
  countryCode: "es-co",
  consulateFacilityId: 25,
  ascFacilityId: 26,
  needsAsc: true,
  scheduleId: "12345678",
  currentAppointmentDate: "2027-06-15",
  targetMinDate: "2027-01-10",
  targetMaxDate: "2027-05-01",
  checksLast24h: 2,
  loginsLast24h: 1,
  consecutiveEmptyCount: 0,
  lastCheckedAt: "2026-12-27T12:00:00.000Z",
  nextCheckAt: "2026-12-27T12:16:00.000Z",
  cooldownUntil: null,
  lastVerifiedDate: null,
  pendingSlotDate: "2027-03-04",
  pendingSlotTime: "08:15",
  pendingAscDate: null,
  pendingAscTime: null,
  pendingExpiresAt: "2026-12-28T12:00:00.000Z",
  mandateConsentId: "consent-1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-27T12:00:00.000Z",
};

test("affiliate visit stores vistoly_ref and the scanner reaches resultado", async ({ page }) => {
  await page.route("**/a/ANDES01", async (route) => {
    await route.fulfill({
      status: 302,
      headers: {
        location: "/escaner",
        "set-cookie": "vistoly_ref=andes01.signed; Path=/; HttpOnly; SameSite=Lax",
      },
    });
  });

  await page.goto("/a/ANDES01");
  await expect(page).toHaveURL(/\/escaner/);
  const cookies = await page.context().cookies();
  expect(cookies.some((cookie) => cookie.name === "vistoly_ref" && cookie.value.includes("andes01"))).toBe(true);

  await completeScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  await expect(page.locator("h1.scan-verdict-title")).toBeVisible();
  await expect(page.getByRole("link", { name: /Empezar mi trámite/ })).toHaveAttribute(
    "href",
    "/cuenta?next=/expediente",
  );
  await assertBannedCopyAbsent(page);
});

test("sensitive consent, passport, expediente, ds160, and Bold sandbox checkout stay gated", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await grantPermanentE2eSession(page);
  await page.goto("/pasaporte");
  await expect(page.getByRole("heading", { name: "Antes de leer tu pasaporte" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" })).toBeDisabled();
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly a tratar los datos sensibles/ }).check();
  await expect(page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" })).toBeEnabled();
  await page.getByRole("button", { name: "Escribir los datos a mano" }).click();
  await expect(page.getByRole("heading", { name: "Escribe los datos de tu pasaporte" })).toBeVisible();

  await page.goto("/expediente");
  await expect(page.getByRole("heading", { name: "Tu expediente, por secciones" })).toBeVisible();

  await page.goto("/ds160");
  await expect(page.getByRole("heading", { name: "Tu guía para el DS-160" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /terminas tus respuestas y pagas/ })).toBeVisible({ timeout: 15_000 });

  await page.addInitScript(() => {
    window.localStorage.setItem(
      "vistoly.scan.v1",
      JSON.stringify({
        answers: { purpose: "tourism", durationDays: 12, ties: ["work"] },
        cardId: null,
        personalConsent: true,
        sensitiveConsent: true,
        updatedAt: "2026-12-18T00:00:00.000Z",
      }),
    );
  });
  await page.route("**/api/consent", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ datos_personales: true, datos_sensibles: true }),
      });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/checkout/sandbox", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ redirectTo: "/ds160" }),
    });
  });
  await page.route(/\/api\/checkout(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ready: true, paid: false, personalConsentGranted: true }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        orderId: "ord-1",
        reference: "REF1",
        amountCop: 199000,
        checkoutUrl: "/checkout/sandbox?order=ord-1&ref=REF1",
        sandboxReady: true,
      }),
    });
  });

  await page.goto("/checkout");
  await expect(page.getByRole("heading", { name: "Pagas hoy" })).toBeVisible();
  await page.getByRole("button", { name: /Pagar \$[\s\u00a0]*199\.000/ }).click();
  await expect(page).toHaveURL(/\/checkout\/sandbox/);
  await expect(page.getByRole("heading", { name: "Pago sandbox" })).toBeVisible();
  await expect(page.getByText("Bold")).toHaveCount(0);
  const simulate = page.getByRole("button", { name: "Simular pago aprobado" });
  await expect(simulate).toBeEnabled();
  await expect(async () => {
    if (!page.url().includes("/ds160")) {
      await simulate.click();
    }
    await expect(page).toHaveURL(/\/ds160/);
  }).toPass({ timeout: 15_000 });
  await assertBannedCopyAbsent(page);
});

test("radar mandate, mock earlier slot, and one-time COP 100.000 charge stay explicit", async ({ page }) => {
  await grantPermanentE2eSession(page);
  let radarState: Record<string, unknown> = {
    groupId: "group-1",
    radarPaidAt: null,
    subscription: null,
    events: [],
    mandateActive: false,
  };

  await page.route("**/api/radar", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { mandateAccepted?: boolean; aisPassword?: string };
      expect(body.mandateAccepted).toBe(true);
      expect(body.aisPassword).toBe("AisSecret!99");
      radarState = {
        groupId: "group-1",
        radarPaidAt: null,
        subscription: radarSubscription,
        events: [
          { id: "e1", eventType: "mandate_granted", payload: {}, createdAt: "2026-12-27T12:00:00.000Z" },
          { id: "e2", eventType: "slot_found", payload: {}, createdAt: "2026-12-27T12:05:00.000Z" },
        ],
        mandateActive: true,
      };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(radarState),
    });
  });

  await page.route("**/api/radar/confirm", async (route) => {
    radarState = {
      groupId: "group-1",
      radarPaidAt: null,
      subscription: {
        ...radarSubscription,
        status: "rescheduled",
        lastVerifiedDate: "2027-03-04",
        pendingSlotDate: null,
      },
      events: [
        { id: "e3", eventType: "reschedule_verified", payload: {}, createdAt: "2026-12-27T12:10:00.000Z" },
        { id: "e4", eventType: "charge_created", payload: { amountCop: 100000 }, createdAt: "2026-12-27T12:10:01.000Z" },
      ],
      mandateActive: true,
      radarCheckoutUrl: "/checkout/sandbox?order=radar-1&ref=RADAR100",
    };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        checkoutUrl: "/checkout/sandbox?order=radar-1&ref=RADAR100",
        amountCop: 100000,
      }),
    });
  });

  await page.goto("/radar");
  await expect(page.getByRole("heading", { name: "Vigila un cupo más cercano" })).toBeVisible();
  await page.locator("details.vk-disclosure summary", { hasText: "Leer mandato completo" }).click();
  await expect(page.getByText(/COP 100\.000 por grupo/).first()).toBeVisible();
  await expect(page.locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(page.getByLabel("Fecha actual de la cita")).toHaveAttribute("placeholder", "dd/mm/aaaa");
  await page.getByLabel("Fecha actual de la cita").fill("15/06/2027");
  await page.getByLabel("Número de programación AIS").fill("12345678");
  await page.getByLabel("Desde").fill("10/01/2027");
  await page.getByLabel("Hasta").fill("01/05/2027");
  await page.getByLabel("Correo de AIS").fill("viajero@correo.com");
  await page.getByLabel("Contraseña de AIS").fill("AisSecret!99");
  await page.locator('input[type="checkbox"]').check();
  await page.getByRole("button", { name: "Activar radar" }).click();
  await expect(page.getByRole("button", { name: "Confirmar cita" })).toBeVisible();
  await expect(page.getByText("4 de marzo de 2027").first()).toBeVisible();
  await page.getByRole("button", { name: "Confirmar cita" }).click();
  await expect(page.getByText("Cita verificada en AIS")).toBeVisible();
  await expect(page.getByText("Cobro único del radar creado")).toBeVisible();
  await expect(page.getByText("4 de marzo de 2027").first()).toBeVisible();
  await assertBannedCopyAbsent(page);
});

test("grupo private adult invite, privacy isolation, and six-member cap", async ({ page }) => {
  await page.route("**/api/grupo", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        members: [
          {
            travelerId: "t1",
            role: "titular",
            roleLabel: "Titular",
            isMinor: false,
            name: "Titular",
            initials: "TI",
            canReadAnswers: true,
            completionPercent: 20,
            progress: { chapters_done: 2, chapters_total: 10 },
          },
          {
            travelerId: "t2",
            role: "acompanante",
            roleLabel: "Acompañante",
            isMinor: false,
            name: "Acompañante",
            initials: "AC",
            canReadAnswers: false,
            completionPercent: 40,
            progress: { chapters_done: 4, chapters_total: 10 },
          },
        ],
        pricing: { people: 2, serviceTotalCop: 348000, consularFeeUsd: 370, firstPersonCop: 199000 },
        capacity: { used: 2, max: 6 },
        invites: [],
      }),
    });
  });
  await page.route("**/api/groups/invites", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: "inv_live_demo",
        inviteUrl: "/grupo/invitacion/inv_live_demo",
        invitedLabel: "Hermana",
      }),
    });
  });

  await grantPermanentE2eSession(page);
  await page.goto("/grupo");
  await expect(page.getByText("2 / 6")).toBeVisible();
  await expect(page.getByText("Solo ves el avance. Sus respuestas son privadas.")).toBeVisible();
  await page.getByRole("button", { name: /Invitar adulto con enlace privado/ }).click();
  await page.getByLabel("Etiqueta para reconocer a esta persona").fill("Hermana");
  await page.getByRole("button", { name: "Crear enlace privado" }).click();
  await expect(page.getByText("Enlace de un solo uso:")).toBeVisible();
  await expect(page.getByText("/grupo/invitacion/inv_live_demo")).toBeVisible();

  await page.unroute("**/api/grupo");
  await page.route("**/api/grupo", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        members: Array.from({ length: 6 }, (_, index) => ({
          travelerId: `t${index + 1}`,
          role: index === 0 ? "titular" : "acompanante",
          roleLabel: index === 0 ? "Titular" : "Acompañante",
          isMinor: false,
          name: index === 0 ? "Titular" : "Acompañante",
          initials: index === 0 ? "TI" : "AC",
          canReadAnswers: index === 0,
          completionPercent: 10,
          progress: { chapters_done: 1, chapters_total: 10 },
        })),
        pricing: { people: 6, serviceTotalCop: 944000, consularFeeUsd: 1110, firstPersonCop: 199000 },
        capacity: { used: 6, max: 6 },
        invites: [],
      }),
    });
  });
  await page.reload();
  await expect(page.getByText("6 / 6")).toBeVisible();
  await expect(page.getByRole("button", { name: /Invitar adulto con enlace privado/ })).toHaveCount(0);
  await assertBannedCopyAbsent(page);
});

test("agency portal shows a zero-PII funnel and commission ledger", async ({ page }) => {
  await page.route("**/api/agency", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        needsOnboarding: false,
        agency: { name: "Viajes Andes", rntNumber: "123456", referralCode: "ANDES01", commissionRateBps: 2000, brandAccentHex: null, status: "active" },
        referralUrl: "https://vistoly.com/a/ANDES01",
        qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
        kpis: { attributedClients: 1, inProgress: 0, paid: 1, commissionTotalCop: 39800 },
        clients: [
          {
            clientCode: "VIS-ABC123",
            peopleCount: 3,
            stage: "pagado",
            completionPercent: 100,
            ds160Paid: true,
            radarStatus: "none",
            attributedAt: "2026-12-01T00:00:00.000Z",
            lastActivityAt: "2026-12-20T00:00:00.000Z",
          },
        ],
        commissions: [{ id: "c1", orderAmountCop: 199000, commissionCop: 39800, status: "accrued" }],
      }),
    });
  });

  await page.goto("/agencia");
  await expect(page.getByRole("heading", { name: "Viajes Andes" })).toBeVisible();
  await expect(page.getByText("VIS-ABC123")).toBeVisible();
  await expect(page.getByText("Comisiones acumuladas")).toBeVisible();
  await expect(page.getByText("COP 39.800").first()).toBeVisible();
  await expect(page.getByText(/Comisión de 20 %: COP 39\.800 sobre el trámite de COP 199\.000/)).toBeVisible();
  const body = await page.locator("body").innerText();
  expect(body).not.toMatch(/@|pasaporte|AO123456|laura\.perez/i);
  await assertBannedCopyAbsent(page);
});

test("offline, manifest, and service worker responses stay public and safe", async ({ page, request }) => {
  const offline = await page.goto("/offline");
  expect(offline?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "No hay conexión" })).toBeVisible();
  await expect(page.getByText(/datos sensibles de visa nunca se guardan/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);

  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const payload = (await manifest.json()) as {
    name: string;
    start_url: string;
    theme_color: string;
    background_color: string;
    lang: string;
    display: string;
  };
  expect(payload.name).toBe("Vistoly");
  expect(payload.start_url).toBe("/escaner");
  expect(payload.theme_color).toBe("#0B5351");
  expect(payload.background_color).toBe("#F6F8F7");
  expect(payload.lang).toBe("es-CO");
  expect(payload.display).toBe("standalone");

  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  const source = await sw.text();
  expect(source).toContain("/api/");
  expect(source).toContain("/pasaporte");
  expect(source).toContain("/offline");
});

test("account deletion stays fail-closed without a session and confirms crypto-shred copy when available", async ({
  page,
  request,
}) => {
  const denied = await request.post("/api/vault/delete", {
    data: { confirmation: "ELIMINAR MI CUENTA" },
  });
  expect([401, 503]).toContain(denied.status());

  await page.goto("/cuenta");
  const deleteHeading = page.getByRole("heading", { name: "Eliminar mi cuenta" });
  if (await deleteHeading.count()) {
    await expect(page.getByText(/borramos la llave que descifra tu bóveda/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Eliminar mi cuenta" })).toBeDisabled();
    await page.route("**/api/vault/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sensitiveConsent: true, keepVault: false, documents: [] }),
      });
    });
    await page.route("**/api/vault/delete", async (route) => {
      const body = route.request().postDataJSON() as { confirmation?: string };
      expect(body.confirmation).toBe("ELIMINAR MI CUENTA");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, cryptoShredded: true }),
      });
    });
    await page.getByLabel("Escribe ELIMINAR MI CUENTA para confirmar").fill("ELIMINAR MI CUENTA");
    await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
    await expect(page).toHaveURL(/\/$/);
  } else {
    await expect(page.getByRole("heading", { name: "Guarda tu progreso" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Eliminar mi cuenta" })).toHaveCount(0);
  }
});

test("PWA banner appears on /escaner after an install prompt and never on the landing", async ({ page }) => {
  await page.goto("/escaner");
  await expect(page.getByRole("heading", { name: "¿Para qué viajas a Estados Unidos?" })).toBeVisible();
  await dispatchInstallPrompt(page);
  await expect(page.getByRole("heading", { name: "Instala Vistoly" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ahora no" })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  await page.goto("/");
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt");
    Object.assign(event, {
      prompt: async () => undefined,
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    window.dispatchEvent(event);
  });
  await expect(page.getByRole("heading", { name: "Instala Vistoly" })).toHaveCount(0);
});
