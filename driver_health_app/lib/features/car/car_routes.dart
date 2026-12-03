import 'package:driver_health_app/app/router/app_routes.dart';
import 'package:driver_health_app/features/car/presentation/screens/car_network_screen.dart';
import 'package:driver_health_app/features/car/presentation/screens/car_screen.dart';
import 'package:driver_health_app/features/car/presentation/screens/pair_car_screen.dart';
import 'package:go_router/go_router.dart';

final List<RouteBase> carRoutes = [
  GoRoute(
    path: AppRoutes.car,
    name: 'car',
    builder: (context, state) => const CarScreen(),
  ),
  GoRoute(
    path: AppRoutes.carPair,
    name: 'carPair',
    builder: (context, state) => const PairCarScreen(),
  ),
  GoRoute(
    path: AppRoutes.carNetwork,
    name: 'carNetwork',
    builder: (context, state) =>
        CarNetworkScreen(setup: state.uri.queryParameters['setup'] == '1'),
  ),
];
