/**
 * The robot car behind a cabin unit. Its gateway ECU reports the drive ECU's
 * state about once a second over the network; the cabin unit's dashboard can
 * queue a command (emergency pull-over, reset) that the gateway collects on
 * its next report.
 *
 * The state names match the drive ECU firmware (drive_ecu.ino).
 */
export const CAR_STATES = [
  'IDLE',
  'NORMAL',
  'WARN',
  'CHECK',
  'MOVE',
  'STRAIGHTEN',
  'STOP_IN_LANE',
  'PARKED',
] as const;
export type CarState = (typeof CAR_STATES)[number];

/** Gateway online but the drive ECU is not answering. */
export const DRIVE_OFFLINE = 'OFFLINE';
export type ReportedState = CarState | typeof DRIVE_OFFLINE;

export const PULL_OVER_STATES: readonly CarState[] = [
  'WARN',
  'CHECK',
  'MOVE',
  'STRAIGHTEN',
  'STOP_IN_LANE',
];

/** Notices raised by the drive ECU, by the code it sends (EVENT_TEXT in the firmware). */
export const CAR_NOTICES: Readonly<Record<number, string>> = {
  1: 'Obstacle ahead, stopping in lane',
  2: 'Sensor fault or link lost, stopping in lane',
  3: 'Keep-alive lost, pulling over',
  4: 'Roadside blocked for 10 s, stopping in lane',
  5: 'Reset refused: car not parked',
  6: 'Start refused: sensors not ready',
};

const STATE_TEXT: Readonly<Record<ReportedState, string>> = {
  IDLE: 'Stopped, ready',
  NORMAL: 'Driving',
  WARN: 'Emergency: hazards on, slowing down',
  CHECK: 'Checking the roadside',
  MOVE: 'Moving to the roadside',
  STRAIGHTEN: 'Straightening',
  STOP_IN_LANE: 'Stopping in lane',
  PARKED: 'Parked, braked',
  OFFLINE: 'Drive unit not answering',
};

export function describeState(state: ReportedState): string {
  return STATE_TEXT[state];
}

/** What the gateway reports, already validated. Distances in mm. */
export interface CarStatusReport {
  state: ReportedState;
  speed: number;
  steer: number;
  front: number;
  right: number;
  rear: number;
  /** The drive ECU receives the gateway's sensor frames. */
  link: boolean;
  /** Bit i set: ultrasonic sensor i (front, right, rear) is faulty. */
  faults: number;
  /** Drive ECU notice code (CAR_NOTICES), sent once per new notice. */
  notice?: number;
  firmware?: string;
}

export type StoredCarStatus = Omit<CarStatusReport, 'notice'>;

export const CarCommandKind = {
  EMERGENCY: 'EMERGENCY',
  RESET: 'RESET',
} as const;
export type CarCommandKind =
  (typeof CarCommandKind)[keyof typeof CarCommandKind];

export interface CarCommandRecord {
  id: string;
  kind: CarCommandKind;
  cause: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface CarEventRecord {
  state: string;
  text: string;
  occurredAt: Date;
}

export const CarPolicy = {
  /** A command the car did not collect in this time is dropped, never sent later. */
  COMMAND_TTL_SECONDS: 30,
  /** No report for this long: the car is shown offline. */
  ONLINE_WINDOW_SECONDS: 5,
  TIMELINE_LENGTH: 20,
} as const;

export function isOnline(reportedAt: Date | null, now: Date): boolean {
  return (
    reportedAt !== null &&
    now.getTime() - reportedAt.getTime() <=
      CarPolicy.ONLINE_WINDOW_SECONDS * 1000
  );
}

/** Who should be told, when a report moves the car between two states. */
export type CarAlert = 'PULLING_OVER' | 'PARKED_AFTER_EMERGENCY';

export interface ReportOutcome {
  /** Timeline entries to add, oldest first. */
  events: { state: ReportedState; text: string }[];
  alert: CarAlert | null;
}

/**
 * Compares a new report with the previous state: a state change and a new
 * drive ECU notice each become a timeline entry; entering a pull-over or
 * finishing one raises an alert.
 */
export function interpretReport(
  previous: ReportedState | null,
  report: CarStatusReport,
): ReportOutcome {
  const events: ReportOutcome['events'] = [];
  const notice =
    report.notice !== undefined ? CAR_NOTICES[report.notice] : undefined;
  if (notice) events.push({ state: report.state, text: notice });

  let alert: CarAlert | null = null;
  if (previous !== report.state) {
    events.push({ state: report.state, text: describeState(report.state) });
    const wasPullingOver = isPullOver(previous);
    if (isPullOver(report.state) && !wasPullingOver) alert = 'PULLING_OVER';
    else if (report.state === 'PARKED' && wasPullingOver)
      alert = 'PARKED_AFTER_EMERGENCY';
  }
  return { events, alert };
}

function isPullOver(state: ReportedState | null): boolean {
  return (
    state !== null &&
    state !== DRIVE_OFFLINE &&
    PULL_OVER_STATES.includes(state)
  );
}

export function commandText(kind: CarCommandKind, cause: string | null) {
  return kind === CarCommandKind.EMERGENCY
    ? `Emergency command sent to the car${cause ? ` (${cause})` : ''}`
    : 'Reset command sent to the car';
}
