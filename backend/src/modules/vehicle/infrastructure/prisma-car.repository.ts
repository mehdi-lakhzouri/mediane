import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaTransactionHost } from '../../../infrastructure/prisma/prisma-transaction.host';
import type {
  CarCommandKind,
  CarCommandRecord,
  CarEventRecord,
  StoredCarStatus,
} from '../domain/car';
import {
  CarRepository,
  type CarSnapshot,
  type FamilyAudience,
} from '../domain/car.repository';

const REACHABLE = { deletedAt: null, suspendedAt: null } as const;

const SNAPSHOT_SELECT = {
  id: true,
  pairedUserId: true,
  pairedAt: true,
  carStatus: true,
  carStatusAt: true,
  serialNumber: true,
  label: true,
  connectedAt: true,
} as const satisfies Prisma.VehicleDeviceSelect;

const COMMAND_SELECT = {
  id: true,
  kind: true,
  cause: true,
  createdAt: true,
  expiresAt: true,
} as const satisfies Prisma.CarCommandSelect;

function toSnapshot(
  row: Prisma.VehicleDeviceGetPayload<{ select: typeof SNAPSHOT_SELECT }>,
): CarSnapshot {
  return {
    deviceId: row.id,
    pairedUserId: row.pairedUserId,
    pairedAt: row.pairedAt,
    status: (row.carStatus as StoredCarStatus | null) ?? null,
    reportedAt: row.carStatusAt,
    serialNumber: row.serialNumber,
    label: row.label,
    connectedAt: row.connectedAt,
  };
}

@Injectable()
export class PrismaCarRepository extends CarRepository {
  constructor(private readonly db: PrismaTransactionHost) {
    super();
  }

  async lock(deviceId: string): Promise<void> {
    await this.db.client
      .$queryRaw`SELECT "id" FROM "vehicle_devices" WHERE "id" = ${deviceId}::uuid FOR UPDATE`;
  }

  async snapshot(deviceId: string): Promise<CarSnapshot | null> {
    const row = await this.db.client.vehicleDevice.findUnique({
      where: { id: deviceId },
      select: SNAPSHOT_SELECT,
    });
    return row ? toSnapshot(row) : null;
  }

  async snapshotForDriver(userId: string): Promise<CarSnapshot | null> {
    const row = await this.db.client.vehicleDevice.findFirst({
      where: { pairedUserId: userId, status: 'ACTIVE' },
      select: SNAPSHOT_SELECT,
    });
    return row ? toSnapshot(row) : null;
  }

  async saveStatus(
    deviceId: string,
    status: StoredCarStatus,
    at: Date,
    connected = false,
  ): Promise<void> {
    await this.db.client.vehicleDevice.update({
      where: { id: deviceId },
      data: {
        carStatus: { ...status },
        carStatusAt: at,
        ...(connected ? { connectedAt: at } : {}),
      },
    });
  }

  async addEvents(
    deviceId: string,
    events: { state: string; text: string }[],
    at: Date,
  ): Promise<void> {
    if (events.length === 0) return;
    // Keep their order in the timeline even though they share one report.
    await this.db.client.carEvent.createMany({
      data: events.map((e, i) => ({
        deviceId,
        state: e.state,
        text: e.text,
        occurredAt: new Date(at.getTime() + i),
      })),
    });
  }

  timeline(
    deviceId: string,
    since: Date | null,
    limit: number,
  ): Promise<CarEventRecord[]> {
    return this.db.client.carEvent.findMany({
      where: { deviceId, ...(since ? { occurredAt: { gte: since } } : {}) },
      orderBy: { occurredAt: 'desc' },
      take: limit,
      select: { state: true, text: true, occurredAt: true },
    });
  }

  createCommand(
    deviceId: string,
    kind: CarCommandKind,
    cause: string | null,
    expiresAt: Date,
  ): Promise<CarCommandRecord> {
    return this.db.client.carCommand.create({
      data: { deviceId, kind, cause, expiresAt },
      select: COMMAND_SELECT,
    });
  }

  async expireCommands(deviceId: string, now: Date): Promise<void> {
    await this.db.client.carCommand.updateMany({
      where: { deviceId, status: 'PENDING', expiresAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
  }

  async cancelPending(deviceId: string): Promise<void> {
    await this.db.client.carCommand.updateMany({
      where: { deviceId, status: 'PENDING' },
      data: { status: 'EXPIRED' },
    });
  }

  nextCommand(deviceId: string, now: Date): Promise<CarCommandRecord | null> {
    return this.db.client.carCommand.findFirst({
      where: { deviceId, status: 'PENDING', expiresAt: { gt: now } },
      orderBy: { createdAt: 'asc' },
      select: COMMAND_SELECT,
    });
  }

  async markDelivered(
    deviceId: string,
    commandId: string,
    at: Date,
  ): Promise<boolean> {
    const { count } = await this.db.client.carCommand.updateMany({
      where: { id: commandId, deviceId, status: 'PENDING' },
      data: { status: 'DELIVERED', deliveredAt: at },
    });
    return count > 0;
  }

  async deleteEventsBefore(before: Date): Promise<number> {
    const { count } = await this.db.client.carEvent.deleteMany({
      where: { occurredAt: { lt: before } },
    });
    return count;
  }

  async deleteSettledCommandsBefore(before: Date): Promise<number> {
    const { count } = await this.db.client.carCommand.deleteMany({
      where: { status: { not: 'PENDING' }, createdAt: { lt: before } },
    });
    return count;
  }

  async familyAudience(userId: string): Promise<FamilyAudience> {
    const user = await this.db.client.user.findUnique({
      where: { id: userId },
      select: {
        firstName: true,
        familyMembership: { select: { familyId: true, shareIncidents: true } },
      },
    });
    const membership = user?.familyMembership;
    const members = membership?.shareIncidents
      ? await this.db.client.familyMember.findMany({
          where: {
            familyId: membership.familyId,
            userId: { not: userId },
            user: REACHABLE,
          },
          select: { userId: true },
        })
      : [];
    return {
      driverFirstName: user?.firstName ?? '',
      memberIds: members.map((m) => m.userId),
    };
  }
}
