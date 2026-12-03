import 'package:dio/dio.dart';
import 'package:driver_health_app/core/network/api_envelope.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';

/// The car as the backend sees it: reported by its gateway over WiFi, so it
/// works wherever the phone is (not only next to the car).
class RemoteCarRepository {
  const new(this._dio);

  final Dio _dio;

  Future<RemoteCar> fetch() async {
    final response = await _dio.get<Object?>('mobile/car');
    return RemoteCar.fromJson(ApiEnvelope.data(response.data));
  }
}

class RemoteCar {
  const new({
    required this.paired,
    required this.online,
    this.status,
    this.reportedAt,
    this.pendingCommand,
    this.timeline = const [],
  });

  factory fromJson(Map<String, Object?> json) {
    final online = json['online'] == true;
    final status = json['status'];
    final pending = json['pendingCommand'];
    return RemoteCar(
      paired: json['paired'] == true,
      online: online,
      status: status is Map
          ? CarStatus.fromApi(Map<String, Object?>.from(status), online: online)
          : null,
      reportedAt: DateTime.tryParse(json['reportedAt'] as String? ?? ''),
      pendingCommand: pending is Map ? pending['kind'] as String? : null,
      timeline: [
        for (final e in (json['timeline'] as List?) ?? const [])
          if (e is Map)
            CarTimelineEntry(
              state: e['state'] as String? ?? '',
              text: e['text'] as String? ?? '',
              at:
                  DateTime.tryParse(e['occurredAt'] as String? ?? '') ??
                  DateTime.now(),
            ),
      ],
    );
  }

  /// A cabin unit is paired with this driver.
  final bool paired;

  /// The car reported within the last few seconds.
  final bool online;
  final CarStatus? status;
  final DateTime? reportedAt;

  /// EMERGENCY or RESET, queued and not collected by the car yet.
  final String? pendingCommand;

  /// Newest first.
  final List<CarTimelineEntry> timeline;
}

class CarTimelineEntry {
  const new({required this.state, required this.text, required this.at});

  final String state;
  final String text;
  final DateTime at;
}
