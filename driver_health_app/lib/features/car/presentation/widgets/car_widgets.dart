import 'package:driver_health_app/core/presentation/widgets/surface_card.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/application/car_controller.dart';
import 'package:driver_health_app/features/car/data/remote_car_repository.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:driver_health_app/features/car/presentation/screens/car_screen.dart';
import 'package:flutter/material.dart';

const _title = TextStyle(
  color: Colors.white,
  fontSize: 17,
  fontWeight: FontWeight.w800,
);
const _muted = TextStyle(color: AppColors.slate, fontSize: 13.5, height: 1.35);

class _Dot extends StatelessWidget {
  const new(this.color);

  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    width: 10,
    height: 10,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

/// Bluetooth link with the car.
class LinkCard extends StatelessWidget {
  const new({
    required this.link,
    required this.name,
    required this.onReconnect,
    this.firmware,
    super.key,
  });

  final CarLink link;
  final String name;
  final String? firmware;
  final VoidCallback onReconnect;

  @override
  Widget build(BuildContext context) {
    final (color, text) = switch (link) {
      CarLink.connected => (AppColors.mint, 'Connected over Bluetooth'),
      CarLink.connecting => (AppColors.cyan, 'Connecting...'),
      CarLink.none ||
      CarLink.disconnected => (AppColors.coral, 'Not connected'),
    };
    return SurfaceCard(
      child: Row(
        children: [
          const Icon(Icons.bluetooth_rounded, color: AppColors.cyan, size: 28),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, style: _title),
                const SizedBox(height: 4),
                Row(
                  children: [
                    _Dot(color),
                    const SizedBox(width: 6),
                    Flexible(child: Text(text, style: _muted)),
                  ],
                ),
                if (firmware != null && link == CarLink.connected)
                  Text('Firmware $firmware', style: _muted),
              ],
            ),
          ),
          if (link == CarLink.connecting)
            const SizedBox.square(
              dimension: 22,
              child: CircularProgressIndicator(
                strokeWidth: 2.5,
                color: AppColors.cyan,
              ),
            )
          else if (link != CarLink.connected)
            TextButton(onPressed: onReconnect, child: const Text('Connect')),
        ],
      ),
    );
  }
}

/// Live car state and the 3 ultrasonic distances.
class CarStatusCard extends StatelessWidget {
  const new({required this.status, super.key});

  final CarStatus? status;

  @override
  Widget build(BuildContext context) {
    final s = status;
    final color = s == null || !s.online
        ? AppColors.slate
        : s.state == 'PARKED' || s.state == 'STOP_IN_LANE'
        ? AppColors.coral
        : s.pullingOver
        ? const Color(0xFFFAB219)
        : AppColors.mint;
    return SurfaceCard(
      highlighted: s?.pullingOver ?? false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('CAR', style: _muted),
          const SizedBox(height: 4),
          Row(
            children: [
              _Dot(color),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  s == null ? 'Waiting for the car...' : s.label,
                  style: TextStyle(
                    color: color,
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
            ],
          ),
          if (s != null && s.online) ...[
            const SizedBox(height: 14),
            Row(
              children: [
                _Metric(label: 'Speed', value: '${s.speed} %'),
                _Metric(label: 'Steering', value: '${s.steering}°'),
                _Metric(
                  label: 'Sensors',
                  value: s.sensorLink && s.faults == 0 ? 'OK' : 'Fault',
                ),
              ],
            ),
            const SizedBox(height: 14),
            const Text('DISTANCES', style: _muted),
            const SizedBox(height: 6),
            Row(
              children: [
                _Metric(
                  label: 'Front',
                  value: _cm(s.frontMm),
                  fault: s.faults & 1 != 0,
                ),
                _Metric(
                  label: 'Right',
                  value: _cm(s.rightMm),
                  fault: s.faults & 2 != 0,
                ),
                _Metric(
                  label: 'Rear',
                  value: _cm(s.rearMm),
                  fault: s.faults & 4 != 0,
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  static String _cm(int mm) =>
      mm >= 2000 ? '> 200 cm' : '${(mm / 10).round()} cm';
}

class _Metric extends StatelessWidget {
  const new({required this.label, required this.value, this.fault = false});

  final String label;
  final String value;
  final bool fault;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: _muted),
        Text(
          fault ? 'fault' : value,
          style: TextStyle(
            color: fault ? AppColors.coral : Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
            fontFeatures: const [FontFeature.tabularFigures()],
          ),
        ),
      ],
    ),
  );
}

/// The network the car uses to reach the server.
class NetworkCard extends StatelessWidget {
  const new({required this.status, this.onEdit, super.key});

  final NetworkStatus? status;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final s = status;
    final color = switch (s?.state) {
      NetworkState.connected => AppColors.mint,
      NetworkState.connecting => AppColors.cyan,
      NetworkState.unsupported => const Color(0xFFFAB219),
      NetworkState.failed ||
      NetworkState.refused ||
      NetworkState.error => AppColors.coral,
      _ => AppColors.slate,
    };
    final icon = s?.mode == NetworkMode.gsm
        ? Icons.sim_card_outlined
        : Icons.wifi_rounded;
    return SurfaceCard(
      onTap: onEdit,
      child: Row(
        children: [
          Icon(icon, color: AppColors.cyan, size: 28),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('NETWORK', style: _muted),
                const SizedBox(height: 2),
                Row(
                  children: [
                    _Dot(color),
                    const SizedBox(width: 6),
                    Flexible(child: Text(networkLabel(s), style: _title)),
                  ],
                ),
                if (s != null && s.detail.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(s.detail, style: _muted),
                ],
              ],
            ),
          ),
          if (onEdit != null)
            const Icon(Icons.chevron_right_rounded, color: AppColors.slate),
        ],
      ),
    );
  }
}

/// The car as reported to the backend over WiFi: works away from the car.
class RemoteLinkCard extends StatelessWidget {
  const new({required this.car, super.key});

  final RemoteCar car;

  @override
  Widget build(BuildContext context) {
    final at = car.reportedAt;
    final (color, text) = car.online
        ? (AppColors.mint, 'Live through the internet')
        : (
            AppColors.slate,
            at == null
                ? 'The car has not reported yet. Set up its WiFi below.'
                : 'Last report ${_ago(at)}',
          );
    return SurfaceCard(
      child: Row(
        children: [
          const Icon(Icons.cloud_outlined, color: AppColors.cyan, size: 28),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Through Mediane', style: _title),
                const SizedBox(height: 4),
                Row(
                  children: [
                    _Dot(color),
                    const SizedBox(width: 6),
                    Flexible(child: Text(text, style: _muted)),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  static String _ago(DateTime at) {
    final d = DateTime.now().difference(at);
    if (d.inSeconds < 60) return '${d.inSeconds.clamp(0, 59)} s ago';
    if (d.inMinutes < 60) return '${d.inMinutes} min ago';
    if (d.inHours < 24) return '${d.inHours} h ago';
    return '${d.inDays} d ago';
  }
}

/// A command from the cabin unit on its way to the car.
class PendingCommandBanner extends StatelessWidget {
  const new({required this.kind, super.key});

  final String kind;

  @override
  Widget build(BuildContext context) => SurfaceCard(
    highlighted: true,
    child: Row(
      children: [
        Icon(
          kind == 'EMERGENCY'
              ? Icons.warning_amber_rounded
              : Icons.restart_alt_rounded,
          color: kind == 'EMERGENCY' ? AppColors.coral : AppColors.cyan,
          size: 26,
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            kind == 'EMERGENCY'
                ? 'Emergency sent: the car is about to pull over.'
                : 'Reset sent to the car.',
            style: _title,
          ),
        ),
      ],
    ),
  );
}

/// What happened in the car, newest first.
class CarTimelineCard extends StatelessWidget {
  const new({required this.entries, super.key});

  final List<CarTimelineEntry> entries;

  @override
  Widget build(BuildContext context) => SurfaceCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text('WHAT HAPPENED', style: _muted),
        const SizedBox(height: 8),
        if (entries.isEmpty)
          const Text('Nothing yet.', style: _muted)
        else
          for (final e in entries.take(8))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 64,
                    child: Text(
                      _time(e.at),
                      style: const TextStyle(
                        color: AppColors.slate,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                  ),
                  Expanded(
                    child: Text(
                      e.text,
                      style: TextStyle(
                        color: _emergency(e) ? AppColors.coral : Colors.white,
                        height: 1.35,
                      ),
                    ),
                  ),
                ],
              ),
            ),
      ],
    ),
  );

  static bool _emergency(CarTimelineEntry e) =>
      e.text.startsWith('Emergency') ||
      const {'WARN', 'STOP_IN_LANE'}.contains(e.state);

  static String _time(DateTime at) {
    final t = at.toLocal();
    String two(int v) => v.toString().padLeft(2, '0');
    return '${two(t.hour)}:${two(t.minute)}:${two(t.second)}';
  }
}
