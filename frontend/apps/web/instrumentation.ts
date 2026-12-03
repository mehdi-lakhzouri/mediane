import type { Instrumentation } from "next";

/** Starts the local metrics registry (see lib/metrics.ts). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { metricsEnabled, webMetrics } = await import("#lib/metrics");
    if (metricsEnabled()) webMetrics();
  }
}

/** Counts server errors; the error itself is already logged by Next.js. */
export const onRequestError: Instrumentation.onRequestError = async (
  _error,
  _request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { metricsEnabled, webMetrics } = await import("#lib/metrics");
    if (!metricsEnabled()) return;
    webMetrics().requestErrors.inc({
      route_type: context.routeType,
      router: context.routerKind === "App Router" ? "app" : "pages",
    });
  }
};
