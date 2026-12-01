import { collectDefaultMetrics, Counter, Registry } from "prom-client";

/**
 * Prometheus metrics of the Next.js server, for the local observability
 * stack only. On Vercel there is no long-lived process to scrape: the
 * production console is probed from outside instead (blackbox exporter).
 * Enabled with METRICS_ENABLED=1, which is never set on Vercel.
 */
export function metricsEnabled(): boolean {
  return process.env.METRICS_ENABLED === "1" && !process.env.VERCEL;
}

interface WebMetrics {
  registry: Registry;
  requestErrors: Counter<"route_type" | "router">;
}

// One registry per server process, kept across dev hot reloads.
const globalMetrics = globalThis as typeof globalThis & {
  __medianeWebMetrics?: WebMetrics;
};

export function webMetrics(): WebMetrics {
  if (!globalMetrics.__medianeWebMetrics) {
    const registry = new Registry();
    collectDefaultMetrics({ register: registry });
    globalMetrics.__medianeWebMetrics = {
      registry,
      requestErrors: new Counter({
        name: "mediane_web_request_errors_total",
        help: "Server errors captured by Next.js, by route type.",
        labelNames: ["route_type", "router"],
        registers: [registry],
      }),
    };
  }
  return globalMetrics.__medianeWebMetrics;
}
