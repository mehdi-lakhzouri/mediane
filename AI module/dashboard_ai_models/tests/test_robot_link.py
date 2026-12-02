"""The dashboard's link to the robot car, run against the simulated robot (no hardware)."""
import asyncio
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from server import robot_link
from server.robot_link import RobotLink

ALARM = {"group": "Cardiac", "state": "Cardiac arrest"}
NORMAL = {"group": "Normal", "state": "Normal"}


class RobotLinkTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.messages = []
        robot_link.scan_ports = lambda: []          # never touch the computer's real serial ports

        async def send(message):
            self.messages.append(message)

        self.link = RobotLink(send, port="fake", cancel_window=0.5)
        self.link.start()
        await self.wait_for(lambda s: s["robot"] and s["robot"]["state"] == "IDLE")

    async def asyncTearDown(self):
        await self.link.stop()

    async def wait_for(self, check, timeout=15):
        end = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < end:
            if check(self.link.snapshot()):
                return self.link.snapshot()
            await asyncio.sleep(0.05)
        self.fail(f"timed out, last snapshot: {self.link.snapshot()}")

    async def test_alarm_without_cancel_pulls_over_then_reset(self):
        await self.link.command("start")
        await self.wait_for(lambda s: s["robot"]["state"] == "NORMAL")

        self.link.on_decision(NORMAL, 1)
        self.assertEqual(self.link.mode, "driving")

        self.link.on_decision(ALARM, 2)
        self.assertEqual(self.link.snapshot()["mode"], "warning")
        await self.wait_for(lambda s: s["mode"] == "emergency")
        await self.wait_for(lambda s: s["robot"]["state"] == "PARKED")

        await self.link.command("reset")
        await self.wait_for(lambda s: s["robot"]["state"] == "IDLE" and s["mode"] == "idle")

    async def test_driver_cancel_keeps_driving(self):
        await self.link.command("start")
        await self.wait_for(lambda s: s["robot"]["state"] == "NORMAL")
        self.link.on_decision(ALARM, 2)
        await self.link.command("cancel")
        await asyncio.sleep(1.2)                   # past the cancel window and the keep-alive timeout
        snap = self.link.snapshot()
        self.assertEqual(snap["mode"], "driving")
        self.assertEqual(snap["robot"]["state"], "NORMAL")

    async def test_reset_refused_while_driving(self):
        await self.link.command("start")
        await self.wait_for(lambda s: s["robot"]["state"] == "NORMAL")
        await self.link.command("reset")
        self.assertTrue(any(m.get("type") == "vehicle_log" and "reset refused" in m["text"]
                            for m in self.messages))
        self.assertEqual(self.link.mode, "driving")


if __name__ == "__main__":
    unittest.main()
