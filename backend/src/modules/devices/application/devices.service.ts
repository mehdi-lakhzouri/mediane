import { randomBytes, randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { ClientContext } from '../../../common/application/client-context';
import { UnitOfWork } from '../../../common/application/unit-of-work';
import { uuidv7 } from '../../../common/domain/uuid';
import { AuditService } from '../../audit/application/audit.service';
import { NotificationsService } from '../../notifications/application/notifications.service';
import type { NotificationMessage } from '../../notifications/domain/notification-catalog';
import { AccountState } from '../../users/domain/account-state';
import { Role } from '../../users/domain/role';
import { UserRepository } from '../../users/domain/user.repository';
import {
  type DeviceRecord,
  DevicePolicy,
  DeviceStatus,
} from '../domain/device';
import {
  DeviceNotFoundError,
  DevicePairingTargetError,
  DeviceRevokedError,
  DeviceStillAssignedError,
  NoDeviceSerialAvailableError,
} from '../domain/device.errors';
import {
  type DeviceListFilter,
  DeviceRepository,
} from '../domain/device.repository';
import { DeviceSecretCipher } from '../infrastructure/device-secret.cipher';
import type { RuntimeHealth } from '../domain/runtime-health';

/** An administrator in the console, or an operator on the CLI (`adminId: null`). */
export interface DeviceAdminActor {
  adminId: string | null;
  client?: ClientContext;
}

/** Returned once, at registration or rotation: the secret is never readable again. */
export interface DeviceWithSecret {
  device: DeviceRecord;
  /** base64url of 32 random bytes, to load into the unit. */
  secret: string;
}

/**
 * Driver accounts that may carry a unit: every state but suspended or
 * deleted, so an administrator can invite a driver and assign their unit in
 * one go. The driver connects the car once they have signed in.
 */
const PAIRABLE_STATES: readonly AccountState[] = [
  AccountState.INVITED,
  AccountState.PASSWORD_CHANGE_REQUIRED,
  AccountState.MFA_SETUP_REQUIRED,
  AccountState.PROFILE_SETUP_REQUIRED,
  AccountState.ACTIVE,
];

const SERIAL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SERIAL_PREFIXES = [
  'CG',
  ...Array.from(SERIAL_LETTERS).flatMap((first) =>
    Array.from(SERIAL_LETTERS, (second) => first + second).filter(
      (prefix) => prefix !== 'CG',
    ),
  ),
];
const SERIAL_SUFFIX_COUNT = 1000;

/**
 * Administrator lifecycle of in-cabin units: register, pair with a driver,
 * unpair, revoke, rotate the signing secret. Administrators never see
 * medical data through this module.
 */
@Injectable()
export class DevicesService {
  private readonly logger = new Logger(DevicesService.name);

  constructor(
    private readonly devices: DeviceRepository,
    private readonly users: UserRepository,
    private readonly cipher: DeviceSecretCipher,
    private readonly unitOfWork: UnitOfWork,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async register(
    input: { serialNumber: string; label: string },
    actor: DeviceAdminActor,
  ): Promise<DeviceWithSecret> {
    const id = uuidv7();
    const secret = randomBytes(DevicePolicy.SECRET_BYTES);
    const device = await this.unitOfWork.run(async () => {
      const created = await this.devices.create({
        id,
        serialNumber: input.serialNumber.trim(),
        label: input.label.trim(),
        secretEnc: this.cipher.encrypt(secret, id),
        createdById: actor.adminId,
      });
      await this.record('DEVICE_REGISTERED', created.id, actor);
      return created;
    });
    return { device, secret: secret.toString('base64url') };
  }

  /** A suggestion only. The database still enforces uniqueness on insert. */
  async suggestSerialNumber(): Promise<string> {
    // Start at a random suffix so concurrent suggestions tend to differ.
    const start = randomInt(SERIAL_SUFFIX_COUNT);
    for (const prefix of SERIAL_PREFIXES) {
      const registered = await this.devices.findSerialNumbersStartingWith(
        `${prefix}-`,
      );
      const taken = new Set(registered.map((serial) => serial.toUpperCase()));
      for (let offset = 0; offset < SERIAL_SUFFIX_COUNT; offset++) {
        const number = (start + offset) % SERIAL_SUFFIX_COUNT;
        const candidate = `${prefix}-${String(number).padStart(3, '0')}`;
        if (!taken.has(candidate)) return candidate;
      }
    }
    throw new NoDeviceSerialAvailableError();
  }

  list(
    filter: DeviceListFilter,
  ): Promise<{ items: DeviceRecord[]; totalItems: number }> {
    return this.devices.list(filter);
  }

  async get(id: string): Promise<DeviceRecord> {
    const device = await this.devices.findById(id);
    if (!device) throw new DeviceNotFoundError();
    return device;
  }

  /** The unit paired with a driver, if any. */
  pairedWith(userId: string): Promise<DeviceRecord | null> {
    return this.devices.findByPairedUser(userId);
  }

  /**
   * Assigns the unit to a driver (or moves it to another one). The driver
   * then connects the car from the app; `connectedAt` restarts, so the new
   * driver sets it up and gets their own history.
   */
  async pair(
    id: string,
    userId: string,
    actor: DeviceAdminActor,
  ): Promise<DeviceRecord> {
    const device = await this.get(id);
    if (device.status === DeviceStatus.REVOKED) throw new DeviceRevokedError();
    const user = await this.users.findById(userId);
    if (
      !user ||
      user.role !== Role.DRIVER ||
      !PAIRABLE_STATES.includes(user.accountState)
    ) {
      throw new DevicePairingTargetError();
    }
    if (device.pairedUserId === userId) return device;

    const paired = await this.unitOfWork.run(async () => {
      const updated = await this.devices.update(id, {
        associationId: uuidv7(),
        runtimeHealth: null,
        pairedUserId: userId,
        pairedAt: new Date(),
        connectedAt: null,
      });
      await this.record('DEVICE_PAIRED', id, actor, {
        userId,
        previousUserId: device.pairedUserId,
      });
      return updated;
    });
    if (device.pairedUserId) {
      await this.tell(device.pairedUserId, { type: 'CABIN_UNIT_UNASSIGNED' });
    }
    await this.tell(userId, {
      type: 'CABIN_UNIT_ASSIGNED',
      serialNumber: paired.serialNumber,
    });
    return paired;
  }

  async unpair(id: string, actor: DeviceAdminActor): Promise<DeviceRecord> {
    const device = await this.get(id);
    if (!device.pairedUserId) return device;
    const unpaired = await this.unitOfWork.run(async () => {
      const updated = await this.devices.update(id, {
        associationId: uuidv7(),
        runtimeHealth: null,
        pairedUserId: null,
        pairedAt: null,
        connectedAt: null,
      });
      await this.record('DEVICE_UNPAIRED', id, actor, {
        userId: device.pairedUserId,
      });
      return updated;
    });
    await this.tell(device.pairedUserId, { type: 'CABIN_UNIT_UNASSIGNED' });
    return unpaired;
  }

  /** Permanent: the unit can no longer authenticate and is unpaired. */
  async revoke(id: string, actor: DeviceAdminActor): Promise<DeviceRecord> {
    const device = await this.get(id);
    if (device.status === DeviceStatus.REVOKED) return device;
    const revoked = await this.unitOfWork.run(async () => {
      const updated = await this.devices.update(id, {
        associationId: uuidv7(),
        runtimeHealth: null,
        status: DeviceStatus.REVOKED,
        revokedAt: new Date(),
        pairedUserId: null,
        pairedAt: null,
        connectedAt: null,
      });
      await this.record('DEVICE_REVOKED', id, actor, {
        userId: device.pairedUserId,
      });
      return updated;
    });
    if (device.pairedUserId) {
      await this.tell(device.pairedUserId, { type: 'CABIN_UNIT_UNASSIGNED' });
    }
    return revoked;
  }

  /**
   * Removes a unit that is no longer assigned (registered by mistake,
   * revoked, scrapped). Its signed requests stop at once. The driver's medical
   * history is kept; the audit entry keeps the serial number.
   */
  async delete(id: string, actor: DeviceAdminActor): Promise<void> {
    const device = await this.get(id);
    if (device.pairedUserId) throw new DeviceStillAssignedError();
    await this.unitOfWork.run(async () => {
      await this.devices.lock(id);
      const current = await this.devices.findById(id);
      if (current?.pairedUserId) throw new DeviceStillAssignedError();
      await this.devices.delete(id);
      await this.record('DEVICE_DELETED', id, actor, {
        serialNumber: device.serialNumber,
        label: device.label,
        status: device.status,
      });
    });
  }

  /** The previous secret stops working immediately. */
  async rotateSecret(
    id: string,
    actor: DeviceAdminActor,
  ): Promise<DeviceWithSecret> {
    const device = await this.get(id);
    if (device.status === DeviceStatus.REVOKED) throw new DeviceRevokedError();
    const secret = randomBytes(DevicePolicy.SECRET_BYTES);
    const rotated = await this.unitOfWork.run(async () => {
      const updated = await this.devices.update(id, {
        secretEnc: this.cipher.encrypt(secret, id),
        secretRotatedAt: new Date(),
      });
      await this.record('DEVICE_SECRET_ROTATED', id, actor);
      return updated;
    });
    return { device: rotated, secret: secret.toString('base64url') };
  }

  /** Called by the unit itself; no audit entry (frequent, non-sensitive). */
  async heartbeat(
    deviceId: string,
    firmwareVersion: string | undefined,
    runtimeHealth?: RuntimeHealth,
  ): Promise<void> {
    await this.devices.update(deviceId, {
      lastSeenAt: new Date(),
      // Back online: the next silence is reported again.
      offlineNotifiedAt: null,
      ...(firmwareVersion ? { firmwareVersion } : {}),
      runtimeHealth: runtimeHealth ?? null,
    });
  }

  /** Best effort, after the change is committed: it never undoes it. */
  private async tell(
    userId: string,
    message: NotificationMessage,
  ): Promise<void> {
    try {
      await this.notifications.notify(userId, message);
    } catch (error) {
      this.logger.error(
        `Notification ${message.type} failed: ${String(error)}`,
      );
    }
  }

  private record(
    action:
      | 'DEVICE_REGISTERED'
      | 'DEVICE_PAIRED'
      | 'DEVICE_UNPAIRED'
      | 'DEVICE_REVOKED'
      | 'DEVICE_SECRET_ROTATED'
      | 'DEVICE_DELETED',
    deviceId: string,
    actor: DeviceAdminActor,
    metadata?: Record<string, string | null>,
  ): Promise<void> {
    return this.audit.record({
      action,
      actor: actor.adminId
        ? { type: 'USER', userId: actor.adminId }
        : { type: 'CLI' },
      target: { type: 'DEVICE', id: deviceId },
      client: actor.client,
      metadata,
    });
  }
}
