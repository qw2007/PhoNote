import unittest

from backend.sidecar import _loopback, _mobile_route


class MobileAccessTests(unittest.TestCase):
    def test_ipv4_and_ipv6_peers(self):
        for address in ["127.0.0.1", "::1", "::ffff:127.0.0.1"]:
            self.assertTrue(_loopback(address))
        for address in ["", "::ffff:10.1.2.3", "10.1.2.3"]:
            self.assertFalse(_loopback(address))

    def test_mobile_workflow_and_health(self):
        for path in ["/health", "/notes/api/m", "/notes/api/m/manifest.webmanifest",
                     "/notes/api/m/icon.svg", "/notes/api/tree", "/notes/api/captures",
                     "/notes/api/notes/n1", "/notes/api/captures/c1/image"]:
            self.assertTrue(_mobile_route("GET", path))
        for path in ["/notes/api/notes", "/notes/api/captures"]:
            self.assertTrue(_mobile_route("POST", path))

    def test_paid_and_administrative_routes_stay_local(self):
        for path in ["/notes/api/notes/n1/chat", "/notes/api/notes/n1/summarize",
                     "/v1/tools/execute", "/notes/api/ai/test", "/notes/api/backup"]:
            self.assertFalse(_mobile_route("POST", path))
        self.assertFalse(_mobile_route("DELETE", "/notes/api/notes/n1"))
