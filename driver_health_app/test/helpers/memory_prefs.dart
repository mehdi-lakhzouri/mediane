import 'package:shared_preferences/shared_preferences.dart';

/// The few preferences the app reads, kept in memory.
class MemoryPrefs implements SharedPreferencesAsync {
  final values = <String, String>{};

  @override
  Future<String?> getString(String key) async => values[key];

  @override
  Future<void> setString(String key, String value) async => values[key] = value;

  @override
  Future<void> remove(String key) async => values.remove(key);

  @override
  Object? noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
