import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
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
  REPLY_SIGNATURE_HEADER,
  signCarReply,
} from '../../devices/domain/device-signature';
import {
  CurrentDevice,
  DeviceAuth,
  replySignature,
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
  @ApiHeader({
    name: REPLY_SIGNATURE_HEADER,
    description:
      'Response header: HMAC of the command bound to the report nonce (signCarReply).',
  })
  async report(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: CarStatusReportDto,
    @ClientInfo() client: ClientContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CarReportReceiptResponse> {
    const { ack, ...report } = dto;
    const receipt = await this.cars.report(device.id, report, ack, client);
    // The car only forwards a command whose reply signature checks out.
    res.setHeader(
      REPLY_SIGNATURE_HEADER,
      replySignature(req, (key, nonce) =>
        signCarReply(key, nonce, receipt.command),
      ),
    );
    return receipt;
  }
}
