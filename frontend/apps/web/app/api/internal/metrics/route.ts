import { metricsEnabled, webMetrics } from "#lib/metrics";

// Read at request time: the switch is a runtime environment variable.
export const dynamic = "force-dynamic";

/** Local Prometheus scrape endpoint. Answers 404 unless METRICS_ENABLED=1. */
export async function GET(): Promise<Response> {
  if (!metricsEnabled()) return new Response(null, { status: 404 });
  const { registry } = webMetrics();
  return new Response(await registry.metrics(), {
    headers: {
      "Content-Type": registry.contentType,
      "Cache-Control": "no-store",
    },
  });
}
