import { Logger } from '@nestjs/common';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import {
  type PushGateway,
  type PushSendOutcome,
  type PushTarget,
} from '../domain/push-gateway';
import type { StoredPushTarget } from '../domain/push-installation';
import type { PushInstallationRepository } from '../domain/push-installation.repository';
import type { PushIdentifierCipher } from '../infrastructure/push-identifier.cipher';
import { PushDispatcher, type PushJob } from './push-dispatcher';

const SECRET = 'fake-registration-token-never-in-logs';

function stored(n: number, userId = 'user-a'): StoredPushTarget {
  return {
    installationId: `inst-${n}`,
    userId,
    kind: 'REGISTRATION_TOKEN',
    identifierHash: `${n}`.repeat(64).slice(0, 64),
    identifierCiphertext: `cipher-${n}`,
  };
}

const job = (userId = 'user-a', critical = false): PushJob => ({
  userId,
  notification: {
    id: '01890a5d-ac96-774b-bcce-b302099a8057',
    category: 'SAFETY',
    critical,
  },
});

describe('PushDispatcher', () => {
  let targets: StoredPushTarget[];
  let answers: PushSendOutcome[][];
  let sent: PushTarget[][];
  let repo: jest.Mocked<
    Pick<
      PushInstallationRepository,
      'deliverableTargets' | 'markInvalid' | 'markDelivered'
    >
  >;
  let metrics: AppMetrics;
  let enabled: boolean;
  let dispatcher: PushDispatcher;

  const sample = async (name: string, labels: Record<string, string>) => {
    const metric = await metrics.registry.getSingleMetric(name)!.get();
    return (
      metric.values.find((v) =>
        Object.entries(labels).every(([k, value]) => v.labels[k] === value),
      )?.value ?? 0
    );
  };

  beforeEach(() => {
    targets = [stored(1), stored(2)];
    answers = [];
    sent = [];
    enabled = true;
    metrics = new AppMetrics();
    repo = {
      deliverableTargets: jest.fn((_ids: readonly string[], _at: Date) =>
        Promise.resolve(targets),
      ),
      markInvalid: jest.fn((_ids: readonly string[], _at: Date) =>
        Promise.resolve(),
      ),
      markDelivered: jest.fn((_ids: readonly string[], _at: Date) =>
        Promise.resolve(),
      ),
    };
    const gateway = {
      get enabled() {
        return enabled;
      },
      send: jest.fn((batch: PushTarget[]) => {
        sent.push(batch);
        const outcomes =
          answers.shift() ?? batch.map(() => 'accepted' as const);
        return Promise.resolve({
          outcomes,
          errorCodes: outcomes.map((o) =>
            o === 'accepted'
              ? null
              : o === 'transient'
                ? 'messaging/server-unavailable'
                : 'messaging/registration-token-not-registered',
          ),
        });
      }),
    } as unknown as PushGateway;
    const cipher = {
      decrypt: (ciphertext: string) => {
        if (ciphertext === 'tampered') throw new Error('auth tag');
        return `${SECRET}-${ciphertext}`;
      },
    } as unknown as PushIdentifierCipher;
    dispatcher = new PushDispatcher(
      gateway,
      repo as unknown as PushInstallationRepository,
      cipher,
      metrics,
    );
    dispatcher.retryDelaysMs = [0, 0];
  });

  it('sends to every deliverable installation and records acceptance', async () => {
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();

    expect(repo.deliverableTargets).toHaveBeenCalledWith(
      ['user-a'],
      expect.any(Date),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].map((t) => t.installationId)).toEqual(['inst-1', 'inst-2']);
    expect(repo.markDelivered).toHaveBeenCalledWith(
      ['inst-1', 'inst-2'],
      expect.any(Date),
    );
    expect(
      await sample('mediane_push_results_total', { outcome: 'accepted' }),
    ).toBe(2);
  });

  it('marks rejected addresses invalid and never retries them', async () => {
    answers = [['accepted', 'invalid_identifier']];
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();

    expect(sent).toHaveLength(1);
    expect(repo.markInvalid).toHaveBeenCalledWith(['inst-2'], expect.any(Date));
    expect(
      await sample('mediane_push_results_total', {
        outcome: 'invalid_identifier',
      }),
    ).toBe(1);
  });

  it('retries transient failures twice at most, only for the failed targets', async () => {
    answers = [['accepted', 'transient'], ['transient'], ['transient']];
    dispatcher.enqueue([job(undefined, true)]);
    await dispatcher.whenIdle();

    expect(sent.map((batch) => batch.map((t) => t.installationId))).toEqual([
      ['inst-1', 'inst-2'],
      ['inst-2'],
      ['inst-2'],
    ]);
    expect(
      await sample('mediane_push_attempts_total', { priority: 'high' }),
    ).toBe(4);
    expect(
      await sample('mediane_push_results_total', {
        outcome: 'transient',
        priority: 'high',
      }),
    ).toBe(1);
    expect(
      await sample('mediane_push_results_total', {
        outcome: 'accepted',
        priority: 'high',
      }),
    ).toBe(1);
  });

  it('recovers when a retry succeeds', async () => {
    answers = [
      ['transient', 'transient'],
      ['accepted', 'accepted'],
    ];
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();
    expect(repo.markDelivered).toHaveBeenCalledWith(
      ['inst-1', 'inst-2'],
      expect.any(Date),
    );
  });

  it('sends nothing for a user without deliverable installations', async () => {
    targets = [];
    dispatcher.enqueue([job('nobody')]);
    await dispatcher.whenIdle();
    expect(sent).toHaveLength(0);
  });

  it('does nothing at all when push is switched off', async () => {
    enabled = false;
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();
    expect(repo.deliverableTargets).not.toHaveBeenCalled();
  });

  it('withdraws addresses that cannot be decrypted', async () => {
    targets = [stored(1), { ...stored(2), identifierCiphertext: 'tampered' }];
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();
    expect(sent[0].map((t) => t.installationId)).toEqual(['inst-1']);
    expect(repo.markInvalid).toHaveBeenCalledWith(['inst-2'], expect.any(Date));
  });

  it('drops (and counts) work beyond the queue bound instead of growing memory', async () => {
    let release!: () => void;
    const gate = new Promise<StoredPushTarget[]>(
      (resolve) => (release = () => resolve([])),
    );
    repo.deliverableTargets.mockImplementation(() => gate);
    const many = Array.from(
      { length: PushDispatcher.MAX_QUEUED_JOBS + 10 },
      () => job(),
    );
    dispatcher.enqueue(many);
    expect(
      await sample('mediane_push_dispatch_dropped_total', {
        reason: 'queue_full',
      }),
    ).toBe(10);
    release();
    await dispatcher.whenIdle();
  });

  it('survives a database failure without throwing', async () => {
    repo.deliverableTargets.mockRejectedValue(new Error('db down'));
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();
    expect(
      await sample('mediane_push_dispatch_dropped_total', {
        reason: 'lookup_failed',
      }),
    ).toBe(1);
  });

  it('never logs an address', async () => {
    const logged: string[] = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      jest
        .spyOn(Logger.prototype, level)
        .mockImplementation(
          (...args: unknown[]) => void logged.push(JSON.stringify(args)),
        );
    }
    answers = [['invalid_identifier', 'invalid_identifier']];
    dispatcher.enqueue([job()]);
    await dispatcher.whenIdle();
    jest.restoreAllMocks();

    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join('\n')).not.toContain(SECRET);
  });
});
