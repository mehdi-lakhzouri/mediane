import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { appConfig, type AppConfig } from '../../../config';
import { NotificationPolicy } from '../domain/notification';
import { NotificationRepository } from '../domain/notification.repository';
import { PushInstallationPolicy } from '../domain/push-installation';
import { PushInstallationRepository } from '../domain/push-installation.repository';

const INTERVAL_MS = 3_600_000;

/**
 * Hourly housekeeping: removes notifications older than the retention
 * period, withdraws push installations whose session ended and deletes
 * the ones no longer used.
 */
@Injectable()
export class NotificationRetentionJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationRetentionJob.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly notifications: NotificationRepository,
    private readonly installations: PushInstallationRepository,
    @Inject(appConfig.KEY) private readonly app: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    // Tests call purge() directly.
    if (this.app.isTest) return;
    const run = () => {
      void this.purge();
      void this.purgePushInstallations();
    };
    this.timer = setInterval(run, INTERVAL_MS);
    this.timer.unref();
    run();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async purge(now: Date = new Date()): Promise<number> {
    try {
      const removed = await this.notifications.deleteCreatedBefore(
        new Date(
          now.getTime() - NotificationPolicy.RETENTION_DAYS * 86_400_000,
        ),
      );
      if (removed > 0) this.logger.log(`Removed ${removed} old notifications`);
      return removed;
    } catch (error) {
      this.logger.error(
        'Notification retention failed',
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }

  async purgePushInstallations(
    now: Date = new Date(),
  ): Promise<{ sessionEnded: number; deleted: number }> {
    try {
      const result = await this.installations.cleanUp(
        now,
        new Date(
          now.getTime() - PushInstallationPolicy.RETENTION_DAYS * 86_400_000,
        ),
      );
      if (result.sessionEnded > 0 || result.deleted > 0) {
        this.logger.log(
          `Push installations: ${result.sessionEnded} withdrawn (session ended), ${result.deleted} removed`,
        );
      }
      return result;
    } catch (error) {
      this.logger.error(
        'Push installation clean-up failed',
        error instanceof Error ? error.stack : undefined,
      );
      return { sessionEnded: 0, deleted: 0 };
    }
  }
}
