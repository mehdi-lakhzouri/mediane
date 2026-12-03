/// What the robot car's gateway reports over Bluetooth.
library;

/// Static facts about the unit, read once after pairing.
class CarInfo {
  const new({
    required this.name,
    required this.firmware,
    required this.mac,
    required this.hasGsmModule,
    this.serial = '',
  });

  factory fromJson(Map<String, dynamic> json) => CarInfo(
    name: json['name'] as String? ?? '',
    firmware: json['fw'] as String? ?? '',
    mac: json['mac'] as String? ?? '',
    hasGsmModule: json['gsm_module'] as bool? ?? false,
    serial: json['serial'] as String? ?? '',
  );

  final String name;
  final String firmware;
  final String mac;
  final bool hasGsmModule;

  /// The Mediane unit serial the car signs with; empty on firmware older
  /// than 1.1.0 or before the car was provisioned.
  final String serial;
}

/// The three setup steps, as the backend sees them: an administrator
/// assigns a unit, the driver connects the car, the backend confirms it on
/// the car's first signed status.
enum CarSetup {
  /// No unit assigned yet: nothing the driver can do but wait.
  unassigned,

  /// Assigned: the driver gives the car its network over Bluetooth.
  networkPending,

  /// The car reported since the assignment.
  connected;

  static CarSetup fromApi(Object? value) => switch (value) {
    'NETWORK_PENDING' => CarSetup.networkPending,
    'CONNECTED' => CarSetup.connected,
    _ => CarSetup.unassigned,
  };
}

enum NetworkMode { none, wifi, gsm }

enum NetworkState {
  notConfigured,
  connecting,
  connected,
  failed,
  unsupported,
  refused,
  error,
  unknown,
}

class NetworkStatus {
  const new({required this.mode, required this.state, this.detail = ''});

  factory fromJson(Map<String, dynamic> json) => NetworkStatus(
    mode: switch (json['mode']) {
      'wifi' => NetworkMode.wifi,
      'gsm' => NetworkMode.gsm,
      _ => NetworkMode.none,
    },
    state: switch (json['state']) {
      'not_configured' => NetworkState.notConfigured,
      'connecting' => NetworkState.connecting,
      'connected' => NetworkState.connected,
      'failed' => NetworkState.failed,
      'unsupported' => NetworkState.unsupported,
      'refused' => NetworkState.refused,
      'error' => NetworkState.error,
      _ => NetworkState.unknown,
    },
    detail: json['detail'] as String? ?? '',
  );

  final NetworkMode mode;
  final NetworkState state;
  final String detail;
}

/// Live state of the car (Drive ECU) and its 3 ultrasonic sensors.
class CarStatus {
  const new({
    required this.online,
    this.state = '',
    this.speed = 0,
    this.steering = 90,
    this.frontMm = 0,
    this.rightMm = 0,
    this.rearMm = 0,
    this.sensorLink = false,
    this.faults = 0,
  });

  factory fromJson(Map<String, dynamic> json) => CarStatus(
    online: json['online'] as bool? ?? false,
    state: json['state'] as String? ?? '',
    speed: (json['spd'] as num?)?.toInt() ?? 0,
    steering: (json['steer'] as num?)?.toInt() ?? 90,
    frontMm: (json['f'] as num?)?.toInt() ?? 0,
    rightMm: (json['r'] as num?)?.toInt() ?? 0,
    rearMm: (json['b'] as num?)?.toInt() ?? 0,
    sensorLink: json['link'] as bool? ?? false,
    faults: (json['faults'] as num?)?.toInt() ?? 0,
  );

  /// The same state as reported to the backend (GET mobile/car).
  factory fromApi(Map<String, Object?> json, {required bool online}) {
    final state = json['state'] as String? ?? '';
    return CarStatus(
      // OFFLINE: the gateway reports but the drive unit does not answer
      online: online && state != 'OFFLINE',
      state: state == 'OFFLINE' ? '' : state,
      speed: (json['speed'] as num?)?.toInt() ?? 0,
      steering: (json['steer'] as num?)?.toInt() ?? 90,
      frontMm: (json['front'] as num?)?.toInt() ?? 0,
      rightMm: (json['right'] as num?)?.toInt() ?? 0,
      rearMm: (json['rear'] as num?)?.toInt() ?? 0,
      sensorLink: json['link'] as bool? ?? false,
      faults: (json['faults'] as num?)?.toInt() ?? 0,
    );
  }

  final bool online;
  final String state;
  final int speed;
  final int steering;
  final int frontMm;
  final int rightMm;
  final int rearMm;
  final bool sensorLink;

  /// Bit 0 front, bit 1 right, bit 2 rear.
  final int faults;

  bool get pullingOver => const {
    'WARN',
    'CHECK',
    'MOVE',
    'STRAIGHTEN',
    'STOP_IN_LANE',
  }.contains(state);

  String get label => switch (state) {
    'IDLE' => 'Stopped, ready',
    'NORMAL' => 'Driving',
    'WARN' => 'Hazards on, slowing down',
    'CHECK' => 'Checking the roadside',
    'MOVE' => 'Moving to the curb',
    'STRAIGHTEN' => 'Straightening',
    'STOP_IN_LANE' => 'Stopping in lane',
    'PARKED' => 'Parked, braked',
    _ => online ? state : 'Car not answering',
  };
}

/// Settings sent to the gateway. Only one network is used at a time.
sealed class NetworkConfig {
  const new();

  Map<String, String> toJson();
}

class WifiConfig extends NetworkConfig {
  const new({required this.ssid, required this.password});

  final String ssid;
  final String password;

  @override
  Map<String, String> toJson() => {
    'mode': 'wifi',
    'ssid': ssid,
    'password': password,
  };
}

class GsmConfig extends NetworkConfig {
  const new({
    required this.apn,
    this.user = '',
    this.password = '',
    this.pin = '',
  });

  final String apn;
  final String user;
  final String password;
  final String pin;

  @override
  Map<String, String> toJson() => {
    'mode': 'gsm',
    'apn': apn,
    'user': user,
    'password': password,
    'pin': pin,
  };
}

class ForgetNetwork extends NetworkConfig {
  const new();

  @override
  Map<String, String> toJson() => {'mode': 'none'};
}
