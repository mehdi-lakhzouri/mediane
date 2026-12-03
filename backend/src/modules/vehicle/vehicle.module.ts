import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { DevicesModule } from '../devices/devices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CarRetentionJob } from './application/car-retention.job';
import { CarService } from './application/car.service';
import { CarRepository } from './domain/car.repository';
import { PrismaCarRepository } from './infrastructure/prisma-car.repository';
import { CarGatewayController } from './presentation/car-gateway.controller';
import { DeviceCarController } from './presentation/device-car.controller';
import { MobileCarController } from './presentation/mobile-car.controller';

/**
 * The robot car behind a cabin unit: live state reported by its gateway ECU,
 * commands queued by the dashboard, and the driver's view in the app.
 */
@Module({
  imports: [AuditModule, DevicesModule, NotificationsModule],
  controllers: [CarGatewayController, DeviceCarController, MobileCarController],
  providers: [
    CarService,
    CarRetentionJob,
    { provide: CarRepository, useClass: PrismaCarRepository },
  ],
})
export class VehicleModule {}
