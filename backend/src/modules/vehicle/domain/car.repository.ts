import type {
  CarCommandKind,
  CarCommandRecord,
  CarEventRecord,
  StoredCarStatus,
} from './car';

export interface CarSnapshot {
  deviceId: string;
  pairedUserId: string | null;
  /** The timeline a driver sees starts here: never a previous driver's. */
  pairedAt: Date | null;
  status: StoredCarStatus | null;
  reportedAt: Date | null;
  /** The unit assigned to the driver, as printed on it. */
  serialNumber: string;
  label: string;
  /** First status since the current assignment (setup complete). */
  connectedAt: Date | null;
}

export interface FamilyAudience {
  driverFirstName: string;
  /** Family members the driver shares incidents with. */
  memberIds: string[];
}

/** Port. */
export abstract class CarRepository {
  /** Serializes reports and commands for one car. Requires a UnitOfWork. */
  abstract lock(deviceId: string): Promise<void>;

  abstract snapshot(deviceId: string): Promise<CarSnapshot | null>;

  abstract snapshotForDriver(userId: string): Promise<CarSnapshot | null>;

  /** `connected`: also records the first status since the assignment. */
  abstract saveStatus(
    deviceId: string,
    status: StoredCarStatus,
    at: Date,
    connected?: boolean,
  ): Promise<void>;

  abstract addEvents(
    deviceId: string,
    events: { state: string; text: string }[],
    at: Date,
  ): Promise<void>;

  /** Latest entries first, none older than `since`. */
  abstract timeline(
    deviceId: string,
    since: Date | null,
    limit: number,
  ): Promise<CarEventRecord[]>;

  abstract createCommand(
    deviceId: string,
    kind: CarCommandKind,
    cause: string | null,
    expiresAt: Date,
  ): Promise<CarCommandRecord>;

  /** Marks pending commands past their expiry as EXPIRED. */
  abstract expireCommands(deviceId: string, now: Date): Promise<void>;

  /** Replaces earlier pending commands: only the latest one counts. */
  abstract cancelPending(deviceId: string): Promise<void>;

  /** Oldest pending, unexpired command. */
  abstract nextCommand(
    deviceId: string,
    now: Date,
  ): Promise<CarCommandRecord | null>;

  /** @returns whether a pending command of this car was marked delivered. */
  abstract markDelivered(
    deviceId: string,
    commandId: string,
    at: Date,
  ): Promise<boolean>;

  abstract familyAudience(userId: string): Promise<FamilyAudience>;

  /** Retention: timeline entries before `before`. @returns rows removed. */
  abstract deleteEventsBefore(before: Date): Promise<number>;

  /** Retention: settled (delivered or expired) commands created before `before`. */
  abstract deleteSettledCommandsBefore(before: Date): Promise<number>;
}
