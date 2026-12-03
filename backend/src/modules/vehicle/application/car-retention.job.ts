import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import {
  appConfig,
  type AppConfig,
  safetyConfig,
  type SafetyConfig,
} from '../../../config';
import { CarRepository } from '../domain/car.repository';

const INTERVAL_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * The car timeline tells when a driver had an emergency, so it is kept no
 * longer than the medical events (SAFETY_EVENT_RETENTION_DAYS). Settled
 * commands go with it; the audit trail keeps who queued what. Hourly.
 */
@Injectable()
export class CarRetentionJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(CarRetentionJob.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly cars: CarRepository,
    @Inject(appConfig.KEY) private readonly app: AppConfig,
    @Inject(safetyConfig.KEY) private readonly safety: SafetyConfig,
  ) {}

  onApplicationBootstrap(): void {
    // Tests call purge() directly.
    if (this.app.isTest) return;
    this.timer = setInterval(() => void this.purge(), INTERVAL_MS);
    this.timer.unref();
    void this.purge();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async purge(
    now: Date = new Date(),
  ): Promise<{ events: number; commands: number }> {
    const cutoff = new Date(
      now.getTime() - this.safety.eventRetentionDays * DAY_MS,
    );
    try {
      const events = await this.cars.deleteEventsBefore(cutoff);
      const commands = await this.cars.deleteSettledCommandsBefore(cutoff);
      if (events + commands > 0) {
        this.logger.log(
          `Car retention: ${events} timeline entries, ${commands} commands removed`,
        );
      }
      return { events, commands };
    } catch (error) {
      this.logger.error(
        'Car retention failed',
        error instanceof Error ? error.stack : undefined,
      );
      return { events: 0, commands: 0 };
    }
  }
}
