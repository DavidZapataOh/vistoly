import { ProxyAgent, fetch as undiciFetch, type Dispatcher } from "undici";
import {
  AisAuthError,
  AisParserError,
  AisRateLimitError,
  AisSessionExpiredError,
  AisTransientError,
  AIS_ORIGIN,
  COUNTRY_CODE,
} from "./types";
import { hasCsrfTokenMeta, isCloudflareInterstitial, parseContinueActionsGroupUrl, parseCsrfToken } from "./parser";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_ACCEPT_LANGUAGE = "es-CO,es;q=0.9,en-US;q=0.8,en;q=0.7";

type AisFetchInit = RequestInit & {
  dispatcher?: Dispatcher;
};

const nodeFetch: typeof fetch = (input, init) =>
  undiciFetch(input as Parameters<typeof undiciFetch>[0], init as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;

export type AisLoginResult = {
  sessionCookie: string;
  csrfToken: string;
};

export const AIS_PUBLIC_SIGN_IN_URL = `${AIS_ORIGIN}/${COUNTRY_CODE}/niv/users/sign_in`;
export const AIS_PROXY_PROBE_TIMEOUT_MS = 15_000;

export type AisProxyProbeErrorCode =
  | "proxy_missing"
  | "proxy_invalid"
  | "timeout"
  | "network_error"
  | "http_status"
  | "cloudflare_interstitial"
  | "missing_csrf"
  | "missing_sign_in_form"
  | "body_read_error"
  | "unexpected_error";

export type AisProxyProbeResult = {
  ok: boolean;
  proxyConfigured: boolean;
  httpStatus: number | null;
  csrfPresent: boolean;
  signInFormPresent: boolean;
  cloudflareInterstitial: boolean;
  latencyMs: number;
  errorCode: AisProxyProbeErrorCode | null;
};

export type AisSessionRequest = {
  sessionCookie: string;
  scheduleId: string;
  countryCode?: string;
};

export interface AisTransport {
  login(input: { email: string; password: string; countryCode?: string }): Promise<AisLoginResult>;
  getDays(input: AisSessionRequest & { facilityId: number }): Promise<string>;
  getTimes(input: AisSessionRequest & { facilityId: number; date: string }): Promise<string>;
  getAppointmentPage(input: AisSessionRequest): Promise<string>;
  submitReschedule(
    input: AisSessionRequest & {
      consulateDate: string;
      consulateTime: string;
      ascDate?: string | null;
      ascTime?: string | null;
      authenticityToken: string;
      csrfToken: string;
    },
  ): Promise<string>;
  readConfirmedAppointment(input: AisSessionRequest): Promise<string>;
}

export type MockAisState = {
  email: string;
  password: string;
  sessionCookie: string;
  consulateDays: Array<{ date: string; business_day: boolean }>;
  consulateTimes: Record<string, { available_times: string[]; business_times: string[] }>;
  ascDays: Array<{ date: string; business_day: boolean }>;
  ascTimes: Record<string, { available_times: string[]; business_times: string[] }>;
  confirmedDate: string;
  confirmedTime: string | null;
  confirmedAscDate: string | null;
  confirmedAscTime: string | null;
  vanishOnConfirm: boolean;
  failReschedule: boolean;
  loginHtml?: string;
  appointmentHtml?: string;
};

const DEFAULT_LOGIN_HTML = `<!doctype html><html><head><meta name="csrf-token" content="mock-csrf-token"></head><body>sign in</body></html>`;

function appointmentHtml(state: MockAisState): string {
  if (state.appointmentHtml) return state.appointmentHtml;
  return [
    `<!doctype html><html><head><meta name="csrf-token" content="mock-csrf-token"></head><body>`,
    `<input type="hidden" name="authenticity_token" value="mock-authenticity-token">`,
    `<div data-appointment-date="${state.confirmedDate}" data-appointment-time="${state.confirmedTime ?? ""}"`,
    ` data-asc-date="${state.confirmedAscDate ?? ""}" data-asc-time="${state.confirmedAscTime ?? ""}">`,
    `Appointment ${state.confirmedDate}</div></body></html>`,
  ].join("");
}

async function mockAisLatency(): Promise<void> {
  const latencyMs = Number(process.env.AIS_MOCK_LATENCY_MS ?? 0);
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, latencyMs));
}

export class MockAisTransport implements AisTransport {
  constructor(public state: MockAisState) {}

  async login(input: { email: string; password: string }): Promise<AisLoginResult> {
    await mockAisLatency();
    if (input.email !== this.state.email || input.password !== this.state.password) {
      throw new AisAuthError("AIS login failed");
    }
    return {
      sessionCookie: this.state.sessionCookie,
      csrfToken: parseCsrfToken(this.state.loginHtml ?? DEFAULT_LOGIN_HTML),
    };
  }

  async getDays(input: AisSessionRequest & { facilityId: number }): Promise<string> {
    await mockAisLatency();
    this.assertSession(input.sessionCookie);
    const days = input.facilityId === 26 ? this.state.ascDays : this.state.consulateDays;
    return JSON.stringify(days);
  }

  async getTimes(input: AisSessionRequest & { facilityId: number; date: string }): Promise<string> {
    await mockAisLatency();
    this.assertSession(input.sessionCookie);
    const table = input.facilityId === 26 ? this.state.ascTimes : this.state.consulateTimes;
    const times = table[input.date] ?? { available_times: [], business_times: [] };
    return JSON.stringify(times);
  }

  async getAppointmentPage(input: AisSessionRequest): Promise<string> {
    await mockAisLatency();
    this.assertSession(input.sessionCookie);
    return appointmentHtml(this.state);
  }

  async submitReschedule(
    input: AisSessionRequest & {
      consulateDate: string;
      consulateTime: string;
      ascDate?: string | null;
      ascTime?: string | null;
    },
  ): Promise<string> {
    await mockAisLatency();
    this.assertSession(input.sessionCookie);
    if (this.state.failReschedule) {
      throw new Error("AIS reschedule failed");
    }
    if (this.state.vanishOnConfirm) {
      return appointmentHtml(this.state);
    }
    this.state.confirmedDate = input.consulateDate;
    this.state.confirmedTime = input.consulateTime;
    this.state.confirmedAscDate = input.ascDate ?? this.state.confirmedAscDate;
    this.state.confirmedAscTime = input.ascTime ?? this.state.confirmedAscTime;
    return appointmentHtml(this.state);
  }

  async readConfirmedAppointment(input: AisSessionRequest): Promise<string> {
    await mockAisLatency();
    this.assertSession(input.sessionCookie);
    return appointmentHtml(this.state);
  }

  private assertSession(sessionCookie: string) {
    if (sessionCookie !== this.state.sessionCookie) {
      throw new AisSessionExpiredError("AIS session is invalid");
    }
  }
}

export function classifyAisHttpStatus(
  status: number,
  location: string | null,
  context: string,
): void {
  const redirectedToLogin = Boolean(location && /sign_in/i.test(location));
  const loginContext = context === "login" || context === "login-page";
  if (!loginContext && (status === 401 || status === 403 || redirectedToLogin)) {
    throw new AisSessionExpiredError(`${context}: AIS session expired or unauthorized`);
  }
  if (loginContext && (status === 401 || (context === "login" && redirectedToLogin))) {
    throw new AisAuthError(`${context}: AIS login rejected`);
  }
  // Defer login 403 so the response body can distinguish Cloudflare from a rejected login.
  if (loginContext && status === 403) {
    return;
  }
  if (loginContext && status >= 300 && status < 400 && context === "login-page") {
    return;
  }
  if (status === 429) {
    throw new AisRateLimitError(`${context}: AIS rate limited`);
  }
  if (status >= 500 || status === 408) {
    throw new AisTransientError(`${context}: AIS transient HTTP ${status}`);
  }
  if (status >= 400) {
    throw new AisTransientError(`${context}: AIS HTTP ${status}`);
  }
}

function cookieHeader(sessionCookie: string): string {
  return `_yatri_session=${sessionCookie}`;
}

function applyBrowserHeaders(headers: Headers): void {
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", DEFAULT_USER_AGENT);
  }
  if (!headers.has("Accept-Language")) {
    headers.set("Accept-Language", DEFAULT_ACCEPT_LANGUAGE);
  }
}

function createProxyDispatcher(proxyUrl: string): Dispatcher {
  try {
    const parsed = new URL(proxyUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("unsupported proxy protocol");
    }
    return new ProxyAgent(proxyUrl);
  } catch {
    throw new AisTransientError("AIS proxy configuration is invalid");
  }
}

function normalizeLoginText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function hasInvalidCredentialMessage(body: string): boolean {
  const normalized = normalizeLoginText(body);
  return (
    normalized.includes("correo electronico o contrasena invalida") ||
    normalized.includes("invalid email or password")
  );
}

export function looksLikeSignInForm(body: string): boolean {
  return (
    /id=["']sign_in_form["']/i.test(body) ||
    /name=["']user\[email\]["']/i.test(body) ||
    /action=["'][^"']*\/users\/sign_in["']/i.test(body)
  );
}

export function emptyAisProxyProbeResult(
  overrides: Partial<AisProxyProbeResult> = {},
): AisProxyProbeResult {
  return {
    ok: false,
    proxyConfigured: false,
    httpStatus: null,
    csrfPresent: false,
    signInFormPresent: false,
    cloudflareInterstitial: false,
    latencyMs: 0,
    errorCode: "unexpected_error",
    ...overrides,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      (error.name === "AbortError" || error.name === "TimeoutError"))
  );
}

function redirectedToSignIn(location: string | null): boolean {
  return Boolean(location && /sign_in/i.test(location));
}

function assertLoginPageUsable(status: number, body: string): void {
  if (isCloudflareInterstitial(body)) {
    throw new AisRateLimitError("login-page: AIS rate limited");
  }
  if (status === 401 || status === 403) {
    throw new AisAuthError("login-page: AIS login rejected");
  }
}

function assertLoginSucceeded(status: number, location: string | null, body: string): void {
  if (isCloudflareInterstitial(body)) {
    throw new AisRateLimitError("login: AIS rate limited");
  }
  if (status === 401 || status === 403 || redirectedToSignIn(location)) {
    throw new AisAuthError("login: AIS login rejected");
  }
  if (hasInvalidCredentialMessage(body) || (status === 200 && looksLikeSignInForm(body))) {
    throw new AisAuthError("login: AIS login rejected: invalid credentials");
  }
}

function extractSessionCookie(response: Response, fallback: string | null): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  const combined = cookies.length > 0 ? cookies.join(";") : (response.headers.get("set-cookie") ?? "");
  const match = combined.match(/_yatri_session=([^;]+)/);
  if (match?.[1]) return match[1];
  if (fallback) return fallback;
  throw new Error("AIS session cookie is missing");
}

export class HttpAisTransport implements AisTransport {
  private readonly dispatcher: Dispatcher | undefined;

  constructor(
    private readonly fetchImpl: typeof fetch = nodeFetch,
    proxyUrl = process.env.AIS_PROXY_URL?.trim() || undefined,
  ) {
    this.dispatcher = proxyUrl ? createProxyDispatcher(proxyUrl) : undefined;
  }

  private country(code?: string): string {
    return code?.trim() || COUNTRY_CODE;
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    if (process.env.AIS_TRANSPORT_MODE === "live" && !this.dispatcher) {
      throw new AisTransientError("AIS proxy is required for live requests");
    }
    const headers = new Headers(init.headers);
    applyBrowserHeaders(headers);
    const requestInit: AisFetchInit = {
      ...init,
      headers,
      redirect: "manual",
      signal: init.signal ?? AbortSignal.timeout(15_000),
    };
    if (this.dispatcher) {
      requestInit.dispatcher = this.dispatcher;
    }
    return this.fetchImpl(url, requestInit);
  }

  private async request(url: string, init: RequestInit, context: string): Promise<Response> {
    try {
      const response = await this.send(url, init);
      classifyAisHttpStatus(response.status, response.headers.get("location"), context);
      return response;
    } catch (error) {
      if (
        error instanceof AisSessionExpiredError ||
        error instanceof AisRateLimitError ||
        error instanceof AisTransientError ||
        error instanceof AisAuthError
      ) {
        throw error;
      }
      throw new AisTransientError(`${context}: network error`);
    }
  }

  /**
   * Read-only production connectivity check. Performs exactly one GET of the
   * public AIS sign-in page through the configured proxy. Never falls back to a
   * direct connection, never submits credentials, and never returns HTML,
   * cookies, or proxy details.
   */
  async probePublicSignInPage(
    options: { timeoutMs?: number } = {},
  ): Promise<AisProxyProbeResult> {
    if (!this.dispatcher) {
      return emptyAisProxyProbeResult({
        proxyConfigured: false,
        errorCode: "proxy_missing",
      });
    }

    const timeoutMs = options.timeoutMs ?? AIS_PROXY_PROBE_TIMEOUT_MS;
    const startedAt = Date.now();
    try {
      const response = await this.send(AIS_PUBLIC_SIGN_IN_URL, {
        method: "GET",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Math.max(0, Date.now() - startedAt);
      let body = "";
      try {
        body = await response.text();
      } catch {
        return emptyAisProxyProbeResult({
          proxyConfigured: true,
          httpStatus: response.status,
          latencyMs,
          errorCode: "body_read_error",
        });
      }

      const csrfPresent = hasCsrfTokenMeta(body);
      const signInFormPresent = looksLikeSignInForm(body);
      const cloudflareInterstitial = isCloudflareInterstitial(body);
      const httpStatus = response.status;
      let errorCode: AisProxyProbeErrorCode | null = null;
      if (cloudflareInterstitial) errorCode = "cloudflare_interstitial";
      else if (httpStatus !== 200) errorCode = "http_status";
      else if (!csrfPresent) errorCode = "missing_csrf";
      else if (!signInFormPresent) errorCode = "missing_sign_in_form";

      return {
        ok: errorCode === null,
        proxyConfigured: true,
        httpStatus,
        csrfPresent,
        signInFormPresent,
        cloudflareInterstitial,
        latencyMs,
        errorCode,
      };
    } catch (error) {
      return emptyAisProxyProbeResult({
        proxyConfigured: true,
        latencyMs: Math.max(0, Date.now() - startedAt),
        errorCode: isAbortError(error) ? "timeout" : "network_error",
      });
    }
  }

  async login(input: { email: string; password: string; countryCode?: string }): Promise<AisLoginResult> {
    const country = this.country(input.countryCode);
    const signInUrl = `${AIS_ORIGIN}/${country}/niv/users/sign_in`;
    const page = await this.request(signInUrl, { method: "GET" }, "login-page");
    const html = await page.text();
    assertLoginPageUsable(page.status, html);
    const csrfToken = parseCsrfToken(html);
    const initialCookie = extractSessionCookie(page, "pending");

    const body = new URLSearchParams({
      utf8: "✓",
      authenticity_token: csrfToken,
      "user[email]": input.email,
      "user[password]": input.password,
      policy_confirmed: "1",
      commit: "Sign In",
    });

    const response = await this.request(
      signInUrl,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookieHeader(initialCookie === "pending" ? "" : initialCookie),
          "X-CSRF-Token": csrfToken,
        },
        body,
      },
      "login",
    );
    const responseHtml = await response.text();
    assertLoginSucceeded(response.status, response.headers.get("location"), responseHtml);
    const sessionCookie = extractSessionCookie(response, initialCookie === "pending" ? null : initialCookie);
    return { sessionCookie, csrfToken };
  }

  async getDays(input: AisSessionRequest & { facilityId: number }): Promise<string> {
    const country = this.country(input.countryCode);
    const url = `${AIS_ORIGIN}/${country}/niv/schedule/${encodeURIComponent(input.scheduleId)}/appointment/days/${input.facilityId}.json?appointments[expedite]=false`;
    const response = await this.request(
      url,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Cookie: cookieHeader(input.sessionCookie),
          "X-Requested-With": "XMLHttpRequest",
        },
      },
      "days",
    );
    return response.text();
  }

  async getTimes(input: AisSessionRequest & { facilityId: number; date: string }): Promise<string> {
    const country = this.country(input.countryCode);
    const url = `${AIS_ORIGIN}/${country}/niv/schedule/${encodeURIComponent(input.scheduleId)}/appointment/times/${input.facilityId}.json?date=${encodeURIComponent(input.date)}&appointments[expedite]=false`;
    const response = await this.request(
      url,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Cookie: cookieHeader(input.sessionCookie),
          "X-Requested-With": "XMLHttpRequest",
        },
      },
      "times",
    );
    return response.text();
  }

  async getAppointmentPage(input: AisSessionRequest): Promise<string> {
    const country = this.country(input.countryCode);
    const url = `${AIS_ORIGIN}/${country}/niv/schedule/${encodeURIComponent(input.scheduleId)}/appointment`;
    const response = await this.request(
      url,
      {
        method: "GET",
        headers: { Cookie: cookieHeader(input.sessionCookie) },
      },
      "appointment",
    );
    return response.text();
  }

  async submitReschedule(
    input: AisSessionRequest & {
      consulateDate: string;
      consulateTime: string;
      ascDate?: string | null;
      ascTime?: string | null;
      authenticityToken: string;
      csrfToken: string;
    },
  ): Promise<string> {
    const country = this.country(input.countryCode);
    const url = `${AIS_ORIGIN}/${country}/niv/schedule/${encodeURIComponent(input.scheduleId)}/appointment`;
    const body = new URLSearchParams({
      utf8: "✓",
      authenticity_token: input.authenticityToken,
      "appointments[consulate_appointment][facility_id]": "25",
      "appointments[consulate_appointment][date]": input.consulateDate,
      "appointments[consulate_appointment][time]": input.consulateTime,
      commit: "Schedule Appointment",
    });
    if (input.ascDate && input.ascTime) {
      body.set("appointments[asc_appointment][facility_id]", "26");
      body.set("appointments[asc_appointment][date]", input.ascDate);
      body.set("appointments[asc_appointment][time]", input.ascTime);
    }
    const response = await this.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookieHeader(input.sessionCookie),
          "X-CSRF-Token": input.csrfToken,
        },
        body,
      },
      "reschedule",
    );
    return response.text();
  }

  async readConfirmedAppointment(input: AisSessionRequest): Promise<string> {
    const country = this.country(input.countryCode);
    const continueUrl = `${AIS_ORIGIN}/${country}/niv/schedule/${encodeURIComponent(input.scheduleId)}/continue_actions`;
    const continueResponse = await this.request(
      continueUrl,
      {
        method: "GET",
        headers: { Cookie: cookieHeader(input.sessionCookie) },
      },
      "continue-actions",
    );
    const continueHtml = await continueResponse.text();
    let groupUrl: string;
    try {
      groupUrl = parseContinueActionsGroupUrl(continueHtml, AIS_ORIGIN);
    } catch (error) {
      if (error instanceof AisParserError && /session expired|unauthorized/i.test(error.message)) {
        throw new AisSessionExpiredError(error.message);
      }
      throw error;
    }
    const groupResponse = await this.request(
      groupUrl,
      {
        method: "GET",
        headers: { Cookie: cookieHeader(input.sessionCookie) },
      },
      "group",
    );
    const groupHtml = await groupResponse.text();
    if (/users\/sign_in|name=["']user\[password\]["']/i.test(groupHtml) && !/consular-appt/i.test(groupHtml)) {
      throw new AisSessionExpiredError("group: AIS session expired or unauthorized");
    }
    return groupHtml;
  }
}

let mockSingleton: MockAisTransport | null = null;

export function defaultMockState(): MockAisState {
  return {
    email: "radar@example.com",
    password: "secret",
    sessionCookie: "mock-yatri-session",
    consulateDays: [],
    consulateTimes: {},
    ascDays: [],
    ascTimes: {},
    confirmedDate: "2026-12-01",
    confirmedTime: "08:00",
    confirmedAscDate: "2026-11-30",
    confirmedAscTime: "07:00",
    vanishOnConfirm: false,
    failReschedule: false,
  };
}

export function getMockAisTransport(): MockAisTransport {
  if (!mockSingleton) {
    mockSingleton = new MockAisTransport(defaultMockState());
  }
  return mockSingleton;
}

export function setMockAisTransport(transport: MockAisTransport | null): void {
  mockSingleton = transport;
}

export function createAisTransport(): AisTransport {
  if (process.env.AIS_TRANSPORT_MODE === "live") {
    const proxyUrl = process.env.AIS_PROXY_URL?.trim();
    if (!proxyUrl) {
      throw new AisTransientError("AIS proxy is required for live requests");
    }
    return new HttpAisTransport(undefined, proxyUrl);
  }
  return getMockAisTransport();
}
