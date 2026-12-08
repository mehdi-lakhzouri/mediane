import { Logger, Module } from '@nestjs/common';
import { pushConfig, type PushConfig } from '../../config';
import { AppMetrics } from '../../infrastructure/observability/app-metrics';
import { AuditModule } from '../audit/audit.module';
import { SecurityModule } from '../security/security.module';
import { NotificationRetentionJob } from './application/notification-retention.job';
import { NotificationsService } from './application/notifications.service';
import { PushDispatcher } from './application/push-dispatcher';
import { PushInstallationsService } from './application/push-installations.service';
import { NotificationRepository } from './domain/notification.repository';
import { DisabledPushGateway, PushGateway } from './domain/push-gateway';
import { PushInstallationRepository } from './domain/push-installation.repository';
import { FcmPushGateway } from './infrastructure/fcm-push.gateway';
import { PrismaNotificationRepository } from './infrastructure/prisma-notification.repository';
import { PrismaPushInstallationRepository } from './infrastructure/prisma-push-installation.repository';
import { PushIdentifierCipher } from './infrastructure/push-identifier.cipher';
import { AdminAnnouncementsController } from './presentation/admin-announcements.controller';
import { NotificationsController } from './presentation/notifications.controller';
import { PushInstallationsController } from './presentation/push-installations.controller';

/**
 * In-app notification center, plus push to the drivers' phones (FCM) when
 * PUSH_FCM_ENABLED is on. A leaf module: auth, MFA, families, devices and
 * safety depend on it to tell users things; it depends on none of them.
 */
@Module({
  imports: [AuditModule, SecurityModule],
  controllers: [
    NotificationsController,
    AdminAnnouncementsController,
    PushInstallationsController,
  ],
  providers: [
    NotificationsService,
    NotificationRetentionJob,
    PushDispatcher,
    PushInstallationsService,
    PushIdentifierCipher,
    { provide: NotificationRepository, useClass: PrismaNotificationRepository },
    {
      provide: PushInstallationRepository,
      useClass: PrismaPushInstallationRepository,
    },
    {
      provide: PushGateway,
      inject: [pushConfig.KEY, AppMetrics, PushInstallationRepository],
      useFactory: (
        config: PushConfig,
        metrics: AppMetrics,
        installations: PushInstallationRepository,
      ): PushGateway => {
        metrics.cachedGauge(
          {
            name: 'mediane_push_installations',
            help: 'Push installations per status (ACTIVE, REVOKED, INVALID).',
            labelNames: ['status'],
          },
          async () =>
            (await installations.countByStatus()).map(({ status, count }) => ({
              labels: { status },
              value: count,
            })),
          () =>
            new Logger('PushInstallations').warn(
              'Installation count unavailable',
            ),
          60_000,
        );
        if (!config.fcm) return new DisabledPushGateway();
        new Logger('PushGateway').log(
          `Push notifications enabled (FCM project ${config.fcm.projectId})`,
        );
        return new FcmPushGateway(config.fcm, metrics);
      },
    },
  ],
  exports: [NotificationsService, NotificationRetentionJob],
})
export class NotificationsModule {}
