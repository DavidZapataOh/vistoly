import type { Page, Route } from "@playwright/test";

export const E2E_SUPABASE_URL = "https://e2e.supabase.co";

type MockUser = {
  id: string;
  aud: string;
  role: string;
  email: string;
  is_anonymous: boolean;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  created_at: string;
};

function encodeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.e2e`;
}

function anonymousUser(): MockUser {
  return {
    id: "anon-e2e-user",
    aud: "authenticated",
    role: "authenticated",
    email: "",
    is_anonymous: true,
    app_metadata: { provider: "anonymous" },
    user_metadata: {},
    created_at: "2026-12-31T00:00:00.000Z",
  };
}

function sessionBody(user: MockUser) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: encodeJwt({
      sub: user.id,
      role: "authenticated",
      is_anonymous: user.is_anonymous,
      email: user.email,
      exp,
    }),
    refresh_token: "e2e-refresh",
    expires_in: 3600,
    expires_at: exp,
    token_type: "bearer",
    user,
  };
}

async function fulfillJson(route: Route, status: number, body: unknown) {
  await route.fulfill({
    status,
    contentType: "application/json",
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
    },
    body: JSON.stringify(body),
  });
}

export async function mockSupabaseAuth(
  page: Page,
  options?: {
    updateUser?: "ok" | "email_exists" | "rate_limit";
    otp?: "ok" | "rate_limit";
  },
) {
  const user = anonymousUser();
  const updateUser = options?.updateUser ?? "ok";
  const otp = options?.otp ?? "ok";
  const calls: Array<{ method: string; path: string; body: string }> = [];

  await page.route(`${E2E_SUPABASE_URL}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    calls.push({
      method: request.method(),
      path,
      body: request.postData() ?? "",
    });

    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        },
      });
      return;
    }

    if (path.endsWith("/auth/v1/signup") && request.method() === "POST") {
      await fulfillJson(route, 200, sessionBody(user));
      return;
    }

    if (path.endsWith("/auth/v1/user") && request.method() === "GET") {
      await fulfillJson(route, 200, user);
      return;
    }

    if (path.endsWith("/auth/v1/user") && request.method() === "PUT") {
      if (updateUser === "email_exists") {
        await fulfillJson(route, 422, {
          code: "email_exists",
          error_code: "email_exists",
          msg: "A user with this email address has already been registered",
        });
        return;
      }
      if (updateUser === "rate_limit") {
        await fulfillJson(route, 429, {
          code: "over_email_send_rate_limit",
          error_code: "over_email_send_rate_limit",
          msg: "Email rate limit exceeded",
        });
        return;
      }
      await fulfillJson(route, 200, { ...user, new_email: "pending@correo.com" });
      return;
    }

    if (path.endsWith("/auth/v1/otp") && request.method() === "POST") {
      if (otp === "rate_limit") {
        await fulfillJson(route, 429, {
          code: "over_email_send_rate_limit",
          error_code: "over_email_send_rate_limit",
          msg: "Email rate limit exceeded",
        });
        return;
      }
      await fulfillJson(route, 200, {});
      return;
    }

    if (path.endsWith("/auth/v1/token")) {
      await fulfillJson(route, 200, sessionBody(user));
      return;
    }

    await fulfillJson(route, 200, {});
  });

  return { calls };
}
