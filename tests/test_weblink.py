"""Offline tests for linking Kodi with the Mirantir web configuration."""
import json
from pathlib import Path
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "addons"
                       / "plugin.video.mirantir" / "resources" / "lib"))
import debrid
import quality
import weblink


class FakeAddon(object):
    def __init__(self, **values):
        self.values = values

    def getSetting(self, key):
        return self.values.get(key, "")

    def setSetting(self, key, value):
        self.values[key] = value


class FakeResponse(object):
    def __init__(self, data):
        self.data = json.dumps(data).encode()

    def read(self, *a):
        data, self.data = self.data, b""
        return data

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class WebLinkTests(unittest.TestCase):
    def test_normalize_base_accepts_hosts_and_pasted_urls(self):
        self.assertEqual(weblink.normalize_base("mirantir.example.workers.dev"),
                         "https://mirantir.example.workers.dev")
        self.assertEqual(weblink.normalize_base("https://m.example/c/abc/manifest.json"),
                         "https://m.example")
        self.assertEqual(weblink.normalize_base("ftp://x"), "")
        self.assertEqual(weblink.normalize_base(""), "")

    def test_profile_maps_to_kodi_settings(self):
        out = weblink.profile_to_settings({
            "services": [{"provider": "rd", "apiKey": "r"}, {"provider": "ad", "apiKey": "a"}],
            "resolutions": ["4k", "1080p"]})
        self.assertEqual(out["service_order"], "rd,ad")
        self.assertEqual((out["ad_token"], out["rd_token"], out["rd_refresh"]), ("a", "r", ""))
        self.assertEqual((out["enable_4k"], out["enable_dv"], out["res_1080p"], out["res_sd"]),
                         ("true", "false", "true", "false"))

    def test_flow_pairs_and_collects_profile(self):
        replies = [
            {"device_code": "d" * 43, "user_code": "ABCD-2345",
             "verification_url": "https://m.example/link", "expires_in": 600, "interval": 5},
            {"status": "pending"},
            {"status": "ok", "profile": {"services": [{"provider": "ad", "apiKey": "k"}],
                                         "resolutions": ["1080p"]}},
        ]
        calls = []

        def fake_urlopen(req, timeout=0):
            calls.append((req.full_url, req.data))
            return FakeResponse(replies.pop(0))

        flow = weblink.WebLinkFlow("m.example")
        with mock.patch("urllib.request.urlopen", fake_urlopen):
            self.assertTrue(flow.start())
            self.assertEqual(flow.code, "ABCD-2345")
            self.assertEqual(flow.poll(), "pending")
            self.assertEqual(flow.poll(), "ok")
        self.assertEqual(calls[0][0], "https://m.example/kodi/pair")
        self.assertIn(b"device_code=" + b"d" * 43, calls[1][1])
        self.assertEqual(flow.result["ad_token"], "k")
        self.assertEqual(flow.result["service_order"], "ad")


class DebridOrderTests(unittest.TestCase):
    def test_service_order_is_respected(self):
        addon = FakeAddon(ad_token="a", rd_token="r", service_order="rd,ad")
        self.assertEqual(debrid.configured(addon), [("rd", "r"), ("ad", "a")])
        addon = FakeAddon(ad_token="a", rd_token="r")
        self.assertEqual(debrid.configured(addon), [("ad", "a"), ("rd", "r")])
        addon = FakeAddon(ad_token="", rd_token="r", service_order="ad,rd")
        self.assertEqual(debrid.configured(addon), [("rd", "r")])


class QualityTierTests(unittest.TestCase):
    def test_hidden_tiers_are_filtered(self):
        rows = [("l1", "1080p", "", ""), ("l2", "HD", "", ""), ("l3", "4K", "", "")]
        kept = quality.filter_sort(rows, False, True, hidden=("720p",))
        self.assertEqual([r[0] for r in kept], ["l3", "l1"])
        self.assertEqual(quality.tier("DV HDR10"), "dv")
        self.assertEqual(quality.tier("SD"), "sd")


if __name__ == "__main__":
    unittest.main()
