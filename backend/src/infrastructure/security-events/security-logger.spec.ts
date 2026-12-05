import { AppMetrics } from '../observability/app-metrics';
import type { SecurityEventInput } from './security-event';
import { SecurityLogger } from './security-logger';
import { MemorySecurityEventSink } from './testing';

const EVENT: SecurityEventInput = {
  action: 'http.access_denied',
  category: 'access',
  severity: 'low',
  outcome: 'failure',
  reason: 'FORBIDDEN',
};

/** Series that moved; the dropped counter also exports its reasons at 0. */
async function counter(metric: {
  get(): Promise<{ values: { value: number; labels: object }[] }>;
}) {
  return (await metric.get()).values.filter((v) => v.value !== 0);
}

describe('SecurityLogger', () => {
  let metrics: AppMetrics;
  let sink: MemorySecurityEventSink;
  let logger: SecurityLogger;

  beforeEach(() => {
    metrics = new AppMetrics();
    sink = new MemorySecurityEventSink();
    logger = new SecurityLogger(sink, metrics);
  });

  it('writes one JSON line per event and counts it', async () => {
    logger.emit(EVENT);
    expect(sink.lines).toHaveLength(1);
    expect(sink.lines[0].endsWith('\n')).toBe(true);
    expect(sink.lines[0].indexOf('\n')).toBe(sink.lines[0].length - 1);
    expect(await counter(metrics.securityEventsWritten)).toEqual([
      { value: 1, labels: { category: 'access', outcome: 'failure' } },
    ]);
  });

  it('exports both drop reasons at 0, so the first drop raises the alert', async () => {
    expect((await metrics.securityEventsDropped.get()).values).toEqual([
      { value: 0, labels: { reason: 'write_failed' } },
      { value: 0, labels: { reason: 'invalid_event' } },
    ]);
  });

  it('exposes whether it is enabled', async () => {
    expect((await metrics.securityLogEnabled.get()).values[0].value).toBe(1);
    new SecurityLogger(null, metrics);
    expect((await metrics.securityLogEnabled.get()).values[0].value).toBe(0);
  });

  it('is a no-op while SECURITY_LOG_FILE is unset', async () => {
    const disabled = new SecurityLogger(null, metrics);
    expect(disabled.enabled).toBe(false);
    expect(() => disabled.emit(EVENT)).not.toThrow();
    expect(await counter(metrics.securityEventsWritten)).toEqual([]);
    expect(await counter(metrics.securityEventsDropped)).toEqual([]);
  });

  it('retries once on a reopened file after a write error', async () => {
    sink.failWrites = 1;
    logger.emit(EVENT);
    expect(sink.reopened).toBe(1);
    expect(sink.lines).toHaveLength(1);
    expect(await counter(metrics.securityEventsDropped)).toEqual([]);
  });

  it('drops and counts, without throwing, when the disk keeps failing', async () => {
    sink.failWrites = 10;
    expect(() => logger.emit(EVENT)).not.toThrow();
    expect(() => logger.emit(EVENT)).not.toThrow();
    expect(sink.lines).toHaveLength(0);
    expect(await counter(metrics.securityEventsDropped)).toEqual([
      { value: 2, labels: { reason: 'write_failed' } },
    ]);
  });

  it('drops an event that cannot be serialized', async () => {
    const broken = {
      ...EVENT,
      get occurredAt(): Date {
        throw new Error('boom');
      },
    };
    expect(() => logger.emit(broken)).not.toThrow();
    expect(await counter(metrics.securityEventsDropped)).toEqual([
      { value: 1, labels: { reason: 'invalid_event' } },
    ]);
  });

  it('reopens on SIGHUP while enabled, and stops listening on shutdown', () => {
    const before = process.listenerCount('SIGHUP');
    logger.onModuleInit();
    expect(process.listenerCount('SIGHUP')).toBe(before + 1);
    process.emit('SIGHUP', 'SIGHUP');
    expect(sink.reopened).toBe(1);
    logger.onApplicationShutdown();
    expect(process.listenerCount('SIGHUP')).toBe(before);
  });

  it('does not take over SIGHUP while disabled', () => {
    const before = process.listenerCount('SIGHUP');
    new SecurityLogger(null, metrics).onModuleInit();
    expect(process.listenerCount('SIGHUP')).toBe(before);
  });
});
