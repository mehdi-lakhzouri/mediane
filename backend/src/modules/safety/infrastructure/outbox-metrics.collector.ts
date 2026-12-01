import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { memoizeFor } from '../../../infrastructure/observability/memoize-for';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

interface PendingRow {
  kind: 'ALERT' | 'ALL_CLEAR';
  pending: number;
  oldestSeconds: number | null;
}

/**
 * The emergency outbox as Prometheus sees it: how many alerts and
 * all-clears wait for delivery, and for how long the oldest has waited.
 * Uses the same predicate as PrismaIncidentRepository.claimDispatch.
 */
@Injectable()
export class OutboxMetricsCollector implements OnModuleInit {
  private readonly logger = new Logger(OutboxMetricsCollector.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: AppMetrics,
  ) {}

  onModuleInit(): void {
    const pending = memoizeFor(10_000, () => this.pending());
    const onError = (error: unknown) =>
      this.logger.warn({ err: error }, 'Outbox metrics could not be read');

    this.metrics.cachedGauge(
      {
        name: 'mediane_emergency_outbox_pending',
        help: 'Alerts and all-clears waiting to be delivered.',
        labelNames: ['kind'],
      },
      async () => {
        const rows = await pending();
        return (['ALERT', 'ALL_CLEAR'] as const).map((kind) => ({
          labels: { kind },
          value: rows.find((row) => row.kind === kind)?.pending ?? 0,
        }));
      },
      onError,
    );
    this.metrics.cachedGauge(
      {
        name: 'mediane_emergency_outbox_oldest_pending_seconds',
        help: 'Age of the oldest undelivered alert or all-clear (0 when none).',
      },
      async () => [
        {
          value: Math.max(
            0,
            ...(await pending()).map((row) => row.oldestSeconds ?? 0),
          ),
        },
      ],
      onError,
    );
  }

  private pending(): Promise<PendingRow[]> {
    return this.prisma.$queryRaw<PendingRow[]>`
      SELECT
        CASE WHEN "status" = 'ESCALATED' THEN 'ALERT' ELSE 'ALL_CLEAR' END AS "kind",
        COUNT(*)::int AS "pending",
        -- Timestamps are stored as UTC without a time zone.
        EXTRACT(EPOCH FROM ((NOW() AT TIME ZONE 'UTC') - MIN(
          CASE WHEN "status" = 'ESCALATED'
            THEN COALESCE("escalatedAt", "updatedAt")
            ELSE COALESCE("resolvedAt", "updatedAt")
          END
        )))::float8 AS "oldestSeconds"
      FROM "incidents"
      WHERE ("status" = 'ESCALATED' AND "alertsSentAt" IS NULL)
         OR ("status" = 'RESOLVED' AND "alertsSentAt" IS NOT NULL
             AND "allClearSentAt" IS NULL AND "resolvedVia" <> 'SYSTEM')
      GROUP BY 1`;
  }
}
