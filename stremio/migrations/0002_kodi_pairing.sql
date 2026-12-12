-- Short-lived Kodi pairing requests: Kodi shows user_code, the web page attaches
-- an encrypted configuration, and Kodi collects it with its secret device code.
CREATE TABLE IF NOT EXISTS kodi_pairings (
 user_code TEXT PRIMARY KEY,
 device_hash TEXT NOT NULL UNIQUE,
 config TEXT,
 expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_kodi_pairings_expiry ON kodi_pairings(expires_at);
