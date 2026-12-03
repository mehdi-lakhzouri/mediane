import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ClientContext } from '../../../common/application/client-context';
import { ClientInfo } from '../../../common/http/decorators/client-context.decorator';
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
  CarViewResponse,
  QueueCarCommandDto,
  QueuedCarCommandResponse,
} from './dto/car.dto';

/**
 * Called by the cabin unit's dashboard, signed with the unit's secret: it
 * queues commands for the car and reads the car's state. The car itself
 * reports on CarGatewayController with its own derived key.
 */
@ApiTags('device / car')
@ApiErrorResponses(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@DeviceAuth()
@RateLimit(RateLimitPolicies.DEVICE)
@Controller('device/car')
export class DeviceCarController {
  constructor(private readonly cars: CarService) {}

  @Post('commands')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Queue a command for the car (expires in 30 s)' })
  @ApiEnvelopeResponse(QueuedCarCommandResponse)
  async queue(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: QueueCarCommandDto,
    @ClientInfo() client: ClientContext,
  ): Promise<QueuedCarCommandResponse> {
    const command = await this.cars.queueCommand(
      device.id,
      dto.kind,
      dto.cause ?? null,
      client,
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
