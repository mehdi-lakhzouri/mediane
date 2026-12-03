import { Writable } from 'node:stream';
import pino, { type LoggerOptions } from 'pino';
import type { AppConfig } from '../../config';
import { buildPinoParams } from './pino-options';

const SECRET = 'q8Vh3n1Zr7c0Kp2LwX9sYb4TfE6mJ5uA1dG8iO0kN3o';

/** The production logger options, writing to a buffer instead of stdout. */
function capture(): { logger: pino.Logger; output: () => string } {
  const params = buildPinoParams({
    isProduction: true,
    logLevel: 'info',
  } as AppConfig);
  const http = params.pinoHttp as LoggerOptions;
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  const logger = pino(
    { level: 'info', redact: http.redact, serializers: http.serializers },
    sink,
  );
  return { logger, output: () => lines.join('') };
}

describe('production log masking', () => {
  it('never writes credentials, device signatures or secrets', () => {
    const { logger, output } = capture();

    logger.info(
      {
        req: {
          id: 'r1',
          method: 'POST',
          url: '/api/v1/device/car/status?token=abc',
          headers: {
            authorization: `Bearer ${SECRET}`,
            cookie: `session=${SECRET}`,
            'x-device-signature': SECRET,
          },
          body: { secret: SECRET },
        },
      },
      'request completed',
    );
    logger.info(
      { device: { secret: SECRET, serialNumber: 'CG-1' } },
      'rotated',
    );
    logger.info({ secret: SECRET, password: SECRET, refreshToken: SECRET });

    const logged = output();
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain('token=abc');
    expect(logged).toContain('/api/v1/device/car/status');
    expect(logged).toContain('CG-1');
  });
});
