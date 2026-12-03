"""Administrator sign-in, used only to list the drivers and their cabin units.

The dashboard signs in like the web console (CSRF token, then HttpOnly session
cookies) and reads `GET /admin/devices`. The cookies stay in memory: nothing
is written to disk, and a restart signs out. Unit secrets are never readable
here: the administrator pastes the secret of a unit the first time it is used.
"""
import http.cookiejar
import json
import urllib.error
import urllib.request

from .client import check_transport, tls_context

PAGE_SIZE = 100


class ConsoleError(Exception):
    """A sign-in or listing failure, worded for the page."""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


MESSAGES = {
    401: 'Email, mot de passe ou code incorrect.',
    403: 'Ce compte ne peut pas lire les boîtiers (administrateur actif requis).',
    429: 'Trop de tentatives. Réessayez dans quelques minutes.',
}


class AdminConsole:
    def __init__(self, api_url, *, allow_insecure=False, timeout=10):
        check_transport(api_url, allow_insecure)
        self.base = api_url.rstrip('/')
        self.timeout = timeout
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.jar),
            urllib.request.HTTPSHandler(context=tls_context()))
        self.csrf = None
        self.mfa_token = None
        self.email = None

    def _call(self, method, route, payload=None):
        headers = {'Accept': 'application/json'}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode()
            headers['Content-Type'] = 'application/json'
        if method != 'GET' and self.csrf:
            headers['X-CSRF-Token'] = self.csrf
        request = urllib.request.Request(self.base + route, data=data, headers=headers, method=method)
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                envelope = json.load(response)
        except urllib.error.HTTPError as exc:
            raise ConsoleError(MESSAGES.get(exc.code, f'L’API a répondu {exc.code}.'), exc.code) from exc
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise ConsoleError('API injoignable. Vérifiez l’adresse et la connexion.') from exc
        return envelope.get('data'), (envelope.get('meta') or {})

    def login(self, email, password):
        """True once signed in; False when an authenticator code is needed."""
        self.csrf = self._call('GET', '/auth/csrf')[0]['csrfToken']
        data, _ = self._call('POST', '/auth/login', {'email': email, 'password': password, 'rememberMe': False})
        self.email = email
        if data.get('mfaRequired'):
            self.mfa_token = data['mfaToken']
            return False
        self.mfa_token = None
        return True

    def complete_mfa(self, code):
        if not self.mfa_token:
            raise ConsoleError('Reconnectez-vous.')
        self._call('POST', '/auth/mfa/challenge', {'mfaToken': self.mfa_token, 'code': code})
        self.mfa_token = None

    def drivers(self):
        """Active units assigned to a driver; renews the short-lived session once if needed."""
        try:
            return self._drivers()
        except ConsoleError as exc:
            if exc.status != 401:
                raise
        try:
            self._call('POST', '/auth/refresh')
        except ConsoleError as exc:
            raise ConsoleError('Session expirée. Reconnectez-vous.', 401) from exc
        return self._drivers()

    def _drivers(self):
        devices, page = [], 1
        while True:
            items, meta = self._call('GET', f'/admin/devices?status=ACTIVE&page={page}&pageSize={PAGE_SIZE}')
            devices.extend(items or [])
            total = (meta.get('pagination') or {}).get('totalItems', len(devices))
            if not items or len(devices) >= total:
                break
            page += 1
        drivers = []
        for device in devices:
            person = device.get('pairedDriver')
            if not person:
                continue
            drivers.append({
                'serial': device['serialNumber'], 'label': device.get('label'),
                'driver': f"{person.get('firstName', '')} {person.get('lastName', '')}".strip() or person.get('email'),
                'email': person.get('email'), 'setup': device.get('setup'),
            })
        return sorted(drivers, key=lambda d: (d['driver'] or '').lower())

    def logout(self):
        try:
            self._call('POST', '/auth/logout')
        except ConsoleError:
            pass
        self.jar.clear()
        self.csrf = self.mfa_token = self.email = None
