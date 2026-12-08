import 'package:flutter/foundation.dart' show immutable;

/// The data a Mediane push carries (contract `v1`, see the backend's
/// push-message.ts): a category and the opaque id of a notification-center
/// entry. Never content: the app reads that from the API, signed in.
@immutable
class PushPayload {
  const new({required this.type, required this.reference});

  static const _types = {
    'SAFETY_UPDATE',
    'FAMILY_UPDATE',
    'SECURITY_UPDATE',
    'ACCOUNT_UPDATE',
  };

  static final _uuid = RegExp(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  );

  /// Returns `null` for anything that is not a well-formed Mediane push, so
  /// a malformed or foreign message can never drive navigation.
  static PushPayload? tryParse(Map<String, Object?> data) {
    final version = data['v'];
    final type = data['type'];
    final reference = data['reference'];
    if (version != '1' || type is! String || reference is! String) {
      return null;
    }
    if (!_types.contains(type)) return null;
    final normalized = reference.toLowerCase();
    if (!_uuid.hasMatch(normalized)) return null;
    return PushPayload(type: type, reference: normalized);
  }

  final String type;

  /// Notification id, resolved through `GET /notifications/{id}`.
  final String reference;

  bool get isSafety => type == 'SAFETY_UPDATE';

  @override
  bool operator ==(Object other) =>
      other is PushPayload &&
      other.type == type &&
      other.reference == reference;

  @override
  int get hashCode => Object.hash(type, reference);
}

/// Remembers the last references seen so the same push, delivered twice or
/// both shown and tapped, is acted on once. In memory, bounded.
class RecentReferences {
  new({this.capacity = 64});

  final int capacity;
  final _seen = <String>{};

  /// `true` the first time [reference] is seen, `false` afterwards.
  bool add(String reference) {
    if (_seen.contains(reference)) return false;
    _seen.add(reference);
    if (_seen.length > capacity) _seen.remove(_seen.first);
    return true;
  }

  void clear() => _seen.clear();
}
