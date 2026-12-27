export function loadtestNow(request: Request): Date {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return new Date();
  if (process.env.VISTOLY_ALLOW_LOADTEST_CLOCK !== "true") return new Date();
  const raw = request.headers.get("x-vistoly-loadtest-now");
  if (!raw) return new Date();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}
