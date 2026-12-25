"""Run with: python3 -m unittest discover tests

Parser tests use text captured from OpenSSL 3.6. The handshake test runs only
where OPENSSL (or openssl on the PATH) is 3.5 or later.
"""

import contextlib
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "probe"))
import pqc_probe  # noqa: E402

OPENSSL = os.environ.get("OPENSSL", "openssl")


def modern() -> bool:
    try:
        pqc_probe.check_openssl(OPENSSL)
        return True
    except SystemExit:
        return False


class Parsing(unittest.TestCase):
    def test_endpoints(self):
        self.assertEqual(pqc_probe.parse_endpoint("Shop.Example.com"), ("shop.example.com", 443))
        self.assertEqual(pqc_probe.parse_endpoint("[2001:db8::1]:8443"), ("[2001:db8::1]", 8443))
        for bad in ("-x", "a:0", "a:70000", "a;b", "", "https://a"):
            with self.assertRaises(ValueError, msg=bad):
                pqc_probe.parse_endpoint(bad)

    def test_hybrid(self):
        out = ("Negotiated TLS1.3 group: X25519MLKEM768\n"
               "New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384\nProtocol: TLSv1.3\n")
        self.assertEqual(pqc_probe.parse_handshake(out),
                         {"group": "X25519MLKEM768", "version": "TLSv1.3", "cipher": "TLS_AES_256_GCM_SHA384"})

    def test_classical(self):
        out = "Peer Temp Key: X25519, 253 bits\nNew, TLSv1.3, Cipher is TLS_AES_128_GCM_SHA256\n"
        self.assertEqual(pqc_probe.parse_handshake(out)["group"], "X25519")
        out = ("Peer Temp Key: ECDH, prime256v1, 256 bits\n"
               "New, TLSv1.2, Cipher is ECDHE-RSA-AES256-GCM-SHA384\nProtocol: TLSv1.2\n")
        self.assertEqual(pqc_probe.parse_handshake(out)["group"], "prime256v1")

    def test_failure(self):
        refused = "40C7:error:8000006F:system library:BIO_connect:Connection refused:crypto/bio/bio_sock2.c:183:calling connect()\n"
        unknown = "40E7:error:10080002:BIO routines:BIO_lookup_ex:system lib:crypto/bio/bio_addr.c:772:Name or service not known\n"
        self.assertEqual(pqc_probe.explain(refused), "Connection refused")
        self.assertEqual(pqc_probe.explain(unknown), "Name or service not known")
        self.assertIsNone(pqc_probe.parse_handshake("New, (NONE), Cipher is (NONE)")["version"])

    def test_surprise_does_not_stop_the_run(self):
        with mock.patch.object(pqc_probe, "probe", side_effect=IndexError("odd output")):
            record = pqc_probe.probe_safely("a.example", OPENSSL, 1)
        self.assertEqual((record["pqc.endpoint"], record["pqc.status"]), ("a.example:443", "error"))
        self.assertIn("odd output", record["pqc.error"])


@unittest.skipUnless(modern(), "needs OpenSSL 3.5 or later")
class Handshake(unittest.TestCase):
    @contextlib.contextmanager
    def server(self, *options, key=("ec", "-pkeyopt", "ec_paramgen_curve:P-256")):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        with tempfile.TemporaryDirectory() as folder:
            crt, pem = f"{folder}/c.pem", f"{folder}/k.pem"
            subprocess.run([OPENSSL, "req", "-x509", "-newkey", *key, "-keyout", pem, "-out", crt,
                            "-days", "30", "-nodes", "-subj", "/CN=localhost"], check=True, capture_output=True)
            process = subprocess.Popen(
                [OPENSSL, "s_server", "-accept", str(port), "-cert", crt, "-key", pem, "-quiet", *options],
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                for _ in range(50):
                    with contextlib.suppress(OSError), socket.create_connection(("127.0.0.1", port), 1):
                        break
                    time.sleep(0.05)
                yield f"localhost:{port}"
            finally:
                process.stdin.close()
                process.terminate()
                process.wait()

    def check(self, expected, *options, **kwargs):
        with self.server(*options, **kwargs) as endpoint:
            record = pqc_probe.probe(endpoint, OPENSSL, 10)
        self.assertEqual(record["pqc.status"], "ok", record)
        self.assertEqual({k: record.get(k) for k in expected}, expected)

    def test_hybrid(self):
        self.check({"pqc.tls.group": "X25519MLKEM768", "pqc.tls.version": "TLSv1.3",
                    "pqc.cert.signature": "ecdsa-with-SHA256", "pqc.cert.key_bits": "256"})

    def test_classical(self):
        self.check({"pqc.tls.group": "X25519", "pqc.tls.version": "TLSv1.3"}, "-groups", "X25519")

    def test_tls12(self):
        self.check({"pqc.tls.group": "prime256v1", "pqc.tls.version": "TLSv1.2"}, "-tls1_2", "-groups", "secp256r1")

    def test_pqc_certificate(self):
        self.check({"pqc.cert.signature": "ML-DSA-65"}, key=("ML-DSA-65",))


if __name__ == "__main__":
    unittest.main()
