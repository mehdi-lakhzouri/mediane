export const DeviceStatus = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
} as const;
export type DeviceStatus = (typeof DeviceStatus)[keyof typeof DeviceStatus];

/**
 * Where a unit is in its three setup steps: an administrator assigns it to
 * a driver, the driver connects the car (Bluetooth, then WiFi), and the
 * backend confirms it on the car's first signed status. Whether it is
 * online right now is a separate, live signal.
 */
export const DeviceSetup = {
  /** No driver: nothing to connect yet. */
  UNASSIGNED: 'UNASSIGNED',
  /** Assigned; the driver still has to give the car its network. */
  NETWORK_PENDING: 'NETWORK_PENDING',
  /** The car reported since the assignment. */
  CONNECTED: 'CONNECTED',
} as const;
export type DeviceSetup = (typeof DeviceSetup)[keyof typeof DeviceSetup];

export function setupStage(device: {
  pairedUserId: string | null;
  connectedAt: Date | null;
}): DeviceSetup {
  if (!device.pairedUserId) return DeviceSetup.UNASSIGNED;
  return device.connectedAt
    ? DeviceSetup.CONNECTED
    : DeviceSetup.NETWORK_PENDING;
}

/** An in-cabin detection unit, as seen by administrators. */
export interface DeviceRecord {
  id: string;
  serialNumber: string;
  label: string;
  status: DeviceStatus;
  pairedUserId: string | null;
  /** Display details of the paired driver, for administrators. */
  pairedDriver: { firstName: string; lastName: string; email: string } | null;
  pairedAt: Date | null;
  firmwareVersion: string | null;
  associationId: string;
  runtimeHealth: import('./runtime-health').RuntimeHealth | null;
  lastSeenAt: Date | null;
  /** First signed car status since the current assignment. */
  connectedAt: Date | null;
  /** Derived from the assignment and `connectedAt`. */
  setup: DeviceSetup;
  secretRotatedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

/** Only the authenticator ever sees the encrypted secret. */
export interface DeviceCredentials {
  id: string;
  serialNumber: string;
  status: DeviceStatus;
  pairedUserId: string | null;
  secretEnc: string;
}

/**
 * Which key a signed request must carry. The cabin unit signs with its own
 * secret; the robot car's gateway with a key derived from it
 * (`deriveCarKey`), accepted only on the car's status route.
 */
export const DeviceCredential = {
  UNIT: 'UNIT',
  CAR: 'CAR',
} as const;
export type DeviceCredential =
  (typeof DeviceCredential)[keyof typeof DeviceCredential];

/** The unit behind a verified request. */
export interface AuthenticatedDevice {
  id: string;
  serialNumber: string;
  pairedUserId: string | null;
}

export const DevicePolicy = {
  SERIAL_MAX_LENGTH: 64,
  LABEL_MAX_LENGTH: 100,
  SECRET_BYTES: 32,
  /** A paired unit silent for this long is reported offline to its driver. */
  OFFLINE_AFTER_MS: 10 * 60_000,
} as const;
