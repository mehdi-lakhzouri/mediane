import type { UnitOfWork } from '../../../common/application/unit-of-work';
import type { AuditService } from '../../audit/application/audit.service';
import {
  type ComposedNotification,
  DEFAULT_PREFERENCES,
  type NotificationPreferences,
} from '../domain/notification';
import type { NotificationRepository } from '../domain/notification.repository';
import { NotificationsService } from './notifications.service';
import type { PushDispatcher, PushJob } from './push-dispatcher';

describe('NotificationsService.notify', () => {
  let stored: (ComposedNotification & { userId: string; id: string })[];
  let preferences: Map<string, NotificationPreferences>;
  let push: { enabled: boolean; enqueue: jest.Mock };
  let afterCommit: Array<() => void>;
  let service: NotificationsService;

  beforeEach(() => {
    stored = [];
    preferences = new Map();
    afterCommit = [];
    push = { enabled: true, enqueue: jest.fn() };
    const repository = {
      preferencesOf: (ids: string[]) =>
        Promise.resolve(
          new Map(
            ids.map((id) => [
              id,
              preferences.get(id) ?? { ...DEFAULT_PREFERENCES },
            ]),
          ),
        ),
      createMany: (entries: (ComposedNotification & { userId: string })[]) => {
        const rows = entries.map((entry, i) => ({
          ...entry,
          id: `00000000-0000-7000-8000-00000000000${i}`,
        }));
        stored.push(...rows);
        return Promise.resolve(
          rows.map(({ id, userId, category, critical }) => ({
            id,
            userId,
            category,
            critical,
          })),
        );
      },
    } as unknown as NotificationRepository;
    // Collects after-commit callbacks: the test decides whether it commits.
    const unitOfWork = {
      afterCommit: (callback: () => void) => afterCommit.push(callback),
    } as unknown as UnitOfWork;
    service = new NotificationsService(
      repository,
      push as unknown as PushDispatcher,
      {} as AuditService,
      unitOfWork,
    );
  });

  const commit = () => afterCommit.forEach((callback) => callback());

  it('skips muted recipients and de-duplicates the list', async () => {
    preferences.set('muted', { ...DEFAULT_PREFERENCES, family: false });

    const delivered = await service.notify(['a', 'muted', 'a', 'b'], {
      type: 'FAMILY_MEMBER_JOINED',
      memberName: 'Nour',
      familyName: 'Ben Salah',
    });

    expect(delivered).toBe(2);
    expect(stored.map((n) => n.userId)).toEqual(['a', 'b']);
    expect(stored[0]).toMatchObject({
      category: 'FAMILY',
      type: 'FAMILY_MEMBER_JOINED',
      body: 'Nour joined Ben Salah.',
      critical: false,
    });
  });

  it('queues push with opaque ids only once the change has committed', async () => {
    await service.notify(['a', 'b'], {
      type: 'FAMILY_MEMBER_NEEDS_HELP',
      memberName: 'Karim',
    });

    expect(push.enqueue).not.toHaveBeenCalled();
    commit();
    const [[jobs]] = push.enqueue.mock.calls as [[PushJob[]]];
    expect(jobs).toEqual([
      {
        userId: 'a',
        notification: {
          id: stored[0].id,
          userId: 'a',
          category: 'SAFETY',
          critical: true,
        },
      },
      {
        userId: 'b',
        notification: {
          id: stored[1].id,
          userId: 'b',
          category: 'SAFETY',
          critical: true,
        },
      },
    ]);
    // The job carries no wording at all: no name can reach Firebase.
    expect(JSON.stringify(jobs)).not.toContain('Karim');
  });

  it('sends no push for a change that rolled back', async () => {
    await service.notify('a', { type: 'PASSWORD_CHANGED' });
    // No commit(): the transaction failed, callbacks are dropped.
    expect(push.enqueue).not.toHaveBeenCalled();
  });

  it('does not touch push when the feature is off', async () => {
    push.enabled = false;
    await service.notify('a', { type: 'PASSWORD_CHANGED' });
    expect(afterCommit).toHaveLength(0);
    expect(stored).toHaveLength(1);
  });

  it('does nothing for nobody', async () => {
    expect(await service.notify([], { type: 'PASSWORD_CHANGED' })).toBe(0);
    expect(stored).toEqual([]);
    expect(afterCommit).toHaveLength(0);
  });
});
