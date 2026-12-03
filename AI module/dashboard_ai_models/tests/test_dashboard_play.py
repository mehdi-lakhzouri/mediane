"""Exercise a browser Play command through the WebSocket and signed-gateway hook."""
import asyncio
import importlib
import json
import socket
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus

from gateway.outbox import Outbox
from gateway.units import unit_key
from server.car_loop import CarLoop
from test_dashboard_gateway import DemoApi


class Playback:
    def __init__(self, scenarios, workers, send, infos, robot=None):
        self.send = send
        self.scenarios = {'Stroke': None}
        self.order = ['Stroke']
        self.task = None

    def hello(self):
        return {'type': 'hello', 'scenarios': [], 'models': [], 'playing': False}

    def snapshot(self):
        return []

    def play(self, names):
        async def run():
            await self.send({'type': 'scenario', 'name': names[0]})
            await self.send({'type': 'model', 'model': 'Stroke', 'p': 0.98, 'alarm': True})
        self.task = asyncio.create_task(run())

    async def stop(self):
        if self.task:
            await self.task
        await self.send({'type': 'idle'})


class DashboardPlayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.api = DemoApi()
        self.other = DemoApi()
        self.other.association = 'pair-b'
        apis = {'CG-DEMO': self.api, 'CG-TWO': self.other}
        self.box = Outbox(Path(self.folder.name) / 'queue.sqlite')
        boxes = {}

        def outbox(path):
            # The first unit keeps self.box; every other unit gets its own queue.
            if path.name not in boxes:
                boxes[path.name] = Outbox(Path(self.folder.name) / path.name) if boxes else self.box
            return boxes[path.name]

        self.module = importlib.import_module('server.app')
        config = {'api': 'https://api.example.com/api/v1', 'serial': 'CG-DEMO',
                  'secret': 'private-test-secret', 'associationId': 'pair-a', 'driver': 'Amira'}
        second = {'api': 'https://api.example.com/api/v1', 'serial': 'CG-TWO',
                  'secret': 'second-test-secret', 'associationId': 'pair-b', 'driver': 'Bilel'}
        self.keys = [unit_key(config), unit_key(second)]
        self.activated = []
        manifest = {model: {'sha256': 'a' * 64} for model in ('Cardiac', 'Seizure', 'Stroke')}
        self.patches = [
            patch.object(self.module, 'verified_manifest', return_value=manifest),
            patch.object(self.module, 'build_scenarios', return_value=[]),
            patch.object(self.module, 'start_workers', new=AsyncMock(return_value=({}, []))),
            patch.object(self.module, 'CarLoop', Playback),
            patch.dict('os.environ', {'ROBOT_PORT': 'off'}),
            patch.object(self.module, 'load_config', return_value=config),
            patch.object(self.module, 'list_units', return_value=dict(zip(self.keys, (config, second)))),
            patch.object(self.module, 'set_active', side_effect=self.activated.append),
            patch('gateway.dashboard.verified_manifest', return_value=manifest),
            patch('gateway.dashboard.DeviceClient', side_effect=lambda api, serial, secret, **_: apis[serial]),
            patch('gateway.dashboard.Outbox', side_effect=outbox),
        ]
        for item in self.patches:
            item.start()
        self.listener = socket.socket()
        self.listener.bind(('127.0.0.1', 0))
        self.listener.setblocking(False)
        self.address = f'127.0.0.1:{self.listener.getsockname()[1]}'
        self.server = uvicorn.Server(uvicorn.Config(self.module.app, log_level='error', lifespan='on'))
        self.task = asyncio.create_task(self.server.serve(sockets=[self.listener]))
        for _ in range(100):
            if self.server.started:
                break
            if self.task.done():
                await self.task
            await asyncio.sleep(0.02)
        self.assertTrue(self.server.started)

    async def asyncTearDown(self):
        self.server.should_exit = True
        await asyncio.wait_for(self.task, 5)
        self.listener.close()
        for item in reversed(self.patches):
            item.stop()
        self.folder.cleanup()

    async def opened(self, ws):
        """Reads the greeting: hello, gateway, then the driver list."""
        self.assertEqual(json.loads(await ws.recv())['type'], 'hello')
        self.assertTrue(json.loads(await ws.recv())['connected'])
        units = json.loads(await ws.recv())
        self.assertEqual(units['type'], 'units')
        return units

    async def next_of(self, ws, kind, check=lambda m: True):
        async def wait():
            while True:
                message = json.loads(await ws.recv())
                self.assertNotIn('test-secret', json.dumps(message))
                if message['type'] == kind and check(message):
                    return message
        return await asyncio.wait_for(wait(), 5)

    async def test_browser_play_delivers_and_reports_receipt(self):
        async with connect(f'ws://{self.address}/ws', origin=f'http://{self.address}') as ws:
            await self.opened(ws)
            await ws.send(json.dumps({'cmd': 'play', 'scenario': 'Stroke'}))
            async def receive_delivery():
                while True:
                    message = json.loads(await ws.recv())
                    self.assertNotIn('private-test-secret', json.dumps(message))
                    if message['type'] == 'gateway' and message['sent'] == 1:
                        return message
            receipt = await asyncio.wait_for(receive_delivery(), 5)
            self.assertEqual(receipt['pending'], 0)
            self.assertEqual(self.api.events[0]['ai']['inputKind'], 'REPLAY')
            self.assertEqual(self.api.events[0]['ai']['associationId'], 'pair-a')
            await ws.send(json.dumps({'cmd': 'stop'}))

    async def test_page_lists_the_drivers_without_their_secrets(self):
        async with connect(f'ws://{self.address}/ws', origin=f'http://{self.address}') as ws:
            units = await self.opened(ws)
        self.assertEqual(units['active'], self.keys[0])
        self.assertFalse(units['locked'])
        self.assertEqual([(u['driver'], u['serial']) for u in units['units']],
                         [('Amira', 'CG-DEMO'), ('Bilel', 'CG-TWO')])
        self.assertNotIn('test-secret', json.dumps(units))

    async def test_chosen_driver_receives_the_next_detections(self):
        async with connect(f'ws://{self.address}/ws', origin=f'http://{self.address}') as ws:
            await self.opened(ws)
            await ws.send(json.dumps({'cmd': 'select_unit', 'unit': self.keys[1]}))
            units = await self.next_of(ws, 'units')
            self.assertEqual(units['active'], self.keys[1])
            self.assertEqual(self.activated, [self.keys[1]])
            await ws.send(json.dumps({'cmd': 'play', 'scenario': 'Stroke'}))
            await self.next_of(ws, 'gateway', lambda m: m['serial'] == 'CG-TWO' and m['sent'] == 1)
            await ws.send(json.dumps({'cmd': 'stop'}))
        self.assertEqual(self.api.events, [])
        self.assertEqual(self.other.events[0]['ai']['associationId'], 'pair-b')

    async def test_driver_cannot_change_during_playback_or_to_an_unknown_unit(self):
        async with connect(f'ws://{self.address}/ws', origin=f'http://{self.address}') as ws:
            await self.opened(ws)
            await ws.send(json.dumps({'cmd': 'select_unit', 'unit': 'not-a-unit'}))
            self.assertIn('inconnu', (await self.next_of(ws, 'error'))['text'])
            loop = self.module.app.state.loop
            loop.task = asyncio.create_task(asyncio.sleep(30))   # a scenario still playing
            try:
                await ws.send(json.dumps({'cmd': 'select_unit', 'unit': self.keys[1]}))
                self.assertIn('Arrêtez', (await self.next_of(ws, 'error'))['text'])
                self.assertEqual((await self.next_of(ws, 'units'))['active'], self.keys[0])
            finally:
                loop.task.cancel()
                loop.task = None
        self.assertEqual(self.activated, [])

    async def test_unrelated_website_cannot_trigger_demo(self):
        with self.assertRaises(InvalidStatus):
            async with connect(f'ws://{self.address}/ws', origin='https://unrelated.example'):
                pass
        self.assertEqual(self.api.events, [])


class PlaybackFailureTests(unittest.IsolatedAsyncioTestCase):
    async def test_source_failure_reaches_browser_and_finishes_playback(self):
        messages = []

        async def send(message):
            messages.append(message)

        def unavailable_source():
            raise RuntimeError('Recording unavailable')

        loop = CarLoop([SimpleNamespace(name='Broken', make_source=unavailable_source)], {}, send, [])
        await loop._play(['Broken'])
        self.assertEqual([m['type'] for m in messages], ['error', 'idle'])
        self.assertIn('Recording unavailable', messages[0]['text'])


if __name__ == '__main__':
    unittest.main()
