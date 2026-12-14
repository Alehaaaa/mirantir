# -*- coding: utf-8 -*-
"""Link Kodi with the Mirantir web configuration.

Kodi asks the Mirantir Worker for a short code, the user enters it on the
web page (/link) and saves a configuration; Kodi then receives that profile
(debrid services in order + resolutions) and stores it in its settings.
The flow object has the same shape as the debrid flows so it reuses the
native progress dialog in authdialog.run_auth.
"""

import json
import urllib.parse
import urllib.request

UA = "mirantir-kodi"
# Settings written from the web profile's resolution list.
RESOLUTION_SETTINGS = (
    ("dv", "enable_dv"),
    ("4k", "enable_4k"),
    ("1080p", "res_1080p"),
    ("720p", "res_hd"),
    ("sd", "res_sd"),
    ("other", "res_other"),
)


def normalize_base(value):
    """Accept 'host', 'https://host' or a pasted manifest/configure URL."""
    value = (value or "").strip()
    if not value:
        return ""
    if "://" not in value:
        value = "https://" + value
    parts = urllib.parse.urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return ""
    return "%s://%s" % (parts.scheme, parts.netloc)


def _post(url, data=None, timeout=20):
    body = urllib.parse.urlencode(data or {}).encode()
    req = urllib.request.Request(url, data=body, headers={
        "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def profile_to_settings(profile):
    """Map a web profile to Kodi setting values (all strings)."""
    services = [s for s in (profile.get("services") or [])
                if s.get("provider") in ("ad", "rd") and s.get("apiKey")]
    keys = dict((s["provider"], s["apiKey"]) for s in services)
    resolutions = set(profile.get("resolutions") or [])
    out = {
        "service_order": ",".join(s["provider"] for s in services),
        "ad_token": keys.get("ad", ""),
        "rd_token": keys.get("rd", ""),
        # The web stores Real-Debrid private API tokens, which never expire,
        # so drop any OAuth refresh credentials from an earlier device login.
        "rd_refresh": "", "rd_client_id": "", "rd_client_secret": "",
    }
    for res, setting in RESOLUTION_SETTINGS:
        out[setting] = "true" if res in resolutions else "false"
    return out


class WebLinkFlow(object):
    name = "Mirantir web"

    def __init__(self, base_url):
        self.base = normalize_base(base_url)
        self.result = None

    def start(self):
        if not self.base:
            return False
        try:
            j = _post(self.base + "/kodi/pair")
        except Exception:
            return False
        self.device_code = j.get("device_code")
        self.code = j.get("user_code", "")
        self.verify_url = j.get("verification_url") or (self.base + "/link")
        self.expires_in = int(j.get("expires_in", 600))
        self.interval = int(j.get("interval", 5))
        return bool(self.device_code and self.code)

    def poll(self):
        """-> 'ok' | 'pending' | 'error'. On ok, self.result holds settings."""
        try:
            j = _post(self.base + "/kodi/poll", {"device_code": self.device_code})
        except Exception:
            return "pending"
        status = j.get("status")
        if status == "ok" and isinstance(j.get("profile"), dict):
            self.result = profile_to_settings(j["profile"])
            return "ok"
        if status in ("expired", "invalid"):
            return "error"
        return "pending"
