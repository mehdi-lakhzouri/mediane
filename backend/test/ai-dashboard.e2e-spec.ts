import { createHmac } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getStorageToken } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap/configure-app';
import { CookieJar } from './utils/cookie-jar';

const TICKET = '/api/v1/ai-dashboard/ticket';
const ORIGIN = 'http://localhost:3000';

describe('AI live dashboard ticket (e2e)', () => {
  let app: NestExpressApplication;
  let server: App;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getStorageToken())
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = module.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('requires a CSRF pair, as every browser write does', async () => {
    await request(server).post(TICKET).set('Origin', ORIGIN).expect(403);
  });

  it('gives a visitor without a session a signed one-minute ticket', async () => {
    const visitor = new CookieJar().absorb(
      await request(server).get('/api/v1/auth/csrf').expect(200),
    );
    const response = await request(server)
      .post(TICKET)
      .set('Origin', ORIGIN)
      .set('Cookie', visitor.header())
      .set('X-CSRF-Token', visitor.get('cg_csrf') ?? '')
      .expect(200);
    const { ticket, expiresAt } = (
      response.body as { data: { ticket: string; expiresAt: string } }
    ).data;

    const [version, payload, signature] = ticket.split('.');
    expect(version).toBe('v1');
    expect(signature).toBe(
      createHmac('sha256', process.env.AI_DASHBOARD_TICKET_SECRET ?? '')
        .update(`v1.${payload}`)
        .digest('base64url'),
    );
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { sub: string; aud: string; jti: string; iat: number; exp: number };
    expect(claims.sub).toMatch(/^visitor-/);
    expect(claims.aud).toBe('mediane-ai-dashboard');
    expect(claims.exp - claims.iat).toBe(60);
    expect(Date.parse(expiresAt)).toBe(claims.exp * 1000);
  });
});
