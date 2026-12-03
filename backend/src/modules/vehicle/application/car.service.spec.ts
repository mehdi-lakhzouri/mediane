import type { UnitOfWork } from '../../../common/application/unit-of-work';
import type { NotificationsService } from '../../notifications/application/notifications.service';
import type {
  CarCommandKind,
  CarCommandRecord,
  CarEventRecord,
  CarStatusReport,
  StoredCarStatus,
} from '../domain/car';
import {
  CarRepository,
  type CarSnapshot,
  type FamilyAudience,
} from '../domain/car.repository';
import { CarService } from './car.service';

type StoredCommand = CarCommandRecord & {
  status: 'PENDING' | 'DELIVERED' | 'EXPIRED';
};

class MemoryCars extends CarRepository {
  car: CarSnapshot = {
    deviceId: 'dev-1',
    pairedUserId: 'driver-1',
    status: null,
    reportedAt: null,
  };
  events: CarEventRecord[] = [];
  commands: StoredCommand[] = [];
  private nextId = 1;

  lock = jest.fn(() => Promise.resolve());
  snapshot(deviceId: string) {
    return Promise.resolve(
      deviceId === this.car.deviceId ? { ...this.car } : null,
    );
  }
  snapshotForDriver(userId: string) {
    return Promise.resolve(
      userId === this.car.pairedUserId ? { ...this.car } : null,
    );
  }
  saveStatus(_id: string, status: StoredCarStatus, at: Date) {
    this.car = { ...this.car, status, reportedAt: at };
    return Promise.resolve();
  }
  addEvents(_id: string, events: { state: string; text: string }[], at: Date) {
    this.events.push(...events.map((e) => ({ ...e, occurredAt: at })));
    return Promise.resolve();
  }
  timeline(_id: string, limit: number) {
    return Promise.resolve([...this.events].reverse().slice(0, limit));
  }
  createCommand(
    _id: string,
    kind: CarCommandKind,
    cause: string | null,
    expiresAt: Date,
  ) {
    const command: StoredCommand = {
      id: `cmd-${this.nextId++}`,
      kind,
      cause,
      createdAt: new Date(expiresAt.getTime() - 30_000),
      expiresAt,
      status: 'PENDING',
    };
    this.commands.push(command);
    return Promise.resolve(command);
  }
  expireCommands(_id: string, now: Date) {
    for (const c of this.commands)
      if (c.status === 'PENDING' && c.expiresAt <= now) c.status = 'EXPIRED';
    return Promise.resolve();
  }
  cancelPending() {
    for (const c of this.commands)
      if (c.status === 'PENDING') c.status = 'EXPIRED';
    return Promise.resolve();
  }
  nextCommand(_id: string, now: Date) {
    return Promise.resolve(
      this.commands.find((c) => c.status === 'PENDING' && c.expiresAt > now) ??
        null,
    );
  }
  markDelivered(_id: string, commandId: string) {
    const c = this.commands.find(
      (x) => x.id === commandId && x.status === 'PENDING',
    );
    if (c) c.status = 'DELIVERED';
    return Promise.resolve(Boolean(c));
  }
  familyAudience(): Promise<FamilyAudience> {
    return Promise.resolve({
      driverFirstName: 'Sami',
      memberIds: ['mother-1'],
    });
  }
}

const status = (
  state: CarStatusReport['state'],
  extra: Partial<CarStatusReport> = {},
): CarStatusReport => ({
  state,
  speed: 0,
  steer: 90,
  front: 2000,
  right: 400,
  rear: 2000,
  link: true,
  faults: 0,
  ...extra,
});

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 2, 10, 0, seconds));

describe('CarService', () => {
  let cars: MemoryCars;
  let notify: jest.Mock;
  let service: CarService;

  beforeEach(() => {
    cars = new MemoryCars();
    notify = jest.fn(() => Promise.resolve(1));
    const uow: UnitOfWork = { run: <T>(work: () => Promise<T>) => work() };
    service = new CarService(cars, uow, {
      notify,
    } as unknown as NotificationsService);
  });

  it('hands a queued emergency to the car on its next report, until confirmed', async () => {
    await service.report('dev-1', status('IDLE'), undefined, at(0));
    const queued = await service.queueCommand(
      'dev-1',
      'EMERGENCY',
      'Cardiac',
      at(1),
    );

    const first = await service.report(
      'dev-1',
      status('IDLE'),
      undefined,
      at(2),
    );
    expect(first.command).toEqual({ id: queued.id, kind: 'EMERGENCY' });

    // The answer may be lost: the command stays until the gateway confirms it.
    const again = await service.report(
      'dev-1',
      status('IDLE'),
      undefined,
      at(3),
    );
    expect(again.command?.id).toBe(queued.id);

    const confirmed = await service.report(
      'dev-1',
      status('WARN'),
      queued.id,
      at(4),
    );
    expect(confirmed.command).toBeNull();
    expect(cars.commands[0].status).toBe('DELIVERED');
  });

  it('never delivers a command the car did not collect within 30 s', async () => {
    await service.queueCommand('dev-1', 'EMERGENCY', null, at(0));
    const late = await service.report(
      'dev-1',
      status('IDLE'),
      undefined,
      at(31),
    );
    expect(late.command).toBeNull();
    expect(cars.commands[0].status).toBe('EXPIRED');
  });

  it('keeps only the latest command', async () => {
    await service.queueCommand('dev-1', 'EMERGENCY', null, at(0));
    const reset = await service.queueCommand('dev-1', 'RESET', null, at(1));
    const answer = await service.report(
      'dev-1',
      status('PARKED'),
      undefined,
      at(2),
    );
    expect(answer.command).toEqual({ id: reset.id, kind: 'RESET' });
  });

  it('tells the driver and their family when the car starts pulling over', async () => {
    await service.report('dev-1', status('IDLE'), undefined, at(0));
    await service.report(
      'dev-1',
      status('WARN', { speed: 20 }),
      undefined,
      at(1),
    );

    expect(notify).toHaveBeenCalledWith('driver-1', {
      type: 'CAR_PULLING_OVER',
    });
    expect(notify).toHaveBeenCalledWith(['mother-1'], {
      type: 'FAMILY_CAR_PULLING_OVER',
      memberName: 'Sami',
    });

    notify.mockClear();
    await service.report('dev-1', status('MOVE'), undefined, at(2));
    await service.report('dev-1', status('STOP_IN_LANE'), undefined, at(3));
    await service.report('dev-1', status('PARKED'), undefined, at(4));
    expect(notify.mock.calls).toEqual([
      ['driver-1', { type: 'CAR_PARKED_SAFELY' }],
    ]);
  });

  it('does not raise a new emergency when a car comes back online mid pull-over', async () => {
    await service.report('dev-1', status('NORMAL'), undefined, at(0));
    await service.report('dev-1', status('WARN'), undefined, at(30));
    expect(notify).not.toHaveBeenCalled();
  });

  it('still accepts the report when notifying fails', async () => {
    notify.mockRejectedValue(new Error('push down'));
    await service.report('dev-1', status('IDLE'), undefined, at(0));
    await expect(
      service.report('dev-1', status('WARN'), undefined, at(1)),
    ).resolves.toEqual({ command: null });
  });

  it("shows the driver their car's live state and timeline", async () => {
    await service.report('dev-1', status('IDLE'), undefined, at(0));
    await service.queueCommand('dev-1', 'EMERGENCY', 'Stroke', at(1));
    await service.report('dev-1', status('WARN'), undefined, at(2));

    const view = await service.driverView('driver-1', at(3));
    expect(view).toMatchObject({
      paired: true,
      online: true,
      status: { state: 'WARN' },
      pendingCommand: { kind: 'EMERGENCY', cause: 'Stroke' },
    });
    expect(view.timeline.map((e) => e.text)).toEqual([
      'Emergency: hazards on, slowing down',
      'Emergency command sent to the car (Stroke)',
      'Stopped, ready',
    ]);
    expect((await service.driverView('driver-1', at(20))).online).toBe(false);
  });

  it('answers a driver without a car', async () => {
    expect(await service.driverView('someone-else', at(0))).toMatchObject({
      paired: false,
      online: false,
      status: null,
      timeline: [],
    });
  });
});
