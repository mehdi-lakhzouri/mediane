import { Injectable, Logger } from '@nestjs/common';
import type { ClientContext } from '../../../common/application/client-context';
import { UnitOfWork } from '../../../common/application/unit-of-work';
import { AuditService } from '../../audit/application/audit.service';
import { DeviceSetup, setupStage } from '../../devices/domain/device';
import { NotificationsService } from '../../notifications/application/notifications.service';
import {
  type CarAlert,
  type CarCommandKind,
  type CarCommandRecord,
  type CarEventRecord,
  CarPolicy,
  type CarStatusReport,
  commandText,
  interpretReport,
  isOnline,
  type StoredCarStatus,
} from '../domain/car';
import { CarRepository, type CarSnapshot } from '../domain/car.repository';

export interface PendingCommand {
  id: string;
  kind: CarCommandKind;
}

export interface CarView {
  online: boolean;
  status: StoredCarStatus | null;
  reportedAt: Date | null;
  /** Command queued for the car and not collected yet. */
  pendingCommand: (PendingCommand & { cause: string | null }) | null;
}

export interface DriverCarView extends CarView {
  /** A unit is assigned to the driver. */
  paired: boolean;
  setup: DeviceSetup;
  /** What the app checks against the serial the car gives over Bluetooth. */
  unit: { serialNumber: string; label: string } | null;
  connectedAt: Date | null;
  timeline: CarEventRecord[];
}

@Injectable()
export class CarService {
  private readonly logger = new Logger(CarService.name);

  constructor(
    private readonly cars: CarRepository,
    private readonly uow: UnitOfWork,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * A status report from the car's gateway. Confirms the command it
   * forwarded (if any) and answers with the next one to forward. A delivered
   * command and the start of a pull-over are audited with the report.
   */
  async report(
    deviceId: string,
    report: CarStatusReport,
    ackCommandId: string | undefined,
    client?: ClientContext,
    now = new Date(),
  ): Promise<{ command: PendingCommand | null }> {
    const { alert, pairedUserId, command, connected } = await this.uow.run(
      async () => {
        await this.cars.lock(deviceId);
        const previous = await this.cars.snapshot(deviceId);
        const stale = !isOnline(previous?.reportedAt ?? null, now);
        const outcome = interpretReport(
          stale ? null : (previous?.status?.state ?? null),
          report,
        );
        const { notice: _notice, ...status } = report;
        // The first status since the assignment completes the driver's setup.
        const connected =
          previous?.pairedUserId != null && previous.connectedAt === null;
        await this.cars.saveStatus(deviceId, status, now, connected);
        if (connected) {
          await this.audit.record({
            action: 'DEVICE_CONNECTED',
            ...deviceActor(deviceId),
            client,
            metadata: { userId: previous.pairedUserId },
          });
        }
        await this.cars.addEvents(deviceId, outcome.events, now);

        if (
          ackCommandId &&
          (await this.cars.markDelivered(deviceId, ackCommandId, now))
        ) {
          await this.audit.record({
            action: 'CAR_COMMAND_DELIVERED',
            ...deviceActor(deviceId),
            client,
            metadata: { commandId: ackCommandId },
          });
        }
        await this.cars.expireCommands(deviceId, now);
        const next = await this.cars.nextCommand(deviceId, now);
        // A car coming back online in a pull-over state is not a new emergency.
        const alert = stale ? null : outcome.alert;
        if (alert === 'PULLING_OVER') {
          await this.audit.record({
            action: 'CAR_PULL_OVER_REPORTED',
            ...deviceActor(deviceId),
            client,
            metadata: { state: report.state },
          });
        }
        return {
          alert,
          pairedUserId: previous?.pairedUserId ?? null,
          command: next ? { id: next.id, kind: next.kind } : null,
          connected,
        };
      },
    );

    if (connected && pairedUserId) await this.announceConnected(pairedUserId);
    if (alert && pairedUserId) await this.alert(pairedUserId, alert);
    return { command };
  }

  /**
   * Queued by the cabin unit's dashboard; replaces any command not yet
   * collected. Audited: a command can stop the car.
   */
  async queueCommand(
    deviceId: string,
    kind: CarCommandKind,
    cause: string | null,
    client?: ClientContext,
    now = new Date(),
  ): Promise<CarCommandRecord> {
    return this.uow.run(async () => {
      await this.cars.lock(deviceId);
      await this.cars.cancelPending(deviceId);
      const command = await this.cars.createCommand(
        deviceId,
        kind,
        cause,
        new Date(now.getTime() + CarPolicy.COMMAND_TTL_SECONDS * 1000),
      );
      const state = (await this.cars.snapshot(deviceId))?.status?.state;
      await this.cars.addEvents(
        deviceId,
        [{ state: state ?? 'IDLE', text: commandText(kind, cause) }],
        now,
      );
      await this.audit.record({
        action: 'CAR_COMMAND_QUEUED',
        ...deviceActor(deviceId),
        client,
        metadata: { commandId: command.id, kind, cause },
      });
      return command;
    });
  }

  /** For the cabin unit's dashboard. */
  async deviceView(deviceId: string, now = new Date()): Promise<CarView> {
    const snapshot = await this.cars.snapshot(deviceId);
    return this.view(snapshot, now);
  }

  /** For the signed-in driver's app. */
  async driverView(userId: string, now = new Date()): Promise<DriverCarView> {
    const snapshot = await this.cars.snapshotForDriver(userId);
    if (!snapshot) {
      return {
        paired: false,
        setup: DeviceSetup.UNASSIGNED,
        unit: null,
        connectedAt: null,
        online: false,
        status: null,
        reportedAt: null,
        pendingCommand: null,
        timeline: [],
      };
    }
    const [view, timeline] = await Promise.all([
      this.view(snapshot, now),
      this.cars.timeline(
        snapshot.deviceId,
        snapshot.pairedAt,
        CarPolicy.TIMELINE_LENGTH,
      ),
    ]);
    return {
      paired: true,
      setup: setupStage(snapshot),
      unit: { serialNumber: snapshot.serialNumber, label: snapshot.label },
      connectedAt: snapshot.connectedAt,
      ...view,
      timeline,
    };
  }

  private async view(
    snapshot: CarSnapshot | null,
    now: Date,
  ): Promise<CarView> {
    if (!snapshot) {
      return {
        online: false,
        status: null,
        reportedAt: null,
        pendingCommand: null,
      };
    }
    const next = await this.cars.nextCommand(snapshot.deviceId, now);
    return {
      online: isOnline(snapshot.reportedAt, now),
      status: snapshot.status,
      reportedAt: snapshot.reportedAt,
      pendingCommand: next
        ? { id: next.id, kind: next.kind, cause: next.cause }
        : null,
    };
  }

  /** Best effort, like `alert`. */
  private async announceConnected(userId: string): Promise<void> {
    try {
      await this.notifications.notify(userId, { type: 'CAR_CONNECTED' });
    } catch (error) {
      this.logger.error(`Car connected notice failed: ${String(error)}`);
    }
  }

  /** Best effort: a failed notification never fails the car's report. */
  private async alert(userId: string, alert: CarAlert): Promise<void> {
    try {
      if (alert === 'PULLING_OVER') {
        await this.notifications.notify(userId, { type: 'CAR_PULLING_OVER' });
        const family = await this.cars.familyAudience(userId);
        await this.notifications.notify(family.memberIds, {
          type: 'FAMILY_CAR_PULLING_OVER',
          memberName: family.driverFirstName,
        });
      } else {
        await this.notifications.notify(userId, { type: 'CAR_PARKED_SAFELY' });
      }
    } catch (error) {
      this.logger.error(`Car alert ${alert} failed: ${String(error)}`);
    }
  }
}

function deviceActor(deviceId: string) {
  return {
    actor: { type: 'DEVICE', userId: null },
    target: { type: 'DEVICE', id: deviceId },
  } as const;
}
