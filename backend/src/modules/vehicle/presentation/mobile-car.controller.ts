import { Controller, Get, HttpStatus } from '@nestjs/common';
import { SensitiveDataAccess } from '../../../infrastructure/security-events/sensitive-data-access';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from '../../../common/http/swagger/api-envelope.decorators';
import { ApiMobileAuth } from '../../../common/http/swagger/api-security.decorators';
import type { AuthenticatedUser } from '../../auth/domain/authenticated-user';
import {
  CurrentUser,
  Roles,
} from '../../auth/presentation/decorators/auth.decorators';
import { Role } from '../../users/domain/role';
import { CarService, type DriverCarView } from '../application/car.service';
import { DriverCarResponse } from './dto/car.dto';

@ApiTags('mobile')
@Controller('mobile')
export class MobileCarController {
  constructor(private readonly cars: CarService) {}

  @SensitiveDataAccess({
    action: 'privacy.medical_data_read',
    category: 'vehicle_status',
    scope: 'self',
  })
  @Get('car')
  @Roles(Role.DRIVER)
  @ApiMobileAuth()
  @ApiOperation({
    summary: "Live state and recent timeline of the driver's car",
  })
  @ApiEnvelopeResponse(DriverCarResponse)
  @ApiErrorResponses(HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
  getCar(@CurrentUser() principal: AuthenticatedUser): Promise<DriverCarView> {
    return this.cars.driverView(principal.userId);
  }
}
