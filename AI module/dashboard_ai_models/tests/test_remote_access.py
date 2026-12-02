"""The web dashboard's access to the live WebSocket: API tickets, origins, the proxy marker."""
import asyncio
import base64
import hashlib
import hmac
import json
import unittest
import uuid

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from server import remote_access
from server.remote_access import TicketError, TicketVerifier
from test_dashboard_play import DashboardServerCase

SECRET = 'test-ticket-secret-of-at-least-32-characters'
ORIGIN = 'https://mediane.example'
NOW = 1_800_000_000


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def ticket(secret=SECRET, **claims):
    """The format the API issues (backend/src/modules/ai-dashboard/application/ai-dashboard-ticket.service.ts)."""
    payload = {'aud': 'mediane-ai-dashboard', 'sub': 'visitor-1', 'jti': str(uuid.uuid4()),
               'iat': NOW, 'exp': NOW + 60, **claims}
    signed = f'v1.{b64(json.dumps(payload).encode())}'
    signature = hmac.new(secret.encode(), signed.encode(), hashlib.sha256).digest()
    return f'{signed}.{b64(signature)}'


class TicketVerifierTests(unittest.TestCase):
    def setUp(self):
        self.verifier = TicketVerifier(SECRET.encode(), clock=lambda: NOW + 10)

    def test_accepts_a_valid_ticket_once(self):
        t = ticket()
        self.assertEqual(self.verifier.verify(t)['sub'], 'visitor-1')
        with self.assertRaisesRegex(TicketError, 'already used'):
            self.verifier.verify(t)

    def test_refuses_forged_expired_and_foreign_tickets(self):
        refused = {
            'other secret': ticket(secret='another-secret-of-at-least-32-characters!'),
            'expired': ticket(iat=NOW - 70, exp=NOW - 10),
            'too long-lived': ticket(exp=NOW + 3600),
            'issued in the future': ticket(iat=NOW + 60, exp=NOW + 120),
            'other audience': ticket(aud='mediane-mobile'),
            'no subject': ticket(sub=''),
            'not a ticket': 'v1.abc',
            'empty': '',
            'not a string': None,
            'oversized': 'v1.' + 'a' * 2000 + '.b',
        }
        for name, value in refused.items():
            with self.subTest(name), self.assertRaises(TicketError):
                self.verifier.verify(value)

    def test_tampered_payload_is_refused(self):
        version, payload, signature = ticket().split('.')
        claims = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))
        claims['sub'] = 'someone-else'
        with self.assertRaisesRegex(TicketError, 'signature'):
            self.verifier.verify(f'{version}.{b64(json.dumps(claims).encode())}.{signature}')


class ConfigurationTests(unittest.TestCase):
    def test_unconfigured_means_no_remote_access(self):
        self.assertIsNone(remote_access.from_env({}))

    def test_half_or_weak_configuration_refuses_to_start(self):
        for environ in ({'MEDIANE_AI_TICKET_SECRET': SECRET},
                        {'MEDIANE_AI_ALLOWED_ORIGINS': ORIGIN},
                        {'MEDIANE_AI_TICKET_SECRET': 'short', 'MEDIANE_AI_ALLOWED_ORIGINS': ORIGIN},
                        {'MEDIANE_AI_TICKET_SECRET': SECRET, 'MEDIANE_AI_ALLOWED_ORIGINS': 'http://evil.example'}):
            with self.subTest(environ), self.assertRaises(RuntimeError):
                remote_access.from_env(environ)

    def test_origins_are_normalised(self):
        access = remote_access.from_env({'MEDIANE_AI_TICKET_SECRET': SECRET,
                                         'MEDIANE_AI_ALLOWED_ORIGINS': f' {ORIGIN}/ , http://localhost:3000'})
        self.assertTrue(access.allows_origin(ORIGIN))
        self.assertTrue(access.allows_origin('http://localhost:3000'))
        self.assertFalse(access.allows_origin('https://evil.example'))
        self.assertFalse(access.allows_origin(None))


class RemoteWebSocketTests(DashboardServerCase):
    environ = {'MEDIANE_AI_TICKET_SECRET': SECRET, 'MEDIANE_AI_ALLOWED_ORIGINS': ORIGIN,
               'MEDIANE_AI_MAX_REMOTE_CLIENTS': '2'}
    edge = {'X-Mediane-Edge': '1'}

    def live_ticket(self, **claims):
        import time
        now = int(time.time())
        return ticket(iat=now, exp=now + 60, **claims)

    def open(self, origin=ORIGIN, headers=None):
        return connect(f'ws://{self.address}/ws', origin=origin,
                       additional_headers=self.edge if headers is None else headers)

    async def next_scenario(self, ws, timeout=5):
        async def scenario_started():
            while True:
                message = json.loads(await ws.recv())
                if message['type'] == 'scenario':
                    return message
        return await asyncio.wait_for(scenario_started(), timeout)

    async def test_viewer_with_a_ticket_sees_and_controls_the_demo(self):
        async with self.open() as ws:
            await ws.send(json.dumps({'cmd': 'auth', 'ticket': self.live_ticket()}))
            self.assertEqual(json.loads(await ws.recv())['type'], 'hello')
            gateway = json.loads(await ws.recv())
            self.assertEqual(gateway['type'], 'gateway')
            # The page is public: no API address, unit serial or driver.
            self.assertEqual([gateway['api'], gateway['serial'], gateway['driver']], [None] * 3)
            await ws.send(json.dumps({'cmd': 'play', 'scenario': 'Stroke'}))
            self.assertEqual((await self.next_scenario(ws))['name'], 'Stroke')
            await ws.send(json.dumps({'cmd': 'stop'}))

    async def test_a_viewer_cannot_flood_the_shared_playback(self):
        async with self.open() as ws:
            await ws.send(json.dumps({'cmd': 'auth', 'ticket': self.live_ticket()}))
            await ws.send(json.dumps({'cmd': 'stop'}))
            await ws.send(json.dumps({'cmd': 'play', 'scenario': 'Stroke'}))  # too soon: ignored
            with self.assertRaises(asyncio.TimeoutError):
                await self.next_scenario(ws, timeout=0.6)
            await asyncio.sleep(0.5)
            await ws.send(json.dumps({'cmd': 'play', 'scenario': 'Stroke'}))
            self.assertEqual((await self.next_scenario(ws))['name'], 'Stroke')
            await ws.send(json.dumps({'cmd': 'stop'}))

    async def assert_refused(self, ws, first_message):
        if first_message is not None:
            await ws.send(first_message)
        with self.assertRaises(ConnectionClosed) as closed:
            await asyncio.wait_for(ws.recv(), 8)
        self.assertEqual(closed.exception.rcvd.code, 4401)

    async def test_without_a_valid_ticket_nothing_is_streamed(self):
        replayed = self.live_ticket()
        async with self.open() as ws:
            await ws.send(json.dumps({'cmd': 'auth', 'ticket': replayed}))
            await ws.recv()
        cases = {
            'forged': json.dumps({'cmd': 'auth', 'ticket': self.live_ticket()[:-4] + 'AAAA'}),
            'replayed': json.dumps({'cmd': 'auth', 'ticket': replayed}),
            'command first': json.dumps({'cmd': 'play_all'}),
            'not json': 'hello',
        }
        for name, message in cases.items():
            with self.subTest(name):
                async with self.open() as ws:
                    await self.assert_refused(ws, message)
        self.assertEqual(self.api.events, [])

    async def test_silent_connection_is_closed(self):
        async with self.open() as ws:
            await self.assert_refused(ws, None)

    async def test_other_origins_are_refused_before_the_handshake(self):
        for origin in ('https://evil.example', None):
            with self.subTest(origin), self.assertRaises(InvalidStatus):
                async with self.open(origin=origin):
                    pass

    async def test_dropping_the_proxy_marker_still_requires_a_ticket(self):
        # The dashboard's origin always goes through the ticket check (local
        # development connects without the proxy).
        async with self.open(headers={}) as ws:
            await self.assert_refused(ws, json.dumps({'cmd': 'play_all'}))
        async with self.open(headers={}) as ws:
            await ws.send(json.dumps({'cmd': 'auth', 'ticket': self.live_ticket()}))
            self.assertEqual(json.loads(await ws.recv())['type'], 'hello')
        # Any other origin without the marker is refused outright.
        with self.assertRaises(InvalidStatus):
            async with self.open(origin='https://evil.example', headers={}):
                pass

    async def test_viewer_limit(self):
        async with self.open() as a, self.open() as b:
            for ws in (a, b):
                await ws.send(json.dumps({'cmd': 'auth', 'ticket': self.live_ticket()}))
                await ws.recv()
            with self.assertRaises(InvalidStatus):
                async with self.open():
                    pass


class UnconfiguredRemoteTests(DashboardServerCase):
    async def test_proxy_connections_are_refused_when_remote_access_is_off(self):
        with self.assertRaises(InvalidStatus):
            async with connect(f'ws://{self.address}/ws', origin=ORIGIN,
                               additional_headers={'X-Mediane-Edge': '1'}):
                pass


if __name__ == '__main__':
    unittest.main()
