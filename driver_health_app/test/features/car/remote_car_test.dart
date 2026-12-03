import 'package:driver_health_app/features/car/data/remote_car_repository.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('reads the live car state, pending command and timeline', () {
    final car = RemoteCar.fromJson({
      'paired': true,
      'online': true,
      'reportedAt': '2026-12-02T10:00:04.000Z',
      'status': {
        'state': 'MOVE',
        'speed': 35,
        'steer': 60,
        'front': 1500,
        'right': 180,
        'rear': 2000,
        'link': true,
        'faults': 0,
      },
      'pendingCommand': {'id': 'c1', 'kind': 'EMERGENCY', 'cause': 'Cardiac'},
      'timeline': [
        {
          'state': 'WARN',
          'text': 'Emergency: hazards on, slowing down',
          'occurredAt': '2026-12-02T10:00:02.000Z',
        },
      ],
    });

    expect(car.paired, isTrue);
    expect(car.status!.pullingOver, isTrue);
    expect(car.status!.rightMm, 180);
    expect(car.status!.steering, 60);
    expect(car.pendingCommand, 'EMERGENCY');
    expect(car.timeline.single.text, startsWith('Emergency'));
  });

  test('a drive unit that does not answer reads as offline', () {
    final car = RemoteCar.fromJson({
      'paired': true,
      'online': true,
      'status': {
        'state': 'OFFLINE',
        'speed': 0,
        'steer': 90,
        'front': 2000,
        'right': 2000,
        'rear': 2000,
        'link': false,
        'faults': 0,
      },
      'timeline': <Object?>[],
    });
    expect(car.status!.online, isFalse);
    expect(car.status!.label, 'Car not answering');
  });

  test('no cabin unit paired', () {
    final car = RemoteCar.fromJson({
      'paired': false,
      'online': false,
      'status': null,
      'reportedAt': null,
      'pendingCommand': null,
      'timeline': <Object?>[],
    });
    expect(car.paired, isFalse);
    expect(car.status, isNull);
  });

  test('reads the setup step and the assigned unit', () {
    final car = RemoteCar.fromJson({
      'paired': true,
      'online': false,
      'setup': 'NETWORK_PENDING',
      'unit': {'serialNumber': 'CG-012', 'label': 'Amira car'},
      'connectedAt': null,
      'timeline': <Object?>[],
    });
    expect(car.setup, CarSetup.networkPending);
    expect(car.unitSerial, 'CG-012');
    expect(car.unitLabel, 'Amira car');
    expect(car.connectedAt, isNull);
  });

  test('derives the step from servers that do not send it', () {
    CarSetup setupOf(Map<String, Object?> json) =>
        RemoteCar.fromJson({'online': false, ...json}).setup;
    expect(setupOf({'paired': false}), CarSetup.unassigned);
    expect(setupOf({'paired': true}), CarSetup.networkPending);
    expect(
      setupOf({'paired': true, 'reportedAt': '2026-12-02T10:00:04.000Z'}),
      CarSetup.connected,
    );
  });

  test('reads the serial the car gives over Bluetooth', () {
    expect(CarInfo.fromJson({'serial': 'CG-012'}).serial, 'CG-012');
    expect(CarInfo.fromJson({'fw': '1.0.0'}).serial, isEmpty);
  });
}
