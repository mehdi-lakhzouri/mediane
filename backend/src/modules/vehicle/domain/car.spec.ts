import {
  type CarStatusReport,
  interpretReport,
  isOnline,
  type ReportedState,
} from './car';

const report = (
  state: ReportedState,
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

describe('interpretReport', () => {
  it('records nothing while the state stays the same', () => {
    expect(interpretReport('IDLE', report('IDLE'))).toEqual({
      events: [],
      alert: null,
    });
  });

  it('alerts once when a pull-over starts, from a stopped or driving car', () => {
    for (const from of ['IDLE', 'NORMAL'] as const) {
      const outcome = interpretReport(from, report('WARN'));
      expect(outcome.alert).toBe('PULLING_OVER');
      expect(outcome.events).toEqual([
        { state: 'WARN', text: 'Emergency: hazards on, slowing down' },
      ]);
    }
    expect(interpretReport('WARN', report('CHECK')).alert).toBeNull();
  });

  it('alerts when the car parks after a pull-over, not after a plain stop', () => {
    expect(interpretReport('STOP_IN_LANE', report('PARKED')).alert).toBe(
      'PARKED_AFTER_EMERGENCY',
    );
    expect(interpretReport('IDLE', report('PARKED')).alert).toBeNull();
  });

  it('adds the drive ECU notice before the state change it caused', () => {
    const outcome = interpretReport('NORMAL', report('WARN', { notice: 3 }));
    expect(outcome.events.map((e) => e.text)).toEqual([
      'Keep-alive lost, pulling over',
      'Emergency: hazards on, slowing down',
    ]);
  });

  it('ignores unknown notice codes', () => {
    expect(
      interpretReport('IDLE', report('IDLE', { notice: 42 })).events,
    ).toEqual([]);
  });

  it('treats the first report as a state change without inventing an emergency', () => {
    expect(interpretReport(null, report('IDLE'))).toEqual({
      events: [{ state: 'IDLE', text: 'Stopped, ready' }],
      alert: null,
    });
  });

  it('records a drive ECU that stops answering', () => {
    expect(interpretReport('IDLE', report('OFFLINE')).events).toEqual([
      { state: 'OFFLINE', text: 'Drive unit not answering' },
    ]);
  });
});

describe('isOnline', () => {
  const now = new Date('2026-12-02T10:00:10Z');

  it('is online within 5 s of the last report', () => {
    expect(isOnline(new Date('2026-12-02T10:00:05Z'), now)).toBe(true);
    expect(isOnline(new Date('2026-12-02T10:00:04Z'), now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
  });
});
