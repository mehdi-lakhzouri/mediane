import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ClientContext } from '../../../common/application/client-context';
import { ClientInfo } from '../../../common/http/decorators/client-context.decorator';
import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from '../../../common/http/swagger/api-envelope.decorators';
import {
  type AuthenticatedDevice,
  DeviceCredential,
} from '../../devices/domain/device';
import {
  CurrentDevice,
  DeviceAuth,
} from '../../devices/presentation/device-auth.guard';
import {
  RateLimit,
  RateLimitPolicies,
} from '../../security/presentation/rate-limit.policies';
import { CarService } from '../application/car.service';
import { CarReportReceiptResponse, CarStatusReportDto } from './dto/car.dto';

/**
 * Called by the robot car's gateway ECU about once a second. It signs with
 * the car key derived from the unit's secret (`deriveCarKey`), which is
 * accepted here and nowhere else: a car taken apart cannot report medical
 * events or queue commands.
 */
@ApiTags('device / car')
@ApiErrorResponses(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@DeviceAuth(DeviceCredential.CAR)
@RateLimit(RateLimitPolicies.DEVICE)
@Controller('device/car')
export class CarGatewayController {
  constructor(private readonly cars: CarService) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Report the car state; the answer carries the next command',
    description: 'Signed with the car key, not the unit secret.',
  })
  @ApiEnvelopeResponse(CarReportReceiptResponse)
  report(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: CarStatusReportDto,
    @ClientInfo() client: ClientContext,
  ): Promise<CarReportReceiptResponse> {
    const { ack, ...report } = dto;
    return this.cars.report(device.id, report, ack, client);
  }
}
