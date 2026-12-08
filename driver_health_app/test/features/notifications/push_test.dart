import 'dart:async';

import 'package:dio/dio.dart';
import 'package:driver_health_app/app/router/app_routes.dart';
import 'package:driver_health_app/core/network/auth_interceptor.dart';
import 'package:driver_health_app/core/session/auth_state.dart';
import 'package:driver_health_app/core/session/mobile_session.dart';
import 'package:driver_health_app/core/session/session_api.dart';
import 'package:driver_health_app/core/session/session_manager.dart';
import 'package:driver_health_app/core/storage/secure_session_store.dart';
import 'package:driver_health_app/features/notifications/data/remote_notifications_repository.dart';
import 'package:driver_health_app/features/notifications/domain/app_notification.dart';
import 'package:driver_health_app/features/notifications/push/local_push_display.dart';
import 'package:driver_health_app/features/notifications/push/push_installation_api.dart';
import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';
import 'package:driver_health_app/features/notifications/push/push_notifications.dart';
import 'package:driver_health_app/features/notifications/push/push_opener.dart';
import 'package:driver_health_app/features/notifications/push/push_payload.dart';
import 'package:driver_health_app/features/notifications/push/push_registrar.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../helpers/fake_backend.dart';

const _reference = '01890a5d-ac96-774b-bcce-b302099a8057';
const _otherReference = '01890a5d-ac96-774b-bcce-b302099a8058';
const _token = 'fake-test-token:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/// The app's authenticated client over the fake backend.
Dio authorizedDio(FakeBackend backend, SessionManager sessions) {
  final dio = fakeDio(backend);
  dio.interceptors.add(AuthInterceptor(sessions, dio));
  return dio;
}

PushPayload _payload([String reference = _reference]) =>
    PushPayload(type: 'SAFETY_UPDATE', reference: reference);

/// FCM stand-in: no Firebase, every stream driven by the test.
class FakePushMessaging implements PushMessagingClient {
  bool permission = true;
  String? identifier = _token;
  int deleted = 0;
  PushEvent? launch;
  final changes = StreamController<String>.broadcast();
  final foreground = StreamController<PushEvent>.broadcast();
  final opened = StreamController<PushEvent>.broadcast();

  @override
  PushIdentifierKind get identifierKind => PushIdentifierKind.registrationToken;

  @override
  Future<bool> requestPermission() async => permission;

  @override
  Future<String?> currentIdentifier() async => identifier;

  @override
  Stream<String> get identifierChanges => changes.stream;

  @override
  Future<void> deleteIdentifier() async {
    deleted++;
    identifier = 'fake-test-token:rotated-BBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  }

  @override
  Stream<PushEvent> get foregroundMessages => foreground.stream;

  @override
  Stream<PushEvent> get openedMessages => opened.stream;

  @override
  Future<PushEvent?> initialMessage() async => launch;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('PushPayload', () {
    test('accepts only the v1 contract', () {
      expect(
        PushPayload.tryParse({
          'v': '1',
          'type': 'SAFETY_UPDATE',
          'reference': _reference.toUpperCase(),
        }),
        _payload(),
      );
      for (final data in <Map<String, Object?>>[
        {},
        {'v': '2', 'type': 'SAFETY_UPDATE', 'reference': _reference},
        {'v': '1', 'type': 'INCIDENT_DETAILS', 'reference': _reference},
        {'v': '1', 'type': 'SAFETY_UPDATE', 'reference': '../admin'},
        {'v': '1', 'type': 'SAFETY_UPDATE', 'reference': 'https://evil.test'},
        {'v': '1', 'type': 'SAFETY_UPDATE'},
      ]) {
        expect(PushPayload.tryParse(data), isNull, reason: '$data');
      }
    });

    test('remembers references to act on each once, within a bound', () {
      final recent = RecentReferences(capacity: 2);
      expect(recent.add('a'), isTrue);
      expect(recent.add('a'), isFalse);
      recent
        ..add('b')
        ..add('c');
      expect(recent.add('a'), isTrue, reason: 'oldest one forgotten');
    });

    test('round-trips through a local notification payload', () {
      final encoded = LocalPushDisplay.encode(_payload());
      expect(encoded, isNot(contains('Karim')));
      expect(LocalPushDisplay.decode(encoded), _payload());
      expect(LocalPushDisplay.decode('1|SAFETY_UPDATE|/home'), isNull);
      expect(LocalPushDisplay.decode(null), isNull);
    });
  });

  group('PushOpener', () {
    late bool ready;
    late List<(String, bool)> navigations;
    late Map<String, AppNotification> server;
    late List<String> fetched;
    late PushOpener opener;

    AppNotification notification(String id, String? link) => AppNotification(
      id: id,
      category: NotificationCategory.safety,
      type: 'OWN_ALERT_ESCALATED',
      title: 'Help was called',
      body: 'Body',
      link: link,
      createdAt: DateTime(2026),
    );

    setUp(() {
      ready = false;
      navigations = [];
      fetched = [];
      server = {};
      opener = PushOpener(
        fetch: (id) async {
          fetched.add(id);
          final found = server[id];
          if (found == null) throw StateError('404');
          return found;
        },
        markRead: (_) async {},
        isReady: () => ready,
        navigate: (location, {required replace}) =>
            navigations.add((location, replace)),
      );
    });

    test('waits for sign-in and unlock before resolving anything', () async {
      server[_reference] = notification(_reference, '/incidents/i-1');
      opener.open(_payload());
      await pumpEventQueue();
      expect(fetched, isEmpty);

      ready = true;
      await opener.retry();
      expect(fetched, [_reference]);
      expect(navigations, [('/incidents/i-1', false)]);
    });

    test('switches tab for tab destinations', () async {
      ready = true;
      server[_reference] = notification(_reference, AppRoutes.family);
      opener.open(_payload());
      await pumpEventQueue();
      expect(navigations, [(AppRoutes.family, true)]);
    });

    test("opens only the center for another account's push", () async {
      ready = true;
      opener.open(_payload(_otherReference)); // server answers 404
      await pumpEventQueue();
      expect(navigations, [(AppRoutes.notifications, false)]);
    });

    test('never follows a web address', () async {
      ready = true;
      server[_reference] = notification(_reference, 'https://evil.test/x');
      opener.open(_payload());
      await pumpEventQueue();
      expect(navigations, [(AppRoutes.notifications, false)]);
      expect(PushOpener.safeLink('//evil.test'), isNull);
      expect(PushOpener.safeLink('/incidents/1'), '/incidents/1');
    });

    test('opens a duplicate tap once', () async {
      ready = true;
      server[_reference] = notification(_reference, '/car');
      opener
        ..open(_payload())
        ..open(_payload());
      await pumpEventQueue();
      expect(fetched, hasLength(1));
    });

    test('forgets a waiting push when the session ends', () async {
      server[_reference] = notification(_reference, '/car');
      opener
        ..open(_payload())
        ..reset();
      ready = true;
      await opener.retry();
      expect(fetched, isEmpty);
    });
  });

  group('PushRegistrar and PushNotifications', () {
    late FakeBackend backend;
    late SessionManager sessions;
    late FakePushMessaging messaging;
    late PushNotifications push;
    late int received;

    List<Map<String, Object?>> registrations() => [
      for (final r in backend.requestsTo('PUT', 'push/installations/current'))
        bodyOf(r),
    ];

    Future<void> signIn({String accountState = 'ACTIVE'}) async {
      await sessions.start(
        MobileSession.fromJson(sessionJson(accountState: accountState)),
        persist: false,
      );
      await pumpEventQueue();
    }

    setUp(() async {
      FlutterSecureStorage.setMockInitialValues({});
      backend = FakeBackend()
        ..on(
          'PUT',
          'push/installations/current',
          (_) => FakeResponse.ok({
            'installationId': 'i-1',
            'outcome': 'created',
            'pushEnabled': true,
          }),
        )
        ..on(
          'DELETE',
          'push/installations/current',
          (_) => FakeResponse.ok(null),
        )
        ..on('POST', 'auth/mobile/logout', (_) => FakeResponse.ok(null))
        ..on(
          'GET',
          'notifications/$_reference',
          (_) => FakeResponse.ok({
            'id': _reference,
            'category': 'SAFETY',
            'type': 'OWN_ALERT_ESCALATED',
            'title': 'Help was called',
            'body': 'Body',
            'link': '/home',
            'critical': false,
            'readAt': null,
            'createdAt': DateTime(2026).toIso8601String(),
          }),
        );
      sessions = SessionManager(
        api: SessionApi(fakeDio(backend)),
        store: const SecureSessionStore(FlutterSecureStorage()),
      );
      messaging = FakePushMessaging();
      received = 0;
      final repository = RemoteNotificationsRepository(
        authorizedDio(backend, sessions),
      );
      push = PushNotifications(
        sessions: sessions,
        messaging: messaging,
        display: null,
        registrar: PushRegistrar(
          messaging: messaging,
          api: PushInstallationApi(authorizedDio(backend, sessions)),
          appVersion: '1.3.0+4',
        ),
        opener: PushOpener(
          fetch: repository.get,
          markRead: (_) async {},
          isReady: () => sessions.state is AuthSignedIn,
          navigate: (location, {required replace}) {},
        ),
        onReceived: () => received++,
      );
      await push.start();
    });

    tearDown(() async {
      await push.dispose();
      sessions.dispose();
    });

    test('registers once signed in with an active account', () async {
      await signIn();
      expect(registrations(), [
        {
          'identifier': _token,
          'identifierKind': 'REGISTRATION_TOKEN',
          'platform': 'ANDROID',
          'appVersion': '1.3.0+4',
        },
      ]);
    });

    test('waits for onboarding to finish before registering', () async {
      await signIn(accountState: 'PROFILE_SETUP_REQUIRED');
      expect(registrations(), isEmpty);
    });

    test('does not register when notifications are refused', () async {
      messaging.permission = false;
      await signIn();
      expect(registrations(), isEmpty);
    });

    test(
      'registers again for a new session and for a rotated address',
      () async {
        await signIn();
        await signIn(); // e.g. after a password change: new server session
        messaging.changes.add('fake-test-token:refreshed-CCCCCCCCCCCCCCCCCCCC');
        await pumpEventQueue();
        expect(registrations().map((b) => b['identifier']), [
          _token,
          _token,
          'fake-test-token:refreshed-CCCCCCCCCCCCCCCCCCCC',
        ]);
      },
    );

    test(
      'withdraws on sign-out, then drops the address on the phone',
      () async {
        await signIn();
        await sessions.signOut();
        await pumpEventQueue();

        final deletes = backend.requestsTo(
          'DELETE',
          'push/installations/current',
        );
        expect(deletes, hasLength(1));
        // Withdrawn with the session's own token, before logout revoked it.
        expect(deletes.single.headers['Authorization'], isNotNull);
        expect(messaging.deleted, 1);
      },
    );

    test('gives the next account a fresh address (account switch)', () async {
      await signIn();
      await sessions.endSession(); // revoked elsewhere, no DELETE possible
      await pumpEventQueue();
      await signIn();
      expect(registrations().map((b) => b['identifier']).toSet(), hasLength(2));
    });

    test('a foreground push refreshes data once per reference', () async {
      await signIn();
      final event = PushEvent(payload: _payload(), title: 'Mediane');
      messaging.foreground
        ..add(event)
        ..add(event);
      await pumpEventQueue();
      expect(received, 2, reason: 'data refresh is cheap and idempotent');
    });

    test('opens a push that launched the app, once signed in', () async {
      await push.dispose();
      messaging = FakePushMessaging()..launch = PushEvent(payload: _payload());
      final navigations = <String>[];
      final repository = RemoteNotificationsRepository(
        authorizedDio(backend, sessions),
      );
      push = PushNotifications(
        sessions: sessions,
        messaging: messaging,
        display: null,
        registrar: PushRegistrar(
          messaging: messaging,
          api: PushInstallationApi(fakeDio(backend)),
        ),
        opener: PushOpener(
          fetch: repository.get,
          markRead: (_) async {},
          isReady: () => sessions.state is AuthSignedIn,
          navigate: (location, {required replace}) => navigations.add(location),
        ),
        onReceived: () {},
      );
      await push.start();
      expect(navigations, isEmpty, reason: 'nobody signed in yet');

      await signIn();
      await pumpEventQueue();
      expect(navigations, ['/home']);
    });
  });
}
