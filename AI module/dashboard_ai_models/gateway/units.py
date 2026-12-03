"""Local keyring of the cabin units this dashboard may publish for.

Each unit is one file in `.gateway/units/` (api, serial, secret, association,
driver label), written by `python -m gateway.configure`. The page picks the
active one; `.gateway/active.json` remembers it across restarts. Secrets never
leave this computer and are never sent to the browser.
"""
import hashlib
import json
import os
from pathlib import Path

from .replay import ROOT

GATEWAY_DIR = ROOT / '.gateway'
UNITS_DIR = GATEWAY_DIR / 'units'
ACTIVE_PATH = GATEWAY_DIR / 'active.json'
# Last API the administrator signed in to (an address, nothing secret).
CONSOLE_PATH = GATEWAY_DIR / 'console.json'
# Single-unit files written before the keyring; imported once, left untouched.
LEGACY_GLOB = 'dashboard*.json'


def unit_key(config):
    """Stable id of a unit on one API; also names its outbox database."""
    return hashlib.sha256((config['api'].rstrip('/') + ':' + config['serial']).encode()).hexdigest()[:16]


def complete(config):
    return isinstance(config, dict) and all(isinstance(config.get(k), str) and config[k] for k in ('api', 'serial', 'secret'))


def write_private(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Create with private permissions on platforms that support them.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as handle:
        json.dump(data, handle, indent=2)


def save_unit(config):
    key = unit_key(config)
    write_private(UNITS_DIR / f'{key}.json', config)
    return key


def import_legacy():
    """Adds the single-unit files of older versions to the keyring."""
    for path in sorted(GATEWAY_DIR.glob(LEGACY_GLOB)):
        try:
            config = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if complete(config) and not (UNITS_DIR / f'{unit_key(config)}.json').exists():
            save_unit(config)


def list_units():
    """Every configured unit, keyed by `unit_key`, legacy files included."""
    import_legacy()
    units = {}
    for path in sorted(UNITS_DIR.glob('*.json')):
        try:
            config = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if complete(config):
            units[unit_key(config)] = config
    return units


def active_key(units):
    try:
        key = json.loads(ACTIVE_PATH.read_text(encoding='utf-8')).get('unit')
    except (OSError, ValueError, AttributeError):
        key = None
    if key in units:
        return key
    # Before the keyring, dashboard.json was the active unit.
    legacy = GATEWAY_DIR / 'dashboard.json'
    try:
        config = json.loads(legacy.read_text(encoding='utf-8'))
        if complete(config) and unit_key(config) in units:
            return unit_key(config)
    except (OSError, ValueError):
        pass
    return next(iter(units), None)


def set_active(key):
    write_private(ACTIVE_PATH, {'unit': key})


def public(key, config):
    """What the page may see: never the secret."""
    return {'key': key, 'api': config['api'], 'serial': config['serial'], 'driver': config.get('driver')}


def console_api():
    try:
        api = json.loads(CONSOLE_PATH.read_text(encoding='utf-8')).get('api')
    except (OSError, ValueError, AttributeError):
        return None
    return api if isinstance(api, str) else None


def remember_console_api(api):
    write_private(CONSOLE_PATH, {'api': api})
