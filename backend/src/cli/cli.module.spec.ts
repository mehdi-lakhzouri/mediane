import { Test } from '@nestjs/testing';
import { CommandRunnerModule } from 'nest-commander';
import { MetricsServer } from '../infrastructure/observability/metrics.server';
import { CreateAdminCommand } from './commands/create-admin.command';
import { RegisterDeviceCommand } from './commands/register-device.command';
import { CliModule } from './cli.module';

describe('CliModule', () => {
  it('resolves every command, without the /metrics listener', async () => {
    // The same wiring as CommandFactory.run(CliModule) in src/cli.ts.
    const moduleRef = await Test.createTestingModule({
      imports: [CommandRunnerModule.forModule(CliModule)],
    }).compile();

    expect(moduleRef.get(CreateAdminCommand, { strict: false })).toBeDefined();
    expect(
      moduleRef.get(RegisterDeviceCommand, { strict: false }),
    ).toBeDefined();
    expect(() => moduleRef.get(MetricsServer, { strict: false })).toThrow();
    await moduleRef.close();
  });
});
