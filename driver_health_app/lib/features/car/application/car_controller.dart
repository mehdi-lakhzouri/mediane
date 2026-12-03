import 'dart:async';

import 'package:driver_health_app/core/storage/storage_providers.dart';
import 'package:driver_health_app/features/car/data/car_ble_client.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

final carBleClientProvider = Provider<CarBleClient>((ref) => CarBleClient());

enum CarLink { none, connecting, connected, disconnected }

class CarState {
  const new({
    this.savedId,
    this.savedName,
    this.link = CarLink.none,
    this.info,
    this.network,
    this.car,
    this.error,
    this.sending = false,
  });

  /// The car gave no serial (firmware before 1.1.0, or not provisioned):
  /// it cannot prove it is the unit assigned to the driver.
  bool get unverified =>
      link == CarLink.connected && info != null && info!.serial.isEmpty;

  /// The paired car, remembered on this phone.
  final String? savedId;
  final String? savedName;
  final CarLink link;
  final CarInfo? info;
  final NetworkStatus? network;
  final CarStatus? car;
  final String? error;

  /// Network settings sent, waiting for the car's answer.
  final bool sending;

  bool get paired => savedId != null;

  CarState copyWith({
    String? savedId,
    String? savedName,
    CarLink? link,
    CarInfo? info,
    NetworkStatus? network,
    CarStatus? car,
    String? error,
    bool clearError = false,
    bool? sending,
  }) => CarState(
    savedId: savedId ?? this.savedId,
    savedName: savedName ?? this.savedName,
    link: link ?? this.link,
    info: info ?? this.info,
    network: network ?? this.network,
    car: car ?? this.car,
    error: clearError ? null : error ?? this.error,
    sending: sending ?? this.sending,
  );
}

/// The robot car over Bluetooth: pairing, network settings and live state.
/// Read only: the app can never drive or stop the car.
final NotifierProvider<CarController, CarState> carControllerProvider =
    NotifierProvider(CarController.new);

class CarController extends Notifier<CarState> {
  static const _idKey = 'car.remoteId';
  static const _nameKey = 'car.name';

  CarConnection? _connection;
  final _subscriptions = <StreamSubscription<Object?>>[];

  CarBleClient get _client => ref.read(carBleClientProvider);

  @override
  CarState build() {
    ref.onDispose(_close);
    unawaited(_loadSaved());
    return const CarState();
  }

  Future<void> _loadSaved() async {
    final prefs = ref.read(sharedPreferencesProvider);
    final id = await prefs.getString(_idKey);
    final name = await prefs.getString(_nameKey);
    if (!ref.mounted || id == null) return;
    state = CarState(savedId: id, savedName: name);
  }

  /// Connects (and pairs the first time) with the car [remoteId].
  ///
  /// [expectedSerial] is the unit an administrator assigned to the driver.
  /// A car that gives another serial is someone else's: the phone drops it
  /// before any network can be sent, so two cars in one garage cannot be
  /// mixed up. The PIN still guards the Bluetooth link itself.
  Future<bool> connect(
    String remoteId, {
    String? name,
    String? expectedSerial,
  }) async {
    if (state.link == CarLink.connecting) return false;
    await _close();
    state = state.copyWith(link: CarLink.connecting, clearError: true);
    try {
      final connection = await _client.connect(remoteId);
      _connection = connection;
      final info = await connection.readInfo();
      if (expectedSerial != null &&
          info.serial.isNotEmpty &&
          info.serial != expectedSerial) {
        await _close();
        await _client.forget(remoteId);
        if (!ref.mounted) return false;
        final wasSaved = state.savedId == remoteId;
        if (wasSaved) await _forgetSaved();
        state = CarState(
          savedId: wasSaved ? null : state.savedId,
          savedName: wasSaved ? null : state.savedName,
          link: CarLink.disconnected,
          error:
              'This car is unit ${info.serial}, not your unit '
              '$expectedSerial. Find the car whose label shows '
              '$expectedSerial.',
        );
        return false;
      }
      final network = await connection.readNetwork();
      if (!ref.mounted) return false;

      final prefs = ref.read(sharedPreferencesProvider);
      await prefs.setString(_idKey, remoteId);
      await prefs.setString(_nameKey, name ?? info.name);

      _subscriptions
        ..add(connection.networkUpdates.listen(_onNetwork))
        ..add(
          connection.carUpdates.listen(
            (car) => state = state.copyWith(car: car),
          ),
        )
        ..add(
          connection.connected.listen((up) {
            if (!up && state.link == CarLink.connected) {
              state = state.copyWith(
                link: CarLink.disconnected,
                sending: false,
              );
            }
          }),
        );
      state = CarState(
        savedId: remoteId,
        savedName: name ?? info.name,
        link: CarLink.connected,
        info: info,
        network: network,
      );
      return true;
    } on CarBleException catch (e) {
      if (ref.mounted) {
        state = state.copyWith(link: CarLink.disconnected, error: e.message);
      }
      return false;
    } on Exception {
      if (ref.mounted) {
        state = state.copyWith(
          link: CarLink.disconnected,
          error: 'Lost the connection with the car. Try again.',
        );
      }
      return false;
    }
  }

  Future<void> reconnect({String? expectedSerial}) async {
    final id = state.savedId;
    if (id != null) {
      await connect(id, name: state.savedName, expectedSerial: expectedSerial);
    }
  }

  void _onNetwork(NetworkStatus network) {
    // "connecting" is a step; anything else answers the settings just sent
    final done = network.state != NetworkState.connecting;
    state = state.copyWith(network: network, sending: state.sending && !done);
  }

  /// Sends WiFi or GSM settings. The answer arrives in [CarState.network].
  Future<void> sendNetwork(NetworkConfig config) async {
    final connection = _connection;
    if (connection == null || state.link != CarLink.connected) {
      state = state.copyWith(error: 'Connect to the car first.');
      return;
    }
    state = state.copyWith(sending: true, clearError: true);
    try {
      await connection.send(config);
    } on Exception catch (e) {
      state = state.copyWith(
        sending: false,
        error: e is CarBleException
            ? e.message
            : 'Could not send the settings.',
      );
    }
  }

  void clearError() => state = state.copyWith(clearError: true);

  /// Forgets the car on this phone (the car keeps its network settings).
  Future<void> forget() async {
    final id = state.savedId;
    await _close();
    if (id != null) await _client.forget(id);
    await _forgetSaved();
    if (ref.mounted) state = const CarState();
  }

  Future<void> _forgetSaved() async {
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.remove(_idKey);
    await prefs.remove(_nameKey);
  }

  Future<void> _close() async {
    for (final s in _subscriptions) {
      await s.cancel();
    }
    _subscriptions.clear();
    final connection = _connection;
    _connection = null;
    if (connection != null) {
      try {
        await connection.disconnect();
      } on Exception {
        // already gone
      }
    }
  }
}
