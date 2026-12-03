import 'dart:async';

import 'package:driver_health_app/app/router/app_routes.dart';
import 'package:driver_health_app/core/presentation/widgets/content_page.dart';
import 'package:driver_health_app/core/presentation/widgets/inline_message.dart';
import 'package:driver_health_app/core/presentation/widgets/surface_card.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/application/car_controller.dart';
import 'package:driver_health_app/features/car/data/car_ble_client.dart';
import 'package:flutter/material.dart';
import 'package:flutter_blue_plus/flutter_blue_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

/// Finds robot cars nearby over Bluetooth and pairs with one (PIN on the
/// robot).
class PairCarScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<PairCarScreen> createState() => _PairCarScreenState();
}

class _PairCarScreenState extends ConsumerState<PairCarScreen> {
  StreamSubscription<List<ScanResult>>? _scan;
  StreamSubscription<bool>? _scanning;
  List<ScanResult> _results = const [];
  bool _isScanning = false;
  String? _error;
  String? _pairingId;

  CarBleClient get _client => ref.read(carBleClientProvider);

  @override
  void initState() {
    super.initState();
    _scanning = _client.isScanning.listen((s) {
      if (mounted) setState(() => _isScanning = s);
    });
    unawaited(_startScan());
  }

  @override
  void dispose() {
    unawaited(_scan?.cancel());
    unawaited(_scanning?.cancel());
    unawaited(_client.stopScan());
    super.dispose();
  }

  Future<void> _startScan() async {
    await _scan?.cancel();
    setState(() {
      _error = null;
      _results = const [];
    });
    _scan = _client.scan().listen(
      (results) {
        if (mounted) setState(() => _results = results);
      },
      onError: (Object e) {
        if (mounted) {
          setState(
            () => _error = e is CarBleException
                ? e.message
                : 'Bluetooth scan failed.',
          );
        }
      },
    );
  }

  Future<void> _pair(ScanResult result) async {
    await _client.stopScan();
    final id = result.device.remoteId.str;
    setState(() {
      _pairingId = id;
      _error = null;
    });
    final controller = ref.read(carControllerProvider.notifier);
    final ok = await controller.connect(id, name: _name(result));
    if (!mounted) return;
    if (ok) {
      // Straight to the network settings: the next thing to do after pairing.
      context.pushReplacement(AppRoutes.carNetwork);
    } else {
      setState(() {
        _pairingId = null;
        _error = ref.read(carControllerProvider).error;
      });
    }
  }

  static String _name(ScanResult r) {
    final name = r.advertisementData.advName;
    return name.isNotEmpty
        ? name
        : r.device.platformName.isNotEmpty
        ? r.device.platformName
        : 'CabinGuard car';
  }

  static String _signal(int rssi) => rssi > -60
      ? 'Very close'
      : rssi > -75
      ? 'Nearby'
      : 'Far';

  @override
  Widget build(BuildContext context) {
    return ContentPage(
      title: 'Pair my car',
      subtitle:
          'Turn the car on and keep the phone close. When Android asks, '
          'enter the 6-digit PIN written on the robot.',
      onBack: () => context.pop(),
      trailing: _isScanning
          ? const Padding(
              padding: EdgeInsets.all(12),
              child: SizedBox.square(
                dimension: 22,
                child: CircularProgressIndicator(
                  strokeWidth: 2.5,
                  color: AppColors.cyan,
                ),
              ),
            )
          : IconButton(
              tooltip: 'Search again',
              color: AppColors.ice,
              onPressed: _pairingId == null
                  ? () => unawaited(_startScan())
                  : null,
              icon: const Icon(Icons.refresh_rounded),
            ),
      children: [
        if (_error != null) ...[
          InlineMessage(message: _error!),
          const SizedBox(height: 12),
        ],
        if (_results.isEmpty)
          SurfaceCard(
            child: Row(
              children: [
                const Icon(
                  Icons.bluetooth_searching_rounded,
                  color: AppColors.cyan,
                  size: 28,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Text(
                    _isScanning
                        ? 'Looking for cars nearby...'
                        : 'No car found. Check that it is on, '
                              'then search again.',
                    style: const TextStyle(color: AppColors.slate, height: 1.4),
                  ),
                ),
              ],
            ),
          ),
        for (final r in _results) ...[
          SurfaceCard(
            onTap: _pairingId == null ? () => unawaited(_pair(r)) : null,
            highlighted: _pairingId == r.device.remoteId.str,
            child: Row(
              children: [
                const Icon(
                  Icons.directions_car_filled_outlined,
                  color: AppColors.cyan,
                  size: 28,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _name(r),
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      Text(
                        _pairingId == r.device.remoteId.str
                            ? 'Pairing... enter the PIN when asked'
                            : _signal(r.rssi),
                        style: const TextStyle(color: AppColors.slate),
                      ),
                    ],
                  ),
                ),
                if (_pairingId == r.device.remoteId.str)
                  const SizedBox.square(
                    dimension: 22,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.5,
                      color: AppColors.cyan,
                    ),
                  )
                else
                  const Icon(
                    Icons.chevron_right_rounded,
                    color: AppColors.slate,
                  ),
              ],
            ),
          ),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}
