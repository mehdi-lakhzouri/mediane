import { Injectable, Logger } from '@nestjs/common';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import type { NotificationRecord } from '../domain/notification';
import {
  type PushMessage,
  PushGateway,
  type PushSendOutcome,
  type PushTarget,
} from '../domain/push-gateway';
import type { StoredPushTarget } from '../domain/push-installation';
import { PushInstallationRepository } from '../domain/push-installation.repository';
import { pushMessageFor } from '../domain/push-message';
import {
  identifierFingerprint,
  PushIdentifierCipher,
} from '../infrastructure/push-identifier.cipher';

/** One stored notification to announce on its owner's phones. */
export interface PushJob {
  userId: string;
  notification: Pick<NotificationRecord, 'id' | 'category' | 'critical'>;
}

interface Attempt {
  target: PushTarget;
  hash: string;
}

/**
 * Sends push notifications once the notification rows are committed.
 *
 * Push is a supplementary, best-effort channel: the notification already
 * sits in the in-app center, and emergency contacts are reached by SMS and
 * e-mail through the safety outbox. So this runs in-process, off the request
 * path, and can never fail or slow down the change that caused it:
 * - a bounded queue (overflow is dropped and counted, never buffered
 *   without limit on a 4 GB server) and two concurrent jobs;
 * - transient FCM errors retried at most twice with a growing delay;
 * - addresses FCM rejects are marked INVALID and never used again;
 * - every job sends each stored notification once per installation, and
 *   the Android `tag` makes a duplicate replace the first on the phone.
 * Work still queued when the process stops is lost: the center keeps it.
 */
@Injectable()
export class PushDispatcher {
  static readonly MAX_QUEUED_JOBS = 1_000;
  static readonly CONCURRENCY = 2;

  private readonly logger = new Logger(PushDispatcher.name);
  private readonly queue: PushJob[] = [];
  private active = 0;
  private idleWaiters: Array<() => void> = [];
  /** Delays before each retry. Overridden in tests. */
  retryDelaysMs: readonly number[] = [1_000, 5_000];

  constructor(
    private readonly gateway: PushGateway,
    private readonly installations: PushInstallationRepository,
    private readonly cipher: PushIdentifierCipher,
    private readonly metrics: AppMetrics,
  ) {
    metrics.pushEnabled.set(gateway.enabled ? 1 : 0);
  }

  get enabled(): boolean {
    return this.gateway.enabled;
  }

  /** Never throws, never waits for FCM. */
  enqueue(jobs: readonly PushJob[]): void {
    if (!this.gateway.enabled || jobs.length === 0) return;
    const room = PushDispatcher.MAX_QUEUED_JOBS - this.queue.length;
    if (room < jobs.length) {
      this.metrics.pushDispatchDropped.inc(
        { reason: 'queue_full' },
        jobs.length - Math.max(room, 0),
      );
      this.logger.warn(
        { dropped: jobs.length - Math.max(room, 0) },
        'Push queue full: notifications stay in the in-app center only',
      );
    }
    if (room > 0) this.queue.push(...jobs.slice(0, room));
    this.pump();
  }

  /** Resolves once nothing is queued or running (tests, shutdown). */
  whenIdle(): Promise<void> {
    if (this.active === 0 && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private pump(): void {
    while (this.active < PushDispatcher.CONCURRENCY && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.active++;
      void this.run(job)
        .catch((error: unknown) => {
          this.metrics.pushDispatchDropped.inc({ reason: 'unexpected_error' });
          this.logger.error(
            { err: error instanceof Error ? error.name : 'unknown' },
            'Push job failed',
          );
        })
        .finally(() => {
          this.active--;
          this.pump();
          if (this.active === 0 && this.queue.length === 0) {
            const waiters = this.idleWaiters;
            this.idleWaiters = [];
            for (const resolve of waiters) resolve();
          }
        });
    }
  }

  private async run(job: PushJob): Promise<void> {
    let stored: StoredPushTarget[];
    try {
      stored = await this.installations.deliverableTargets(
        [job.userId],
        new Date(),
      );
    } catch {
      this.metrics.pushDispatchDropped.inc({ reason: 'lookup_failed' });
      return;
    }
    if (stored.length === 0) return;

    const attempts = this.decrypt(stored);
    if (attempts.length === 0) return;
    await this.sendWithRetries(attempts, pushMessageFor(job.notification));
  }

  private decrypt(stored: readonly StoredPushTarget[]): Attempt[] {
    const attempts: Attempt[] = [];
    const unreadable: string[] = [];
    for (const row of stored) {
      try {
        attempts.push({
          hash: row.identifierHash,
          target: {
            installationId: row.installationId,
            kind: row.kind,
            identifier: this.cipher.decrypt(
              row.identifierCiphertext,
              row.identifierHash,
            ),
          },
        });
      } catch {
        // Key rotated or row tampered with: the phone registers again on
        // its next start, with a fresh row.
        unreadable.push(row.installationId);
      }
    }
    if (unreadable.length > 0) {
      this.metrics.pushDispatchDropped.inc(
        { reason: 'unreadable_identifier' },
        unreadable.length,
      );
      void this.installations
        .markInvalid(unreadable, new Date())
        .catch(() => undefined);
    }
    return attempts;
  }

  private async sendWithRetries(
    initial: readonly Attempt[],
    message: PushMessage,
  ): Promise<void> {
    const priority = message.critical ? 'high' : 'normal';
    const accepted: string[] = [];
    const invalid: Attempt[] = [];
    let pending = [...initial];
    const finalOutcomes = new Map<Attempt, PushSendOutcome>();

    for (let attempt = 0; pending.length > 0; attempt++) {
      if (attempt > 0) await delay(this.retryDelaysMs[attempt - 1]);
      this.metrics.pushAttempts.inc({ priority }, pending.length);
      const result = await this.gateway.send(
        pending.map((a) => a.target),
        message,
      );
      const retry: Attempt[] = [];
      pending.forEach((item, i) => {
        const outcome = result.outcomes[i] ?? 'failed';
        const code = result.errorCodes[i];
        if (code) this.metrics.pushProviderErrors.inc({ code });
        if (outcome === 'accepted') accepted.push(item.target.installationId);
        else if (outcome === 'invalid_identifier') invalid.push(item);
        else if (
          outcome === 'transient' &&
          attempt < this.retryDelaysMs.length
        ) {
          retry.push(item);
          return;
        }
        finalOutcomes.set(item, outcome);
      });
      pending = retry;
    }

    for (const outcome of finalOutcomes.values()) {
      this.metrics.pushResults.inc({ outcome, priority });
    }
    const now = new Date();
    if (invalid.length > 0) {
      this.logger.log(
        {
          installations: invalid.map((a) => identifierFingerprint(a.hash)),
        },
        'FCM rejected push addresses: marked invalid',
      );
      await this.installations
        .markInvalid(
          invalid.map((a) => a.target.installationId),
          now,
        )
        .catch(() => undefined);
    }
    if (accepted.length > 0) {
      await this.installations
        .markDelivered(accepted, now)
        .catch(() => undefined);
    }
  }
}

function delay(ms: number | undefined): Promise<void> {
  if (!ms) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}
