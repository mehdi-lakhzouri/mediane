import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SecurityLogFile } from './security-log-file';

describe('SecurityLogFile', () => {
  let dir: string;
  let path: string;
  let clock: number;
  let file: SecurityLogFile;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'security-log-'));
    path = join(dir, 'nested', 'security.jsonl');
    clock = 0;
    file = new SecurityLogFile(path, 1_000, () => clock);
  });

  afterEach(() => {
    file.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates the directory and appends whole lines', () => {
    file.write('{"a":1}\n');
    file.write('{"a":2}\n');
    expect(readFileSync(path, 'utf8')).toBe('{"a":1}\n{"a":2}\n');
  });

  it('follows a rename-based rotation without losing a line', () => {
    file.write('before\n');
    renameSync(path, `${path}.1`);
    writeFileSync(path, ''); // logrotate: rename, then create

    // Within the check interval: still the open (renamed) file, still read by Wazuh.
    file.write('in-between\n');
    clock += 1_000;
    // Next check sees a new inode at the path and reopens it.
    file.write('after\n');

    expect(readFileSync(`${path}.1`, 'utf8')).toBe('before\nin-between\n');
    expect(readFileSync(path, 'utf8')).toBe('after\n');
  });

  it('stays on the renamed file until the new one is created', () => {
    file.write('before\n');
    renameSync(path, `${path}.1`);
    clock += 1_000;
    // Path missing: the writer creates no file of its own.
    file.write('gap\n');
    expect(readdirSync(dirname(path))).toEqual(['security.jsonl.1']);

    // logrotate `create`; "wx" fails if the writer had created the file.
    writeFileSync(path, '', { flag: 'wx' });
    clock += 1_000;
    file.write('after\n');
    expect(readFileSync(`${path}.1`, 'utf8')).toBe('before\ngap\n');
    expect(readFileSync(path, 'utf8')).toBe('after\n');
  });

  it('loses no line across many rotations under continuous writes', () => {
    const total = 5_000;
    for (let i = 0; i < total; i++) {
      file.write(`{"n":${i}}\n`);
      if (i % 1_000 === 999) {
        renameSync(path, `${path}.${i}`);
        writeFileSync(path, '');
      }
      clock += 7;
    }
    const seen = readdirSync(dirname(path))
      .flatMap((name) =>
        readFileSync(join(dirname(path), name), 'utf8')
          .split('\n')
          .filter(Boolean),
      )
      .map((line) => (JSON.parse(line) as { n: number }).n)
      .sort((a, b) => a - b);
    expect(seen).toEqual(Array.from({ length: total }, (_, i) => i));
  });

  it('reopens on demand (SIGHUP)', () => {
    file.write('one\n');
    renameSync(path, `${path}.1`);
    file.reopen();
    file.write('two\n');
    expect(readFileSync(path, 'utf8')).toBe('two\n');
  });

  it('is idempotent on close', () => {
    file.write('x\n');
    file.close();
    file.close();
    file.write('y\n');
    expect(readFileSync(path, 'utf8')).toBe('x\ny\n');
  });
});
