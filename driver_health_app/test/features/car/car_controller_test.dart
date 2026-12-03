import 'package:driver_health_app/core/storage/storage_providers.dart';
import 'package:driver_health_app/features/car/application/car_controller.dart';
import 'package:driver_health_app/features/car/data/car_ble_client.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../helpers/memory_prefs.dart';

class _FakeConnection implements CarConnection {
  new(this.info);

  final CarInfo info;
  bool disconnected = false;
  final sent = <NetworkConfig>[];

  @override
  Future<CarInfo> readInfo() async => info;

  @override
  Future<NetworkStatus> readNetwork() async => const NetworkStatus(
    mode: NetworkMode.none,
    state: NetworkState.notConfigured,
  );

  @override
  Stream<NetworkStatus> get networkUpdates => const Stream.empty();

  @override
  Stream<CarStatus> get carUpdates => const Stream.empty();

  @override
  Stream<bool> get connected => const Stream.empty();

  @override
  Future<void> send(NetworkConfig config) async => sent.add(config);

  @override
  Future<void> disconnect() async => disconnected = true;

  @override
  Object? noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeClient implements CarBleClient {
  new(this.connection);

  final _FakeConnection connection;
  final forgotten = <String>[];

  @override
  Future<CarConnection> connect(String remoteId) async => connection;

  @override
  Future<void> forget(String remoteId) async => forgotten.add(remoteId);

  @override
  Object? noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

CarInfo _info(String serial) => CarInfo(
  name: 'CabinGuard-A1B2',
  firmware: '1.1.0',
  mac: 'AA:BB:CC:DD:A1:B2',
  hasGsmModule: false,
  serial: serial,
);

void main() {
  late MemoryPrefs prefs;

  (ProviderContainer, _FakeClient) setUpCar(CarInfo info) {
    prefs = MemoryPrefs();
    final client = _FakeClient(_FakeConnection(info));
    final container = ProviderContainer(
      overrides: [
        sharedPreferencesProvider.overrideWithValue(prefs),
        carBleClientProvider.overrideWithValue(client),
      ],
    );
    addTearDown(container.dispose);
    return (container, client);
  }

  test('pairs with the car of the unit assigned to the driver', () async {
    final (container, client) = setUpCar(_info('CG-012'));
    final controller = container.read(carControllerProvider.notifier);

    expect(await controller.connect('ble-1', expectedSerial: 'CG-012'), isTrue);

    final state = container.read(carControllerProvider);
    expect(state.link, CarLink.connected);
    expect(state.unverified, isFalse);
    expect(prefs.values['car.remoteId'], 'ble-1');
    expect(client.forgotten, isEmpty);
  });

  test('drops a car that belongs to another unit before any network', () async {
    final (container, client) = setUpCar(_info('CG-099'));
    final controller = container.read(carControllerProvider.notifier);

    expect(
      await controller.connect('ble-2', expectedSerial: 'CG-012'),
      isFalse,
    );

    final state = container.read(carControllerProvider);
    expect(state.link, CarLink.disconnected);
    expect(state.paired, isFalse);
    expect(state.error, contains('CG-099'));
    expect(state.error, contains('CG-012'));
    expect(client.connection.disconnected, isTrue);
    expect(client.forgotten, ['ble-2'], reason: 'the Bluetooth bond goes too');
    expect(prefs.values, isEmpty);

    await controller.sendNetwork(
      const WifiConfig(ssid: 'Garage', password: 'secret-pass'),
    );
    expect(client.connection.sent, isEmpty);
  });

  test('flags a car whose firmware cannot tell its serial', () async {
    final (container, _) = setUpCar(_info(''));
    final controller = container.read(carControllerProvider.notifier);

    expect(await controller.connect('ble-3', expectedSerial: 'CG-012'), isTrue);
    expect(container.read(carControllerProvider).unverified, isTrue);
  });

  test('forgets a known car that now belongs to another unit', () async {
    final (container, client) = setUpCar(_info('CG-012'));
    final controller = container.read(carControllerProvider.notifier);
    await controller.connect('ble-1', expectedSerial: 'CG-012');

    // An administrator moved the driver to unit CG-020.
    await controller.reconnect(expectedSerial: 'CG-020');

    final state = container.read(carControllerProvider);
    expect(state.paired, isFalse);
    expect(state.error, contains('CG-020'));
    expect(client.forgotten, ['ble-1']);
    expect(prefs.values, isEmpty);
  });
}
