import { DeviceSetup, setupStage } from './device';

describe('setupStage', () => {
  it('follows assign, connect, confirm', () => {
    expect(setupStage({ pairedUserId: null, connectedAt: null })).toBe(
      DeviceSetup.UNASSIGNED,
    );
    expect(setupStage({ pairedUserId: 'driver-1', connectedAt: null })).toBe(
      DeviceSetup.NETWORK_PENDING,
    );
    expect(
      setupStage({ pairedUserId: 'driver-1', connectedAt: new Date(0) }),
    ).toBe(DeviceSetup.CONNECTED);
  });

  it('never reports a unit without a driver as connected', () => {
    expect(setupStage({ pairedUserId: null, connectedAt: new Date(0) })).toBe(
      DeviceSetup.UNASSIGNED,
    );
  });
});
