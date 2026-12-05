import type { UnitOfWork } from '../../../common/application/unit-of-work';
import type { AuditService } from '../../audit/application/audit.service';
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
    pairedAt: null,
    status: null,
    reportedAt: null,
    serialNumber: 'CG-012',
    label: 'Amira car',
    // Set up already: the first-status case has its own test.
    connectedAt: new Date(Date.UTC(2026, 11, 1)),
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
  saveStatus(
    _id: string,
    status: StoredCarStatus,
    at: Date,
    connected = false,
  ) {
    this.car = {
      ...this.car,
      status,
      reportedAt: at,
      connectedAt: connected ? at : this.car.connectedAt,
    };
    return Promise.resolve();
  }
  addEvents(_id: string, events: { state: string; text: string }[], at: Date) {
    this.events.push(...events.map((e) => ({ ...e, occurredAt: at })));
    return Promise.resolve();
  }
  timeline(_id: string, since: Date | null, limit: number) {
    return Promise.resolve(
      [...this.events]
        .filter((e) => !since || e.occurredAt >= since)
        .reverse()
        .slice(0, limit),
    );
  }
  deleteEventsBefore = jest.fn(() => Promise.resolve(0));
  deleteSettledCommandsBefore = jest.fn(() => Promise.resolve(0));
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
  let audit: { record: jest.Mock };
  let service: CarService;

  beforeEach(() => {
    cars = new MemoryCars();
    notify = jest.fn(() => Promise.resolve(1));
    const uow: UnitOfWork = {
      run: <T>(work: () => Promise<T>) => work(),
      afterCommit: (callback) => callback(),
    };
    audit = { record: jest.fn(() => Promise.resolve()) };
    service = new CarService(
      cars,
      uow,
      { notify } as unknown as NotificationsService,
      audit as unknown as AuditService,
    );
  });

  it('hands a queued emergency to the car on its next report, until confirmed', async () => {
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(0));
    const queued = await service.queueCommand(
      'dev-1',
      'EMERGENCY',
      'Cardiac',
      undefined,
      at(1),
    );

    const first = await service.report(
      'dev-1',
      status('IDLE'),
      undefined,
      undefined,
      at(2),
    );
    expect(first.command).toEqual({ id: queued.id, kind: 'EMERGENCY' });

    // The answer may be lost: the command stays until the gateway confirms it.
    const again = await service.report(
      'dev-1',
      status('IDLE'),
      undefined,
      undefined,
      at(3),
    );
    expect(again.command?.id).toBe(queued.id);

    const confirmed = await service.report(
      'dev-1',
      status('WARN'),
      queued.id,
      undefined,
      at(4),
    );
    expect(confirmed.command).toBeNull();
    expect(cars.commands[0].status).toBe('DELIVERED');
  });

  it('never delivers a command the car did not collect within 30 s', async () => {
    await service.queueCommand('dev-1', 'EMERGENCY', null, undefined, at(0));
    const late = await service.report(
      'dev-1',
      status('IDLE'),
      undefined,
      undefined,
      at(31),
    );
    expect(late.command).toBeNull();
    expect(cars.commands[0].status).toBe('EXPIRED');
  });

  it('keeps only the latest command', async () => {
    await service.queueCommand('dev-1', 'EMERGENCY', null, undefined, at(0));
    const reset = await service.queueCommand(
      'dev-1',
      'RESET',
      null,
      undefined,
      at(1),
    );
    const answer = await service.report(
      'dev-1',
      status('PARKED'),
      undefined,
      undefined,
      at(2),
    );
    expect(answer.command).toEqual({ id: reset.id, kind: 'RESET' });
  });

  it('tells the driver and their family when the car starts pulling over', async () => {
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(0));
    await service.report(
      'dev-1',
      status('WARN', { speed: 20 }),
      undefined,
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
    await service.report('dev-1', status('MOVE'), undefined, undefined, at(2));
    await service.report(
      'dev-1',
      status('STOP_IN_LANE'),
      undefined,
      undefined,
      at(3),
    );
    await service.report(
      'dev-1',
      status('PARKED'),
      undefined,
      undefined,
      at(4),
    );
    expect(notify.mock.calls).toEqual([
      ['driver-1', { type: 'CAR_PARKED_SAFELY' }],
    ]);
  });

  it('does not raise a new emergency when a car comes back online mid pull-over', async () => {
    await service.report(
      'dev-1',
      status('NORMAL'),
      undefined,
      undefined,
      at(0),
    );
    await service.report('dev-1', status('WARN'), undefined, undefined, at(30));
    expect(notify).not.toHaveBeenCalled();
  });

  it('still accepts the report when notifying fails', async () => {
    notify.mockRejectedValue(new Error('push down'));
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(0));
    await expect(
      service.report('dev-1', status('WARN'), undefined, undefined, at(1)),
    ).resolves.toEqual({ command: null });
  });

  it("shows the driver their car's live state and timeline", async () => {
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(0));
    await service.queueCommand(
      'dev-1',
      'EMERGENCY',
      'Stroke',
      undefined,
      at(1),
    );
    await service.report('dev-1', status('WARN'), undefined, undefined, at(2));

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

  it('completes the setup on the first status since the assignment', async () => {
    cars.car = { ...cars.car, pairedAt: at(0), connectedAt: null };
    expect(await service.driverView('driver-1', at(0))).toMatchObject({
      setup: 'NETWORK_PENDING',
      unit: { serialNumber: 'CG-012', label: 'Amira car' },
      connectedAt: null,
    });

    await service.report('dev-1', status('IDLE'), undefined, undefined, at(1));
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(2));

    expect(await service.driverView('driver-1', at(3))).toMatchObject({
      setup: 'CONNECTED',
      connectedAt: at(1),
    });
    // Once: later reports are not a new setup.
    expect(notify.mock.calls).toEqual([
      ['driver-1', { type: 'CAR_CONNECTED' }],
    ]);
    expect(
      audit.record.mock.calls.filter(
        ([entry]: [{ action: string }]) => entry.action === 'DEVICE_CONNECTED',
      ),
    ).toEqual([
      [
        expect.objectContaining({
          target: { type: 'DEVICE', id: 'dev-1' },
          metadata: { userId: 'driver-1' },
        }),
      ],
    ]);
  });

  it('does not count the status of a unit nobody is assigned', async () => {
    cars.car = { ...cars.car, pairedUserId: null, connectedAt: null };
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(1));
    expect(cars.car.connectedAt).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it('answers a driver without a car', async () => {
    expect(await service.driverView('someone-else', at(0))).toMatchObject({
      setup: 'UNASSIGNED',
      unit: null,
      paired: false,
      online: false,
      status: null,
      timeline: [],
    });
  });

  it("never shows a driver the previous driver's timeline", async () => {
    await service.report('dev-1', status('WARN'), undefined, undefined, at(0));
    cars.car = { ...cars.car, pairedAt: at(5) };
    await service.report('dev-1', status('IDLE'), undefined, undefined, at(6));

    const view = await service.driverView('driver-1', at(7));
    expect(view.timeline.map((e) => e.text)).toEqual(['Stopped, ready']);
  });

  it('audits every command queued for the car and its delivery', async () => {
    const client = {
      requestId: 'req-1',
      ipAddress: '10.0.0.2',
      userAgent: null,
    };
    const queued = await service.queueCommand(
      'dev-1',
      'EMERGENCY',
      'Cardiac',
      client,
      at(0),
    );
    expect(audit.record).toHaveBeenCalledWith({
      action: 'CAR_COMMAND_QUEUED',
      actor: { type: 'DEVICE', userId: null },
      target: { type: 'DEVICE', id: 'dev-1' },
      client,
      metadata: { commandId: queued.id, kind: 'EMERGENCY', cause: 'Cardiac' },
    });

    audit.record.mockClear();
    await service.report('dev-1', status('IDLE'), queued.id, undefined, at(1));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CAR_COMMAND_DELIVERED',
        metadata: { commandId: queued.id },
      }),
    );

    // A stale or forged acknowledgement is not audited as a delivery.
    audit.record.mockClear();
    await service.report('dev-1', status('IDLE'), queued.id, undefined, at(2));
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('audits the start of a pull-over', async () => {
    await service.report(
      'dev-1',
      status('NORMAL'),
      undefined,
      undefined,
      at(0),
    );
    await service.report('dev-1', status('WARN'), undefined, undefined, at(1));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CAR_PULL_OVER_REPORTED',
        metadata: { state: 'WARN' },
      }),
    );
  });
});
