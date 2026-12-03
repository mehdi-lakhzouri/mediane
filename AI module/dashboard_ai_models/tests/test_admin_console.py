"""Administrator sign-in against a local fake of the API's web-console routes."""
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from gateway.admin_console import AdminConsole, ConsoleError


def device(index, driver=True):
    return {'serialNumber': f'CG-{index:03d}', 'label': f'Cabin {index}', 'status': 'ACTIVE',
            'setup': 'NETWORK_PENDING',
            'pairedDriver': {'firstName': f'Driver{index}', 'lastName': 'Test', 'email': f'd{index}@x.test'}
            if driver else None}


class FakeApi(BaseHTTPRequestHandler):
    """CSRF double submit, session cookie, optional authenticator code, paged devices."""
    devices = [device(i, driver=i % 3 != 0) for i in range(1, 151)]
    needs_mfa = False
    expire_once = False
    calls = []

    def log_message(self, *args):
        pass

    def reply(self, status, data=None, meta=None, cookies=()):
        body = json.dumps({'data': data, 'meta': meta or {}, 'error': None if status < 400 else {'code': 'X'}}).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        for cookie in cookies:
            self.send_header('Set-Cookie', cookie)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def cookies(self):
        raw = self.headers.get('Cookie') or ''
        return dict(part.strip().split('=', 1) for part in raw.split(';') if '=' in part)

    def body(self):
        return json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')

    def csrf_ok(self):
        return self.headers.get('X-CSRF-Token') == 'tok' and self.cookies().get('csrf') == 'tok'

    def do_GET(self):
        FakeApi.calls.append(('GET', self.path))
        if self.path == '/api/v1/auth/csrf':
            return self.reply(200, {'csrfToken': 'tok'}, cookies=['csrf=tok; Path=/; HttpOnly'])
        if self.path.startswith('/api/v1/admin/devices'):
            if self.cookies().get('access') != 'ok':
                return self.reply(401)
            if FakeApi.expire_once:
                FakeApi.expire_once = False
                return self.reply(401)
            page = int(self.path.split('page=')[1].split('&')[0])
            items = FakeApi.devices[(page - 1) * 100:page * 100]
            return self.reply(200, items, {'pagination': {'totalItems': len(FakeApi.devices)}})
        self.reply(404)

    def do_POST(self):
        FakeApi.calls.append(('POST', self.path))
        if not self.csrf_ok():
            return self.reply(403)
        body = self.body()
        session = ['access=ok; Path=/; HttpOnly', 'refresh=ok; Path=/api/v1/auth; HttpOnly']
        if self.path == '/api/v1/auth/login':
            if body != {'email': 'admin@x.test', 'password': 'right', 'rememberMe': False}:
                return self.reply(401)
            if FakeApi.needs_mfa:
                return self.reply(200, {'mfaRequired': True, 'mfaToken': 'm1'})
            return self.reply(200, {'mfaRequired': False}, cookies=session)
        if self.path == '/api/v1/auth/mfa/challenge':
            if body != {'mfaToken': 'm1', 'code': '123456'}:
                return self.reply(401)
            return self.reply(200, {}, cookies=session)
        if self.path == '/api/v1/auth/refresh':
            # Like the API: only a signed-in session can be renewed.
            return self.reply(200, {}, cookies=session) if self.cookies().get('refresh') == 'ok' else self.reply(401)
        if self.path == '/api/v1/auth/logout':
            return self.reply(200, {})
        self.reply(404)


class AdminConsoleTests(unittest.TestCase):
    def setUp(self):
        FakeApi.needs_mfa = FakeApi.expire_once = False
        FakeApi.calls = []
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), FakeApi)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.api = f'http://127.0.0.1:{self.server.server_address[1]}/api/v1'

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_lists_every_assigned_unit_across_pages(self):
        console = AdminConsole(self.api)
        self.assertTrue(console.login('admin@x.test', 'right'))
        drivers = console.drivers()
        self.assertEqual(len(drivers), 100)          # 150 units, every third unassigned
        self.assertEqual(drivers[0], {'serial': 'CG-001', 'label': 'Cabin 1', 'driver': 'Driver1 Test',
                                      'email': 'd1@x.test', 'setup': 'NETWORK_PENDING'})
        self.assertIn(('GET', '/api/v1/admin/devices?status=ACTIVE&page=2&pageSize=100'), FakeApi.calls)

    def test_authenticator_code_completes_the_sign_in(self):
        FakeApi.needs_mfa = True
        console = AdminConsole(self.api)
        self.assertFalse(console.login('admin@x.test', 'right'))
        with self.assertRaises(ConsoleError):
            console.drivers()
        console.complete_mfa('123456')
        self.assertTrue(console.drivers())

    def test_wrong_password_is_reported_plainly(self):
        with self.assertRaisesRegex(ConsoleError, 'mot de passe'):
            AdminConsole(self.api).login('admin@x.test', 'wrong')

    def test_expired_session_is_renewed_once(self):
        console = AdminConsole(self.api)
        console.login('admin@x.test', 'right')
        FakeApi.expire_once = True
        self.assertTrue(console.drivers())
        self.assertIn(('POST', '/api/v1/auth/refresh'), FakeApi.calls)

    def test_sign_out_forgets_the_session(self):
        console = AdminConsole(self.api)
        console.login('admin@x.test', 'right')
        console.logout()
        self.assertIsNone(console.email)
        self.assertEqual(len(console.jar), 0)

    def test_plain_http_only_reaches_this_computer(self):
        with self.assertRaises(ValueError):
            AdminConsole('http://api.example.com/api/v1')


if __name__ == '__main__':
    unittest.main()
