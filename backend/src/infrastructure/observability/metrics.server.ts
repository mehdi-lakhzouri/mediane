import { createServer, type Server } from 'node:http';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  observabilityConfig,
  type ObservabilityConfig,
} from '../../config/observability.config';
import { AppMetrics } from './app-metrics';

/**
 * Serves GET /metrics on its own port, outside Express: no API middleware,
 * no CORS, no cookies, and nothing the reverse proxy forwards. The port is
 * reachable only from the internal monitoring network (see deploy/).
 */
@Injectable()
export class MetricsServer
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(MetricsServer.name);
  private server: Server | null = null;

  constructor(
    private readonly metrics: AppMetrics,
    @Inject(observabilityConfig.KEY)
    private readonly config: ObservabilityConfig,
  ) {}

  onApplicationBootstrap(): Promise<void> {
    if (!this.config.metricsEnabled) return Promise.resolve();
    const server = createServer((req, res) => {
      const path = req.url?.split('?')[0];
      if (req.method !== 'GET' || path !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      this.metrics.registry
        .metrics()
        .then((body) => {
          res
            .writeHead(200, {
              'Content-Type': this.metrics.registry.contentType,
            })
            .end(body);
        })
        .catch((error: unknown) => {
          this.logger.error({ err: error }, 'Metrics collection failed');
          res.writeHead(500).end();
        });
    });
    server.requestTimeout = 10_000;
    server.headersTimeout = 5_000;

    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.config.metricsPort, this.config.metricsHost, () => {
        server.off('error', reject);
        server.on('error', (error) =>
          this.logger.error({ err: error }, 'Metrics listener error'),
        );
        this.server = server;
        this.logger.log(
          `Metrics on http://${this.config.metricsHost}:${this.config.metricsPort}/metrics`,
        );
        resolve();
      });
    });
  }

  onApplicationShutdown(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return Promise.resolve();
    return new Promise((resolve) => server.close(() => resolve()));
  }
}
