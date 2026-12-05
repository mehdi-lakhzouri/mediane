import type { SecurityEventRecord } from './security-event';
import type { SecurityEventSink } from './security-log-file';

/** In-memory sink for tests: keeps the raw lines and their parsed records. */
export class MemorySecurityEventSink implements SecurityEventSink {
  readonly lines: string[] = [];
  failWrites = 0;
  reopened = 0;

  get records(): SecurityEventRecord[] {
    return this.lines.map((line) => JSON.parse(line) as SecurityEventRecord);
  }

  write(line: string): void {
    if (this.failWrites > 0) {
      this.failWrites--;
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    }
    this.lines.push(line);
  }

  reopen(): void {
    this.reopened++;
  }

  close(): void {}
}
