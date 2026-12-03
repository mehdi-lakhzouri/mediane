import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from '../../../common/http/swagger/api-envelope.decorators';
import type { AuthenticatedDevice } from '../../devices/domain/device';
import {
  CurrentDevice,
  DeviceAuth,
} from '../../devices/presentation/device-auth.guard';
import {
  RateLimit,
  RateLimitPolicies,
} from '../../security/presentation/rate-limit.policies';
import { CarService } from '../application/car.service';
import {
  CarReportReceiptResponse,
  CarStatusReportDto,
  CarViewResponse,
  QueueCarCommandDto,
  QueuedCarCommandResponse,
} from './dto/car.dto';

/**
 * Called by the cabin unit, signed with its secret: the car's gateway ECU
 * reports and collects commands, the dashboard queues commands and reads
 * the car's state.
 */
@ApiTags('device / car')
@ApiErrorResponses(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@DeviceAuth()
@RateLimit(RateLimitPolicies.DEVICE)
@Controller('device/car')
export class DeviceCarController {
  constructor(private readonly cars: CarService) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Report the car state; the answer carries the next command',
  })
  @ApiEnvelopeResponse(CarReportReceiptResponse)
  report(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: CarStatusReportDto,
  ): Promise<CarReportReceiptResponse> {
    const { ack, ...report } = dto;
    return this.cars.report(device.id, report, ack);
  }

  @Post('commands')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Queue a command for the car (expires in 30 s)' })
  @ApiEnvelopeResponse(QueuedCarCommandResponse)
  async queue(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: QueueCarCommandDto,
  ): Promise<QueuedCarCommandResponse> {
    const command = await this.cars.queueCommand(
      device.id,
      dto.kind,
      dto.cause ?? null,
    );
    return {
      id: command.id,
      kind: command.kind,
      expiresAt: command.expiresAt,
    };
  }

  @Get()
  @ApiOperation({ summary: 'Live car state, for the cabin unit dashboard' })
  @ApiEnvelopeResponse(CarViewResponse)
  view(@CurrentDevice() device: AuthenticatedDevice) {
    return this.cars.deviceView(device.id);
  }
}
