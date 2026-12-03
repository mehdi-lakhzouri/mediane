import 'dart:async';

import 'package:driver_health_app/core/network/network_providers.dart';
import 'package:driver_health_app/core/state/polling.dart';
import 'package:driver_health_app/features/car/data/remote_car_repository.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

final remoteCarRepositoryProvider = Provider<RemoteCarRepository>(
  (ref) => RemoteCarRepository(ref.watch(dioProvider)),
);

/// While the car screen is open the state refreshes every 2 s: the car
/// reports about once a second, so an emergency pull-over shows up live.
const remoteCarPollInterval = Duration(seconds: 2);
const remoteCarRetryInterval = Duration(seconds: 5);

/// The car through the backend (works away from the car). Read only.
final FutureProvider<RemoteCar> remoteCarProvider = FutureProvider.autoDispose((
  ref,
) async {
  final polling = ref.watch(pollingEnabledProvider);
  Timer? poll;
  ref.onDispose(() => poll?.cancel());
  void scheduleRefresh(Duration after) {
    if (polling) poll = Timer(after, ref.invalidateSelf);
  }

  try {
    final car = await ref.watch(remoteCarRepositoryProvider).fetch();
    // Nothing paired: no need to ask again so often.
    scheduleRefresh(
      car.paired ? remoteCarPollInterval : remoteCarRetryInterval,
    );
    return car;
  } on Object {
    scheduleRefresh(remoteCarRetryInterval);
    rethrow;
  }
});
