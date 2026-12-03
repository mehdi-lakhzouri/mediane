import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  CAR_STATES,
  CarCommandKind,
  DRIVE_OFFLINE,
  type ReportedState,
} from '../../domain/car';

const REPORTED_STATES = [...CAR_STATES, DRIVE_OFFLINE];
const COMMAND_KINDS = Object.values(CarCommandKind);

/** Sent by the car's gateway ECU about once a second. Distances in mm. */
export class CarStatusReportDto {
  @ApiProperty({ enum: REPORTED_STATES })
  @IsIn(REPORTED_STATES)
  state!: ReportedState;

  @ApiProperty({ minimum: 0, maximum: 100, description: 'Motor power, %' })
  @IsInt()
  @Min(0)
  @Max(100)
  speed!: number;

  @ApiProperty({ minimum: 0, maximum: 180, description: 'Servo angle' })
  @IsInt()
  @Min(0)
  @Max(180)
  steer!: number;

  @ApiProperty({ minimum: 0, maximum: 5000 })
  @IsInt()
  @Min(0)
  @Max(5000)
  front!: number;

  @ApiProperty({ minimum: 0, maximum: 5000 })
  @IsInt()
  @Min(0)
  @Max(5000)
  right!: number;

  @ApiProperty({ minimum: 0, maximum: 5000 })
  @IsInt()
  @Min(0)
  @Max(5000)
  rear!: number;

  @ApiProperty({ description: 'The drive ECU receives the sensor frames' })
  @IsBoolean()
  link!: boolean;

  @ApiProperty({ minimum: 0, maximum: 7, description: 'Bit per faulty sensor' })
  @IsInt()
  @Min(0)
  @Max(7)
  faults!: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 6,
    description: 'Drive ECU notice code, once per new notice',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6)
  notice?: number;

  @ApiPropertyOptional({ example: '1.1.0' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9.+_-]{1,32}$/)
  firmware?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Command forwarded to the drive ECU since the last report',
  })
  @IsOptional()
  @IsUUID()
  ack?: string;
}

export class QueueCarCommandDto {
  @ApiProperty({ enum: COMMAND_KINDS })
  @IsIn(COMMAND_KINDS)
  kind!: CarCommandKind;

  @ApiPropertyOptional({ example: 'Cardiac', maxLength: 40 })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9 ._-]{1,40}$/)
  cause?: string;
}

export class PendingCarCommandResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: COMMAND_KINDS }) kind!: CarCommandKind;
}

export class CarReportReceiptResponse {
  @ApiProperty({ type: PendingCarCommandResponse, nullable: true })
  command!: PendingCarCommandResponse | null;
}

export class QueuedCarCommandResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: COMMAND_KINDS }) kind!: CarCommandKind;
  @ApiProperty() expiresAt!: Date;
}

export class CarStatusResponse {
  @ApiProperty({ enum: REPORTED_STATES }) state!: ReportedState;
  @ApiProperty() speed!: number;
  @ApiProperty() steer!: number;
  @ApiProperty() front!: number;
  @ApiProperty() right!: number;
  @ApiProperty() rear!: number;
  @ApiProperty() link!: boolean;
  @ApiProperty() faults!: number;
  @ApiPropertyOptional() firmware?: string;
}

export class CarPendingCommandResponse extends PendingCarCommandResponse {
  @ApiProperty({ nullable: true, type: String }) cause!: string | null;
}

export class CarViewResponse {
  @ApiProperty() online!: boolean;
  @ApiProperty({ type: CarStatusResponse, nullable: true })
  status!: CarStatusResponse | null;
  @ApiProperty({ nullable: true, type: Date }) reportedAt!: Date | null;
  @ApiProperty({ type: CarPendingCommandResponse, nullable: true })
  pendingCommand!: CarPendingCommandResponse | null;
}

export class CarTimelineEntryResponse {
  @ApiProperty() state!: string;
  @ApiProperty() text!: string;
  @ApiProperty() occurredAt!: Date;
}

export class DriverCarResponse extends CarViewResponse {
  @ApiProperty() paired!: boolean;
  @ApiProperty({ type: [CarTimelineEntryResponse] })
  timeline!: CarTimelineEntryResponse[];
}
