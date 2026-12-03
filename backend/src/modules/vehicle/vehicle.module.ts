import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CarService } from './application/car.service';
import { CarRepository } from './domain/car.repository';
import { PrismaCarRepository } from './infrastructure/prisma-car.repository';
import { DeviceCarController } from './presentation/device-car.controller';
import { MobileCarController } from './presentation/mobile-car.controller';

/**
 * The robot car behind a cabin unit: live state reported by its gateway ECU,
 * commands queued by the dashboard, and the driver's view in the app.
 */
@Module({
  imports: [DevicesModule, NotificationsModule],
  controllers: [DeviceCarController, MobileCarController],
  providers: [
    CarService,
    { provide: CarRepository, useClass: PrismaCarRepository },
  ],
})
export class VehicleModule {}
