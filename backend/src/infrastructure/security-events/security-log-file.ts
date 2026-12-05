import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  statSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';

/** Where security event lines go. */
export interface SecurityEventSink {
  /** Appends one complete line; throws when it could not be written. */
  write(line: string): void;
  /** Closes and opens the destination again (after rotation, on error). */
  reopen(): void;
  close(): void;
}

/**
 * Append-only JSON-lines file, rotation-safe without copytruncate:
 *
 * - each line is written synchronously in one `write(2)` on an O_APPEND
 *   descriptor, so it is on disk (page cache) when the call returns and
 *   lines never interleave or get cut by a concurrent reader;
 * - after logrotate renames the file, the writer notices the path now names
 *   another inode (checked at most every `checkIntervalMs`) and reopens it;
 *   SIGHUP (see SecurityLogger) forces the same reopen at once.
 *
 * Lines written between the rename and the next check land in the renamed
 * file, which Wazuh keeps reading until it is closed: nothing is lost. While
 * the path is missing (renamed, new file not created yet) the writer stays
 * on the old file rather than creating one itself: in production the
 * directory is not writable by the API, logrotate creates the new file
 * with the right owner and mode (deploy/siem/logrotate-mediane-siem).
 */
export class SecurityLogFile implements SecurityEventSink {
  private fd: number | null = null;
  private identity = '';
  private checkedAt = 0;

  constructor(
    private readonly path: string,
    private readonly checkIntervalMs = 1_000,
    private readonly now: () => number = Date.now,
  ) {}

  write(line: string): void {
    if (this.fd === null) this.open();
    else this.followRotation();
    const buffer = Buffer.from(line, 'utf8');
    let offset = 0;
    while (offset < buffer.length) {
      offset += writeSync(this.fd!, buffer, offset, buffer.length - offset);
    }
  }

  reopen(): void {
    this.close();
    this.open();
  }

  close(): void {
    if (this.fd === null) return;
    const fd = this.fd;
    this.fd = null;
    try {
      closeSync(fd);
    } catch {
      // Already closed or the disk went away: nothing left to flush.
    }
  }

  private open(): void {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o750 });
    // Owner read/write, group (the Wazuh agent) read, nobody else.
    this.fd = openSync(this.path, 'a', 0o640);
    this.identity = identityOf(fstatSync(this.fd));
    this.checkedAt = this.now();
  }

  private followRotation(): void {
    const now = this.now();
    if (now - this.checkedAt < this.checkIntervalMs) return;
    this.checkedAt = now;
    let current: string;
    try {
      current = identityOf(statSync(this.path));
    } catch {
      // Renamed away and not recreated yet (logrotate renames, then
      // creates): keep appending to the renamed file, which the SIEM agent
      // still reads, instead of racing logrotate's `create`.
      return;
    }
    if (current !== this.identity) this.reopen();
  }
}

function identityOf(stats: { dev: number; ino: number }): string {
  return `${stats.dev}:${stats.ino}`;
}
