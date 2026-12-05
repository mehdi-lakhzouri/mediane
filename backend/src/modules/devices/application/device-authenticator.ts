import { Inject, Injectable, Logger } from '@nestjs/common';
import { safetyConfig, type SafetyConfig } from '../../../config';
import {
  AppMetrics,
  type DeviceAuthFailureReason,
} from '../../../infrastructure/observability/app-metrics';
import {
  type AuthenticatedDevice,
  DeviceCredential,
  DeviceStatus,
} from '../domain/device';
import { DeviceAuthenticationError } from '../domain/device.errors';
import { DeviceRepository } from '../domain/device.repository';
import {
  deriveCarKey,
  DeviceHeaders,
  isFreshTimestamp,
  isValidSignature,
  NONCE_PATTERN,
} from '../domain/device-signature';
import { DeviceSecretCipher } from '../infrastructure/device-secret.cipher';

export interface IncomingDeviceRequest {
  method: string;
  /** Path with query string, as signed by the unit. */
  path: string;
  header(name: string): string | undefined;
  /** Exact bytes received; empty for bodiless requests. */
  rawBody: Buffer;
  /** Key the route accepts; defaults to the unit's own secret. */
  credential?: DeviceCredential;
}

export interface VerifiedDeviceRequest {
  device: AuthenticatedDevice;
  /** Key the request was signed with (unit secret or car key). */
  key: Buffer;
  nonce: string;
}

/**
 * Verifies a signed device request: known active unit, fresh timestamp,
 * valid HMAC with the key the route accepts (unit or car), nonce never seen
 * before. Every failure looks the same to the
 * caller (the reason is only counted in metrics). The nonce is consumed only
 * after the signature checks out, so forged requests cannot burn a legitimate
 * unit's nonces.
 */
@Injectable()
export class DeviceAuthenticator {
  private readonly logger = new Logger(DeviceAuthenticator.name);

  constructor(
    private readonly devices: DeviceRepository,
    private readonly cipher: DeviceSecretCipher,
    @Inject(safetyConfig.KEY) private readonly config: SafetyConfig,
    private readonly metrics: AppMetrics,
  ) {}

  async authenticate(
    request: IncomingDeviceRequest,
    now = new Date(),
  ): Promise<AuthenticatedDevice> {
    return (await this.verify(request, now)).device;
  }

  /**
   * Same checks, and also returns the key the request was signed with and
   * its nonce, to sign the reply. The key never leaves the request.
   */
  async verify(
    request: IncomingDeviceRequest,
    now = new Date(),
  ): Promise<VerifiedDeviceRequest> {
    const serial = request.header(DeviceHeaders.SERIAL);
    const timestamp = request.header(DeviceHeaders.TIMESTAMP);
    const nonce = request.header(DeviceHeaders.NONCE);
    const signature = request.header(DeviceHeaders.SIGNATURE)?.toLowerCase();

    if (
      !serial ||
      !timestamp ||
      !nonce ||
      !signature ||
      !NONCE_PATTERN.test(nonce)
    ) {
      throw this.failure('malformed');
    }
    if (!isFreshTimestamp(timestamp, now, this.config.signatureWindowSeconds)) {
      throw this.failure('stale_timestamp');
    }

    const device = await this.devices.findCredentials(serial);
    if (!device || device.status !== DeviceStatus.ACTIVE) {
      throw this.failure('unknown_device');
    }

    let secret: Buffer;
    try {
      const unitSecret = this.cipher.decrypt(device.secretEnc, device.id);
      secret =
        request.credential === DeviceCredential.CAR
          ? deriveCarKey(unitSecret)
          : unitSecret;
    } catch {
      // Key rotation mistake or tampering: never leak which.
      this.logger.error(`Device secret could not be decrypted (${device.id})`);
      throw this.failure('secret_unreadable', device.id);
    }

    const valid = isValidSignature(
      secret,
      {
        method: request.method,
        path: request.path,
        timestamp,
        nonce,
        body: request.rawBody,
      },
      signature,
    );
    if (!valid) throw this.failure('invalid_signature', device.id);

    const expiresAt = new Date(
      now.getTime() + this.config.signatureWindowSeconds * 2 * 1000,
    );
    if (!(await this.devices.consumeNonce(device.id, nonce, expiresAt))) {
      // A valid signature seen before: the request was captured and replayed.
      throw this.failure('nonce_replayed', device.id);
    }

    return {
      device: {
        id: device.id,
        serialNumber: device.serialNumber,
        pairedUserId: device.pairedUserId,
      },
      key: secret,
      nonce,
    };
  }

  private failure(
    reason: DeviceAuthFailureReason,
    deviceId?: string,
  ): DeviceAuthenticationError {
    this.metrics.deviceAuthFailures.inc({ reason });
    return new DeviceAuthenticationError(reason, deviceId);
  }
}
