import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersModule } from '../users/users.module';
import { DeviceHealthMonitor } from './application/device-health.monitor';
import { DeviceAuthenticator } from './application/device-authenticator';
import { DeviceRateLimiter } from './application/device-rate-limiter';
import { DevicesService } from './application/devices.service';
import { DeviceRepository } from './domain/device.repository';
import { DeviceMetricsCollector } from './infrastructure/device-metrics.collector';
import { DeviceSecretCipher } from './infrastructure/device-secret.cipher';
import { PrismaDeviceRepository } from './infrastructure/prisma-device.repository';
import { AdminDevicesController } from './presentation/admin-devices.controller';
import { DeviceAuthGuard } from './presentation/device-auth.guard';
import { DeviceController } from './presentation/device.controller';

/**
 * In-cabin units: administrator lifecycle and signed device authentication.
 * The safety module builds on DeviceAuthGuard for event reporting.
 */
@Module({
  imports: [UsersModule, AuditModule, NotificationsModule],
  controllers: [AdminDevicesController, DeviceController],
  providers: [
    DevicesService,
    DeviceAuthenticator,
    DeviceAuthGuard,
    DeviceRateLimiter,
    DeviceHealthMonitor,
    DeviceSecretCipher,
    DeviceMetricsCollector,
    { provide: DeviceRepository, useClass: PrismaDeviceRepository },
  ],
  exports: [
    DevicesService,
    DeviceHealthMonitor,
    DeviceAuthenticator,
    DeviceAuthGuard,
    DeviceRateLimiter,
    DeviceRepository,
  ],
})
export class DevicesModule {}
