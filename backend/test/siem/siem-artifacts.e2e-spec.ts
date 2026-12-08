import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import {
  caddySamples,
  generatedArtifacts,
  jsonSchema,
  samples,
  WAZUH_DIR,
} from './siem-artifacts';

type Schema = Record<string, unknown>;

/** The subset of JSON Schema used by mediane-security-1.schema.json. */
function validate(value: unknown, schema: Schema, path = '$'): string[] {
  const errors: string[] = [];
  if ('const' in schema && value !== schema.const) {
    errors.push(`${path}: expected ${String(schema.const)}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path}: ${String(value)} not in enum`);
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') return [`${path}: not a string`];
    if (
      typeof schema.pattern === 'string' &&
      !new RegExp(schema.pattern).test(value)
    ) {
      errors.push(`${path}: does not match ${schema.pattern}`);
    }
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) {
      errors.push(`${path}: not a date-time`);
    }
    if (Array.isArray(schema.anyOf) && !isIP(value))
      errors.push(`${path}: not an IP`);
  }
  if (schema.type === 'integer') {
    if (!Number.isInteger(value)) return [`${path}: not an integer`];
    const n = value as number;
    if (typeof schema.minimum === 'number' && n < schema.minimum)
      errors.push(`${path}: < minimum`);
    if (typeof schema.maximum === 'number' && n > schema.maximum)
      errors.push(`${path}: > maximum`);
  }
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return [`${path}: not an object`];
    }
    const object = value as Record<string, unknown>;
    const properties = (schema.properties ?? {}) as Record<string, Schema>;
    for (const key of (schema.required ?? []) as string[]) {
      if (!(key in object)) errors.push(`${path}.${key}: required`);
    }
    for (const [key, child] of Object.entries(object)) {
      if (!(key in properties)) {
        if (schema.additionalProperties === false)
          errors.push(`${path}.${key}: not allowed`);
        continue;
      }
      errors.push(...validate(child, properties[key], `${path}.${key}`));
    }
  }
  return errors;
}

describe('Wazuh artifacts (deploy/wazuh)', () => {
  it('are up to date with the code (run `npm run siem:artifacts`)', () => {
    for (const [path, content] of Object.entries(generatedArtifacts())) {
      const committed = readFileSync(join(WAZUH_DIR, path), 'utf8').replace(
        /\r\n/g,
        '\n',
      );
      expect({ path, content: committed }).toEqual({ path, content });
    }
  });

  it('only contain sample lines valid against the published schema', () => {
    const schema = jsonSchema() as Schema;
    const { iam, iot, http, privacy, push } = samples();
    for (const record of [...iam, ...iot, ...http, ...privacy, ...push]) {
      expect(validate(record, schema)).toEqual([]);
    }
  });

  it('keep invalid lines invalid (negative samples)', () => {
    const schema = jsonSchema() as Schema;
    const [, , , otherVersion, pinoLine] = samples().negative;
    expect(validate(otherVersion, schema)).not.toEqual([]);
    expect(validate(pinoLine, schema)).not.toEqual([]);
  });

  it('mirror the Caddy SIEM access log shape, without query or headers', () => {
    for (const line of caddySamples()) {
      expect(Object.keys(line)).toEqual([
        'level',
        'ts',
        'logger',
        'msg',
        'request',
        'bytes_read',
        'duration',
        'size',
        'status',
      ]);
      expect(Object.keys(line.request)).toEqual([
        'remote_ip',
        'remote_port',
        'client_ip',
        'proto',
        'method',
        'host',
        'uri',
      ]);
      expect(line.logger).toBe('http.log.access.siem');
      expect(line.request.uri).not.toContain('?');
      expect(isIP(line.request.client_ip)).not.toBe(0);
    }
  });

  it('carry no personal or secret value', () => {
    const all = Object.values(generatedArtifacts()).join('\n');
    const lines = Object.entries(generatedArtifacts())
      .filter(([path]) => path.endsWith('.jsonl'))
      .map(([, content]) => content)
      .join('\n');
    expect(all).not.toContain('never-written');
    expect(lines).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]/i);
    expect(lines).not.toMatch(
      /Bearer|"(?:email|password|token|nonce|signature|secret|latitude|longitude|vitals)"/i,
    );
  });
});
