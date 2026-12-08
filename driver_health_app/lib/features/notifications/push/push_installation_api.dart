import 'package:dio/dio.dart';
import 'package:driver_health_app/core/network/api_envelope.dart';
import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';

/// `PUT|DELETE /push/installations/current`: the address is bound by the
/// server to the session of the bearer token, never to ids sent here.
class PushInstallationApi {
  const new(this._dio);

  final Dio _dio;

  /// Returns whether the server currently sends push (feature flag).
  Future<bool> register({
    required String identifier,
    required PushIdentifierKind kind,
    String? appVersion,
  }) async {
    final response = await _dio.put<Object?>(
      'push/installations/current',
      data: {
        'identifier': identifier,
        'identifierKind': kind.wire,
        'platform': 'ANDROID',
        'appVersion': ?appVersion,
      },
    );
    return ApiEnvelope.data(response.data)['pushEnabled'] == true;
  }

  Future<void> unregister() async {
    final response = await _dio.delete<Object?>('push/installations/current');
    ApiEnvelope.empty(response.data);
  }
}
