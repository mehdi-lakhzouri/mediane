"""The gateway only talks to a server whose certificate it can verify.

Certificates are made on the fly with the openssl command line (3.4 or later
for backdated dates), and each one is served by a local HTTPS server. Only the
valid one may answer; the client never falls back to an unverified link.
"""
import base64
import http.server
import json
import shutil
import ssl
import subprocess
import tempfile
import threading
import unittest
import warnings
from pathlib import Path

from gateway.client import DeliveryError, DeviceClient

SECRET = base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip("=")
OPENSSL = shutil.which("openssl")


def openssl(*args, cwd):
    subprocess.run([OPENSSL, *args], cwd=cwd, check=True, capture_output=True)


def openssl_supports_dates():
    if not OPENSSL:
        return False
    out = subprocess.run([OPENSSL, "x509", "-help"], capture_output=True, text=True)
    return "-not_after" in out.stdout + out.stderr


class _Ok(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"data": {"paired": True}, "error": None}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


@unittest.skipUnless(openssl_supports_dates(), "needs openssl 3.4+ on PATH")
class TlsVerificationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp())
        d = str(cls.dir)
        # Two authorities: the one the client trusts, and a stranger.
        for ca in ("ca", "rogue"):
            openssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
                    "-keyout", f"{ca}.key", "-out", f"{ca}.pem", "-days", "2", "-subj", f"/CN=Test {ca}",
                    "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign",
                    cwd=d)
        cls.certs = {
            "valid": cls.leaf("valid", "ca", "localhost"),
            "expired": cls.leaf("expired", "ca", "localhost", dates=("20200101000000Z", "20200102000000Z")),
            "not_yet_valid": cls.leaf("future", "ca", "localhost", dates=("20990101000000Z", "20990102000000Z")),
            "wrong_host": cls.leaf("wrong", "ca", "api.example.com"),
            "untrusted": cls.leaf("untrusted", "rogue", "localhost"),
            "self_signed": cls.self_signed("self", "localhost"),
        }

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.dir, ignore_errors=True)

    @classmethod
    def leaf(cls, name, issuer, host, dates=None):
        d = str(cls.dir)
        openssl("req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
                "-keyout", f"{name}.key", "-out", f"{name}.csr", "-subj", f"/CN={host}", cwd=d)
        (cls.dir / f"{name}.ext").write_text(f"subjectAltName=DNS:{host}\nextendedKeyUsage=serverAuth\n")
        validity = ["-not_before", dates[0], "-not_after", dates[1]] if dates else ["-days", "2"]
        openssl("x509", "-req", "-in", f"{name}.csr", "-CA", f"{issuer}.pem", "-CAkey", f"{issuer}.key",
                "-CAcreateserial", "-out", f"{name}.pem", "-extfile", f"{name}.ext", *validity, cwd=d)
        return cls.dir / f"{name}.pem", cls.dir / f"{name}.key"

    @classmethod
    def self_signed(cls, name, host):
        openssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
                "-keyout", f"{name}.key", "-out", f"{name}.pem", "-days", "2", "-subj", f"/CN={host}",
                "-addext", f"subjectAltName=DNS:{host}", cwd=str(cls.dir))
        return cls.dir / f"{name}.pem", cls.dir / f"{name}.key"

    def serve(self, cert, key, max_version=None):
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Ok)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        if max_version:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", DeprecationWarning)  # old TLS on purpose
                context.minimum_version = ssl.TLSVersion.MINIMUM_SUPPORTED
                context.maximum_version = max_version
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server.server_address[1]

    def call(self, name, **serve_options):
        port = self.serve(*self.certs[name], **serve_options)
        client = DeviceClient(f"https://localhost:{port}/api/v1", "CG-TLS", SECRET,
                              ca_file=str(self.dir / "ca.pem"), timeout=5)
        return client.request("GET", "/device/ai/session")

    def test_accepts_a_valid_certificate(self):
        self.assertEqual(self.call("valid"), {"paired": True})

    def test_refuses_every_certificate_it_cannot_verify(self):
        for name in ("expired", "not_yet_valid", "wrong_host", "untrusted", "self_signed"):
            with self.subTest(certificate=name), self.assertRaises(DeliveryError) as caught:
                self.call(name)
            self.assertEqual(caught.exception.status, 0, "never reaches HTTP")
            self.assertIsInstance(caught.exception.__cause__.reason, ssl.SSLError)

    def test_refuses_tls_older_than_1_2(self):
        with self.assertRaises(DeliveryError):
            self.call("valid", max_version=ssl.TLSVersion.TLSv1_1)

    def test_trusts_the_system_roots_by_default(self):
        # Without ca_file, the private test authority is unknown.
        port = self.serve(*self.certs["valid"])
        client = DeviceClient(f"https://localhost:{port}/api/v1", "CG-TLS", SECRET, timeout=5)
        with self.assertRaises(DeliveryError):
            client.request("GET", "/device/ai/session")


class TransportRuleTests(unittest.TestCase):
    def test_plain_http_only_to_this_computer_or_an_allowed_local_network(self):
        allowed = [
            ("http://localhost:4000/api/v1", False),
            ("http://127.0.0.1:4000/api/v1", False),
            ("http://192.168.1.20:4000/api/v1", True),
            ("http://10.0.0.5/api/v1", True),
            ("http://devbox.local:4000/api/v1", True),
            ("https://api.example.com/api/v1", False),
        ]
        for url, insecure in allowed:
            with self.subTest(url=url):
                DeviceClient(url, "CG", SECRET, allow_insecure=insecure)
        refused = [
            ("http://192.168.1.20:4000/api/v1", False),
            ("http://api.example.com/api/v1", True),
            ("http://8.8.8.8/api/v1", True),
        ]
        for url, insecure in refused:
            with self.subTest(url=url), self.assertRaises(ValueError):
                DeviceClient(url, "CG", SECRET, allow_insecure=insecure)


if __name__ == "__main__":
    unittest.main()
