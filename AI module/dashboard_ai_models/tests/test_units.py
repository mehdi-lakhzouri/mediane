"""The local keyring of cabin units behind the page's driver list."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from gateway import units

PROD = {'api': 'https://api.example.com/api/v1', 'serial': 'CG-AI-01', 'secret': 'prod-secret', 'driver': 'Amira'}
LOCAL = {'api': 'http://localhost:4000/api/v1', 'serial': 'CG-LOCAL-01', 'secret': 'local-secret'}


class UnitsTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        root = Path(self.folder.name)
        self.patches = [patch.object(units, 'GATEWAY_DIR', root),
                        patch.object(units, 'UNITS_DIR', root / 'units'),
                        patch.object(units, 'ACTIVE_PATH', root / 'active.json')]
        for item in self.patches:
            item.start()
        self.root = root

    def tearDown(self):
        for item in reversed(self.patches):
            item.stop()
        self.folder.cleanup()

    def write(self, name, config):
        (self.root / name).write_text(json.dumps(config), encoding='utf-8')

    def test_single_unit_files_join_the_list_and_the_old_one_stays_active(self):
        self.write('dashboard.json', PROD)
        self.write('dashboard.local.json', LOCAL)
        self.write('dashboard.prod.json', PROD)          # same unit, listed once
        self.write('dashboard.broken.json', {'api': 'x'})
        listed = units.list_units()
        self.assertEqual(sorted(c['serial'] for c in listed.values()), ['CG-AI-01', 'CG-LOCAL-01'])
        self.assertEqual(units.active_key(listed), units.unit_key(PROD))

    def test_the_chosen_unit_is_remembered(self):
        units.save_unit(PROD)
        key = units.save_unit(LOCAL)
        units.set_active(key)
        self.assertEqual(units.active_key(units.list_units()), key)

    def test_a_forgotten_unit_falls_back_to_another_one(self):
        units.save_unit(PROD)
        units.set_active('gone')
        self.assertEqual(units.active_key(units.list_units()), units.unit_key(PROD))
        self.assertIsNone(units.active_key({}))

    def test_the_page_never_receives_the_secret(self):
        view = units.public(units.unit_key(PROD), PROD)
        self.assertEqual(view['driver'], 'Amira')
        self.assertNotIn('secret', view)
        self.assertNotIn('prod-secret', json.dumps(view))


if __name__ == '__main__':
    unittest.main()
