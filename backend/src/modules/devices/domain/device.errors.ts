import { AppError, ErrorKind } from '../../../common/errors';

export class DeviceNotFoundError extends AppError {
  readonly kind = ErrorKind.NOT_FOUND;

  constructor() {
    super('DEVICE_NOT_FOUND', 'This device does not exist.');
  }
}

export class DeviceSerialTakenError extends AppError {
  readonly kind = ErrorKind.CONFLICT;

  constructor() {
    super(
      'DEVICE_SERIAL_TAKEN',
      'A device with this serial number is already registered.',
    );
  }
}

export class NoDeviceSerialAvailableError extends AppError {
  readonly kind = ErrorKind.CONFLICT;

  constructor() {
    super('DEVICE_SERIAL_UNAVAILABLE', 'No serial number is available.');
  }
}

export class DeviceRevokedError extends AppError {
  readonly kind = ErrorKind.BUSINESS_RULE;

  constructor() {
    super('DEVICE_REVOKED', 'This device has been revoked.');
  }
}

/** A unit still assigned to a driver is unassigned before it is deleted. */
export class DeviceStillAssignedError extends AppError {
  readonly kind = ErrorKind.BUSINESS_RULE;

  constructor() {
    super(
      'DEVICE_STILL_ASSIGNED',
      'Unassign this device from its driver before deleting it.',
    );
  }
}

export class DriverAlreadyPairedError extends AppError {
  readonly kind = ErrorKind.CONFLICT;

  constructor() {
    super(
      'DRIVER_ALREADY_PAIRED',
      'This driver already has a device. Unpair it first.',
    );
  }
}

export class DevicePairingTargetError extends AppError {
  readonly kind = ErrorKind.BUSINESS_RULE;

  constructor() {
    super(
      'DEVICE_PAIRING_INVALID',
      'Devices can only be paired with an existing, non-suspended driver.',
    );
  }
}

/**
 * Unknown unit, bad signature, stale timestamp, replayed nonce or revoked
 * unit: one answer, so the endpoint is not an oracle.
 */
export class DeviceAuthenticationError extends AppError {
  readonly kind = ErrorKind.UNAUTHENTICATED;

  /**
   * @param reason internal cause (`invalid_signature`, `nonce_replayed`…),
   *   for metrics and the security log only: never sent to the caller.
   * @param deviceId the unit the request named, once it is known.
   */
  constructor(
    readonly reason: string = 'unspecified',
    readonly deviceId?: string,
  ) {
    super('DEVICE_AUTH_FAILED', 'Device authentication failed.');
  }
}

/**
 * A device request that reached the API over plain HTTP in production. Its
 * signature may already have been seen on the wire: it is never accepted.
 */
export class DeviceTransportError extends AppError {
  readonly kind = ErrorKind.FORBIDDEN;

  constructor() {
    super('HTTPS_REQUIRED', 'Devices must connect over HTTPS.');
  }
}

/** A verified unit without a driver cannot report events. */
export class DeviceNotPairedError extends AppError {
  readonly kind = ErrorKind.BUSINESS_RULE;

  constructor() {
    super('DEVICE_NOT_PAIRED', 'This device is not paired with a driver.');
  }
}
