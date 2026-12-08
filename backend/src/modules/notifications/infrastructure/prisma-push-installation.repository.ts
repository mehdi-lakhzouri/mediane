import { Injectable } from '@nestjs/common';
import { PrismaTransactionHost } from '../../../infrastructure/prisma/prisma-transaction.host';
import {
  type PushRegistrationOutcome,
  type PushRegistrationResult,
  PushRevocationReason,
  type StoredPushTarget,
} from '../domain/push-installation';
import {
  type EncryptedPushRegistration,
  PushInstallationRepository,
} from '../domain/push-installation.repository';

@Injectable()
export class PrismaPushInstallationRepository extends PushInstallationRepository {
  constructor(private readonly db: PrismaTransactionHost) {
    super();
  }

  /** Call inside a UnitOfWork: the lookup, upsert and replacement are one change. */
  async register(
    input: EncryptedPushRegistration,
    at: Date,
  ): Promise<PushRegistrationResult> {
    const db = this.db.client;
    const existing = await db.pushInstallation.findUnique({
      where: { identifierHash: input.identifierHash },
      select: { userId: true },
    });
    const outcome: PushRegistrationOutcome = !existing
      ? 'created'
      : existing.userId !== input.userId
        ? 'reassigned'
        : 'refreshed';

    const binding = {
      userId: input.userId,
      sessionId: input.sessionId,
      identifierKind: input.kind,
      identifierCiphertext: input.identifierCiphertext,
      platform: input.platform,
      appVersion: input.appVersion,
      status: 'ACTIVE' as const,
      revokedAt: null,
      revokedReason: null,
      lastSeenAt: at,
    };
    // Upsert on the unique hash: two concurrent registrations of the same
    // address end in one row, never a constraint error.
    const installation = await db.pushInstallation.upsert({
      where: { identifierHash: input.identifierHash },
      create: { identifierHash: input.identifierHash, ...binding },
      update: binding,
      select: { id: true },
    });

    // One address per session: a refreshed FCM address replaces the old one.
    const { count: replaced } = await db.pushInstallation.updateMany({
      where: {
        sessionId: input.sessionId,
        status: 'ACTIVE',
        id: { not: installation.id },
      },
      data: {
        status: 'REVOKED',
        revokedAt: at,
        revokedReason: PushRevocationReason.REPLACED,
      },
    });

    return {
      installationId: installation.id,
      outcome,
      previousUserId: outcome === 'reassigned' ? existing!.userId : null,
      replaced,
    };
  }

  async revokeSession(
    userId: string,
    sessionId: string,
    reason: PushRevocationReason,
    at: Date,
  ): Promise<number> {
    // Scoped to the owner: a session id alone never revokes anything.
    const { count } = await this.db.client.pushInstallation.updateMany({
      where: { userId, sessionId, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: at, revokedReason: reason },
    });
    return count;
  }

  countCreatedSince(userId: string, since: Date): Promise<number> {
    return this.db.client.pushInstallation.count({
      where: { userId, createdAt: { gte: since } },
    });
  }

  async deliverableTargets(
    userIds: readonly string[],
    at: Date,
  ): Promise<StoredPushTarget[]> {
    if (userIds.length === 0) return [];
    const rows = await this.db.client.pushInstallation.findMany({
      where: {
        userId: { in: [...userIds] },
        status: 'ACTIVE',
        session: {
          revokedAt: null,
          expiresAt: { gt: at },
          absoluteExpiresAt: { gt: at },
        },
        user: { status: 'ACTIVE', suspendedAt: null, deletedAt: null },
      },
      select: {
        id: true,
        userId: true,
        identifierKind: true,
        identifierHash: true,
        identifierCiphertext: true,
      },
    });
    return rows.map((row) => ({
      installationId: row.id,
      userId: row.userId,
      kind: row.identifierKind,
      identifierHash: row.identifierHash,
      identifierCiphertext: row.identifierCiphertext,
    }));
  }

  async markInvalid(installationIds: readonly string[], at: Date) {
    if (installationIds.length === 0) return;
    await this.db.client.pushInstallation.updateMany({
      where: { id: { in: [...installationIds] }, status: 'ACTIVE' },
      data: {
        status: 'INVALID',
        revokedAt: at,
        revokedReason: PushRevocationReason.PROVIDER_REJECTED,
      },
    });
  }

  async markDelivered(installationIds: readonly string[], at: Date) {
    if (installationIds.length === 0) return;
    await this.db.client.pushInstallation.updateMany({
      where: { id: { in: [...installationIds] } },
      data: { lastDeliveredAt: at },
    });
  }

  async cleanUp(
    at: Date,
    deleteBefore: Date,
  ): Promise<{ sessionEnded: number; deleted: number }> {
    const { count: sessionEnded } =
      await this.db.client.pushInstallation.updateMany({
        where: {
          status: 'ACTIVE',
          session: {
            OR: [
              { revokedAt: { not: null } },
              { expiresAt: { lte: at } },
              { absoluteExpiresAt: { lte: at } },
            ],
          },
        },
        data: {
          status: 'REVOKED',
          revokedAt: at,
          revokedReason: PushRevocationReason.SESSION_ENDED,
        },
      });
    const { count: deleted } = await this.db.client.pushInstallation.deleteMany(
      {
        where: {
          status: { in: ['REVOKED', 'INVALID'] },
          updatedAt: { lt: deleteBefore },
        },
      },
    );
    return { sessionEnded, deleted };
  }

  async countByStatus(): Promise<Array<{ status: string; count: number }>> {
    const groups = await this.db.client.pushInstallation.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    return groups.map((group) => ({
      status: group.status,
      count: group._count._all,
    }));
  }
}
