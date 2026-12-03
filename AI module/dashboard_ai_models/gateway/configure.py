"""Adds a cabin unit to this dashboard; credentials stay in ignored local storage.

Run it once per unit. Every configured unit appears in the page's driver list,
and the last one configured becomes the active one.
"""
import argparse
import getpass
import os

from .client import DeviceClient
from .units import save_unit, set_active


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--api', required=True, help='HTTPS API base URL, including /api/v1')
    parser.add_argument('--serial', required=True)
    parser.add_argument('--driver', help='Name shown in the driver list; does not change pairing')
    parser.add_argument('--allow-insecure', action='store_true',
                        help='Plain HTTP to a local development API on the LAN (never for a real server)')
    args = parser.parse_args()
    secret = os.environ.get('CABINGUARD_DEVICE_SECRET') or getpass.getpass('Clé secrète du boîtier (saisie masquée) : ')
    client = DeviceClient(args.api, args.serial, secret.strip(), allow_insecure=args.allow_insecure)
    session = client.request('GET', '/device/ai/session')
    if not session.get('paired') or not session.get('associationId'):
        raise SystemExit('Associez d’abord ce boîtier au conducteur dans le backend.')
    config = {'api': client.base, 'serial': args.serial, 'secret': secret.strip(),
              'associationId': session['associationId'], 'driver': args.driver}
    if args.allow_insecure:
        config['allowInsecure'] = True
    set_active(save_unit(config))
    print('Connexion vérifiée et enregistrée localement. Lancez python run.py (ou rechargez la page) '
          'et choisissez le conducteur dans la liste.')


if __name__ == '__main__':
    main()
