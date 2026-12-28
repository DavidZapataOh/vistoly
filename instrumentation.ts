import type { Instrumentation } from "next";
import { captureRequestError } from "@/lib/observability/sentry";

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  await captureRequestError({
    error,
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
