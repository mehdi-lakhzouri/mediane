import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:flutter_blue_plus/flutter_blue_plus.dart';
import 'package:permission_handler/permission_handler.dart';

/// UUIDs of the setup service on the gateway (firmware/sensor_ecu/net_setup.h).
abstract final class CarGatt {
  static final service = Guid('c6a10001-3f2b-4e8a-9d51-7b2e0c4a9f10');
  static final info = Guid('c6a10002-3f2b-4e8a-9d51-7b2e0c4a9f10');
  static final config = Guid('c6a10003-3f2b-4e8a-9d51-7b2e0c4a9f10');
  static final networkStatus = Guid('c6a10004-3f2b-4e8a-9d51-7b2e0c4a9f10');
  static final carStatus = Guid('c6a10005-3f2b-4e8a-9d51-7b2e0c4a9f10');
}

class CarBleException implements Exception {
  const new(this.message);

  final String message;

  @override
  String toString() => message;
}

/// One connected robot car. Every characteristic needs the pairing PIN:
/// Android shows its own PIN dialog the first time.
class CarConnection {
  new _(this.device, this._info, this._config, this._net, this._car);

  final BluetoothDevice device;
  final BluetoothCharacteristic _info;
  final BluetoothCharacteristic _config;
  final BluetoothCharacteristic _net;
  final BluetoothCharacteristic _car;

  Stream<bool> get connected => device.connectionState.map(
    (s) => s == BluetoothConnectionState.connected,
  );

  Future<CarInfo> readInfo() async =>
      CarInfo.fromJson(_decode(await _info.read()));

  Future<NetworkStatus> readNetwork() async =>
      NetworkStatus.fromJson(_decode(await _net.read()));

  Stream<NetworkStatus> get networkUpdates =>
      _net.onValueReceived.map((v) => NetworkStatus.fromJson(_decode(v)));

  Stream<CarStatus> get carUpdates =>
      _car.onValueReceived.map((v) => CarStatus.fromJson(_decode(v)));

  Future<void> send(NetworkConfig config) async {
    final bytes = utf8.encode(jsonEncode(config.toJson()));
    if (bytes.length > 500) {
      throw const CarBleException('These settings are too long.');
    }
    await _config.write(bytes);
  }

  Future<void> disconnect() => device.disconnect();

  static Map<String, dynamic> _decode(List<int> value) {
    if (value.isEmpty) return const {};
    try {
      final json = jsonDecode(utf8.decode(value, allowMalformed: true));
      return json is Map<String, dynamic> ? json : const {};
    } on FormatException {
      return const {};
    }
  }
}

class CarBleClient {
  /// Asks for the Bluetooth permissions and checks that Bluetooth is on.
  Future<void> ensureReady() async {
    if (!(await FlutterBluePlus.isSupported)) {
      throw const CarBleException('This phone does not support Bluetooth LE.');
    }
    if (Platform.isAndroid) {
      final statuses = await [
        Permission.bluetoothScan,
        Permission.bluetoothConnect,
        Permission.locationWhenInUse, // only used by Android 11 and older
      ].request();
      final scan = statuses[Permission.bluetoothScan];
      final connect = statuses[Permission.bluetoothConnect];
      if ((scan?.isPermanentlyDenied ?? false) ||
          (connect?.isPermanentlyDenied ?? false)) {
        throw const CarBleException(
          'Bluetooth permission is off. '
          'Allow "Nearby devices" in the settings.',
        );
      }
      if (!(scan?.isGranted ?? true) || !(connect?.isGranted ?? true)) {
        throw const CarBleException(
          'Bluetooth permission is needed to find the car.',
        );
      }
      if (FlutterBluePlus.adapterStateNow != BluetoothAdapterState.on) {
        try {
          await FlutterBluePlus.turnOn();
        } on Exception {
          throw const CarBleException('Turn Bluetooth on to find the car.');
        }
      }
    }
    final state = await FlutterBluePlus.adapterState
        .where((s) => s != BluetoothAdapterState.unknown)
        .first
        .timeout(
          const Duration(seconds: 5),
          onTimeout: () => BluetoothAdapterState.off,
        );
    if (state != BluetoothAdapterState.on) {
      throw const CarBleException('Turn Bluetooth on to find the car.');
    }
  }

  /// Robot cars advertising the setup service, nearest first.
  Stream<List<ScanResult>> scan() async* {
    await ensureReady();
    await FlutterBluePlus.startScan(
      withServices: [CarGatt.service],
      timeout: const Duration(seconds: 12),
    );
    yield* FlutterBluePlus.onScanResults.map(
      (results) => [...results]..sort((a, b) => b.rssi.compareTo(a.rssi)),
    );
  }

  Future<void> stopScan() => FlutterBluePlus.stopScan();

  Stream<bool> get isScanning => FlutterBluePlus.isScanning;

  Future<CarConnection> connect(String remoteId) async {
    await ensureReady();
    final device = BluetoothDevice.fromId(remoteId);
    try {
      await device.connect(timeout: const Duration(seconds: 15));
    } on Exception {
      throw const CarBleException(
        'Could not reach the car. Is it on and nearby?',
      );
    }
    try {
      if (Platform.isAndroid) {
        await device.requestMtu(247);
        // Shows Android's PIN dialog the first time: the PIN is on the
        // robot's label.
        await device.createBond(timeout: 60);
      }
      final services = await device.discoverServices();
      final service = services
          .where((s) => s.uuid == CarGatt.service)
          .firstOrNull;
      if (service == null) {
        throw const CarBleException('This device is not a CabinGuard car.');
      }
      BluetoothCharacteristic find(Guid id) =>
          service.characteristics.firstWhere((c) => c.uuid == id);
      final connection = CarConnection._(
        device,
        find(CarGatt.info),
        find(CarGatt.config),
        find(CarGatt.networkStatus),
        find(CarGatt.carStatus),
      );
      await connection._net.setNotifyValue(true);
      await connection._car.setNotifyValue(true);
      return connection;
    } on CarBleException {
      await device.disconnect();
      rethrow;
    } on Exception {
      await device.disconnect();
      throw const CarBleException(
        'Pairing failed. Check the PIN on the robot label and try again.',
      );
    }
  }

  /// Removes the pairing from the phone.
  Future<void> forget(String remoteId) async {
    final device = BluetoothDevice.fromId(remoteId);
    if (Platform.isAndroid) {
      try {
        await device.removeBond();
      } on Exception {
        // already removed
      }
    }
    await device.disconnect();
  }
}
