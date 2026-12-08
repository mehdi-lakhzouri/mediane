import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { PushIdentifierKind } from '../../domain/push-gateway';
import {
  PushInstallationPolicy,
  PushPlatform,
} from '../../domain/push-installation';

const KINDS = Object.values(PushIdentifierKind);
const PLATFORMS = Object.values(PushPlatform);

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class RegisterPushInstallationDto {
  @ApiProperty({
    description:
      'FCM registration token or Firebase installation id. Stored encrypted, never returned.',
    maxLength: PushInstallationPolicy.MAX_IDENTIFIER_LENGTH,
  })
  @Transform(trim)
  @IsString()
  @MaxLength(PushInstallationPolicy.MAX_IDENTIFIER_LENGTH)
  // FCM addresses: letters, digits and - _ : . only.
  @Matches(/^[A-Za-z0-9_:.-]{20,}$/, {
    message: 'identifier is not a push address',
  })
  identifier!: string;

  @ApiProperty({ enum: KINDS })
  @IsIn(KINDS)
  identifierKind!: PushIdentifierKind;

  @ApiProperty({ enum: PLATFORMS })
  @IsIn(PLATFORMS)
  platform!: PushPlatform;

  @ApiPropertyOptional({ example: '1.3.0+4', maxLength: 32 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[0-9A-Za-z.+-]{1,32}$/, { message: 'appVersion is invalid' })
  appVersion?: string;
}

export class PushInstallationResponse {
  @ApiProperty({ format: 'uuid' }) installationId!: string;

  @ApiProperty({
    enum: ['created', 'refreshed', 'reassigned'],
    description: 'refreshed: the same address confirmed again (idempotent)',
  })
  outcome!: string;

  @ApiProperty({
    description:
      'Whether the server currently sends push notifications (feature flag). The registration is kept either way.',
  })
  pushEnabled!: boolean;
}
