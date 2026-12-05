import {
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import type { AppMetrics } from '../observability/app-metrics';
import {
  type SecurityEventInput,
  toSecurityEventRecord,
} from './security-event';
import type { SecurityEventSink } from './security-log-file';

/** At most one warning per minute about dropped events, whatever the rate. */
const DROP_WARNING_INTERVAL_MS = 60_000;

/**
 * Writes security events (schema mediane.security/1) for the SIEM, next to
 * and independent of the Pino stdout logs.
 *
 * Disabled (every call a no-op) until SECURITY_LOG_FILE is set. It never
 * throws: a full disk or a bad event must not fail a sign-in, an SOS or a
 * device request. A line that cannot be written is retried once on a
 * reopened file, then dropped and counted in
 * `mediane_security_events_dropped_total`.
 */
export class SecurityLogger implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SecurityLogger.name);
  private lastDropWarning = 0;
  private readonly onHangup = (): void => this.reopen();

  constructor(
    private readonly sink: SecurityEventSink | null,
    private readonly metrics: AppMetrics,
  ) {
    metrics.securityLogEnabled.set(sink ? 1 : 0);
  }

  get enabled(): boolean {
    return this.sink !== null;
  }

  emit(input: SecurityEventInput): void {
    if (!this.sink) return;
    let line: string;
    let category: string;
    let outcome: string;
    try {
      const record = toSecurityEventRecord(input);
      category = record.event.category;
      outcome = record.event.outcome;
      line = `${JSON.stringify(record)}\n`;
    } catch (error) {
      this.dropped('invalid_event', error);
      return;
    }
    if (!this.writeLine(line)) return;
    this.metrics.securityEventsWritten.inc({ category, outcome });
  }

  /** `kill -HUP`: reopen after an external rotation. */
  onModuleInit(): void {
    if (this.sink) process.on('SIGHUP', this.onHangup);
  }

  onApplicationShutdown(): void {
    process.off('SIGHUP', this.onHangup);
    this.sink?.close();
  }

  reopen(): void {
    try {
      this.sink?.reopen();
    } catch (error) {
      this.logger.warn(
        { err: errorCode(error) },
        'Security log could not be reopened',
      );
    }
  }

  private writeLine(line: string): boolean {
    try {
      this.sink!.write(line);
      return true;
    } catch {
      // Deleted directory, stale descriptor…: one retry on a fresh file.
    }
    try {
      this.sink!.reopen();
      this.sink!.write(line);
      return true;
    } catch (error) {
      this.dropped('write_failed', error);
      return false;
    }
  }

  private dropped(reason: 'invalid_event' | 'write_failed', error: unknown) {
    this.metrics.securityEventsDropped.inc({ reason });
    const now = Date.now();
    if (now - this.lastDropWarning < DROP_WARNING_INTERVAL_MS) return;
    this.lastDropWarning = now;
    // The error code only: never the event, which is what failed to be written.
    this.logger.warn(
      { reason, err: errorCode(error) },
      'Security event dropped',
    );
  }
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String(error.code);
  }
  return error instanceof Error ? error.name : 'unknown';
}
