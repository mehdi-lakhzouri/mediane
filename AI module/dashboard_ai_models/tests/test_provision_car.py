"""The car key sent to the gateway ECU: derived from the unit's secret, never the secret itself."""
import base64
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from gateway.provision_car import car_key

UNIT_SECRET = bytes([5]) * 32
# Same vector as backend/src/modules/devices/application/device-authenticator.spec.ts.
EXPECTED = "YoJ-HEA4RhHwcp67cWm1l9kmPWlBaZBW7WZHDQoz2o4"


class CarKeyTest(unittest.TestCase):
    def test_matches_the_backend_derivation(self):
        self.assertEqual(car_key(UNIT_SECRET), EXPECTED)

    def test_is_32_bytes_and_not_the_unit_secret(self):
        key = base64.urlsafe_b64decode(EXPECTED + "=")
        self.assertEqual(len(key), 32)
        self.assertNotEqual(key, UNIT_SECRET)
        self.assertNotEqual(car_key(bytes([9]) * 32), EXPECTED)


if __name__ == "__main__":
    unittest.main()
