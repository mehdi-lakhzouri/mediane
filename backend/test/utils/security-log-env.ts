import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Imported first by security-events.e2e-spec.ts: the environment is
 * validated once, when AppModule is loaded, so the path must be set before.
 */
export const SECURITY_LOG_DIR = mkdtempSync(join(tmpdir(), 'mediane-siem-'));
export const SECURITY_LOG_FILE = join(SECURITY_LOG_DIR, 'security.jsonl');
process.env.SECURITY_LOG_FILE = SECURITY_LOG_FILE;
// As in production behind Caddy (one proxy hop): source.ip comes from the
// last X-Forwarded-For entry, the one Caddy writes.
process.env.TRUST_PROXY = '1';
