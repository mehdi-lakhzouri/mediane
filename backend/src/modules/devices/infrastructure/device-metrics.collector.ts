import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { memoizeFor } from '../../../infrastructure/observability/memoize-for';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { DeviceStatus } from '../domain/device';
import { monitoringState, type RuntimeHealth } from '../domain/runtime-health';

const MONITORING_STATUSES = [
  'READY',
  'WARMING_UP',
  'DEGRADED',
  'UNAVAILABLE',
] as const;

interface FleetSnapshot {
  byStatus: Record<string, number>;
  paired: number;
  online: number;
  monitoring: Record<string, number>;
}

/**
 * Fleet gauges computed when Prometheus scrapes: registered units, paired
 * units, units that reported recently, and their detector readiness. Counts
 * only: no serial number or driver appears in the labels.
 */
@Injectable()
export class DeviceMetricsCollector implements OnModuleInit {
  private readonly logger = new Logger(DeviceMetricsCollector.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: AppMetrics,
  ) {}

  onModuleInit(): void {
    const snapshot = memoizeFor(10_000, () => this.snapshot());
    const onError = (error: unknown) =>
      this.logger.warn({ err: error }, 'Device metrics could not be read');

    this.metrics.cachedGauge(
      {
        name: 'mediane_devices',
        help: 'Registered cabin units by lifecycle status.',
        labelNames: ['status'],
      },
      async () =>
        Object.entries((await snapshot()).byStatus).map(([status, value]) => ({
          labels: { status },
          value,
        })),
      onError,
    );
    this.metrics.cachedGauge(
      {
        name: 'mediane_devices_paired',
        help: 'Active cabin units paired with a driver.',
      },
      async () => [{ value: (await snapshot()).paired }],
      onError,
    );
    this.metrics.cachedGauge(
      {
        name: 'mediane_devices_online',
        help: 'Paired units that reported within the monitoring freshness window.',
      },
      async () => [{ value: (await snapshot()).online }],
      onError,
    );
    this.metrics.cachedGauge(
      {
        name: 'mediane_devices_monitoring',
        help: 'Paired units by detector readiness (READY, DEGRADED, ...).',
        labelNames: ['status'],
      },
      async () =>
        Object.entries((await snapshot()).monitoring).map(
          ([status, value]) => ({ labels: { status }, value }),
        ),
      onError,
    );
  }

  private async snapshot(): Promise<FleetSnapshot> {
    const rows = await this.prisma.vehicleDevice.findMany({
      select: {
        status: true,
        pairedUserId: true,
        lastSeenAt: true,
        runtimeHealth: true,
      },
    });
    const now = new Date();
    const result: FleetSnapshot = {
      byStatus: Object.fromEntries(
        Object.values(DeviceStatus).map((status) => [status, 0]),
      ),
      paired: 0,
      online: 0,
      monitoring: Object.fromEntries(MONITORING_STATUSES.map((s) => [s, 0])),
    };
    for (const row of rows) {
      result.byStatus[row.status] = (result.byStatus[row.status] ?? 0) + 1;
      if (row.status !== DeviceStatus.ACTIVE || !row.pairedUserId) continue;
      result.paired += 1;
      const state = monitoringState(
        {
          status: row.status,
          lastSeenAt: row.lastSeenAt,
          runtimeHealth: row.runtimeHealth as unknown as RuntimeHealth | null,
        },
        now,
      );
      if (state.online) result.online += 1;
      result.monitoring[state.status] =
        (result.monitoring[state.status] ?? 0) + 1;
    }
    return result;
  }
}
