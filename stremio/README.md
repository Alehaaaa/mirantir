# Mirantir Stremio — Cloudflare Workers

Cloudflare-hosted Stremio addon with manifest.json, configure, catalog,
meta, stream, and health endpoints. This is separate from Kodi and serves an
indexed Cloudflare D1 copy of the Mirantir catalogue.

The Worker never downloads a Palantir .zm3 during Stremio navigation.
A GitHub Action reuses the Kodi palantir_source.py and catalogue_sync.py
modules to discover the current source dynamically, apply .zm3 + .upN
updates and export SQL for D1. No database repository URL is hardcoded.

## First-time setup

1. Install Node.js 22+ and log in to your Cloudflare account with Wrangler.
2. From the repository root run:

    cd stremio
    npm ci
    npx wrangler login
    npx wrangler d1 create mirantir-stremio
    export CF_D1_DATABASE_ID='paste-your-D1-database-UUID-here'
    node scripts/config.mjs --production
    npx wrangler d1 migrations apply mirantir-stremio --remote --config wrangler.generated.jsonc
    npm run deploy
    openssl rand -hex 32
    npx wrangler secret put CONFIG_KEY --config wrangler.generated.jsonc
    python3 scripts/export_catalogue.py --output .data/import
    node scripts/import_d1.mjs

Paste the random value from openssl into the CONFIG_KEY secret prompt.
Never commit it to GitHub or hardcode it in the Worker.

Visit https://YOUR-WORKER.workers.dev/configure and install the generated
Stremio manifest URL. The base /manifest.json works without debrid credentials
for catalogues and metadata. Real-Debrid and AllDebrid require personal API
keys. Configured URLs contain AES-GCM encrypted tokens but remain bearer
credentials and must not be shared. Rotating CONFIG_KEY revokes old URLs.

## Configuration page and Kodi linking

/configure has three tabs: **Services** (AllDebrid and Real-Debrid, in the
order they are tried; AllDebrid keys can be fetched with a PIN), **Playback**
(which resolutions to show) and **Catalogues** (which home-screen rows to
install). Everything is sealed into the encrypted /c/TOKEN/ URL; older
single-provider URLs keep working.

The Kodi add-on can import the same configuration: in Kodi choose
Settings → Debrid → *Link with the web*, enter this Worker's address once,
and type the code it shows on /link (or in the Kodi box after saving). Kodi
calls POST /kodi/pair and POST /kodi/poll; codes live 10 minutes in the
kodi_pairings D1 table (migrations/0002) and the profile is handed over once.
The deploy workflow applies D1 migrations after each deploy.

## GitHub Actions

Add these GitHub repository secrets before merging/deploying:

- CLOUDFLARE_ACCOUNT_ID: Cloudflare account identifier
- CLOUDFLARE_API_TOKEN: token scoped for Workers and D1 editing
- CF_D1_DATABASE_ID: existing D1 database UUID
- STREMIO_CONFIG_KEY: random key of at least 32 characters

The Cloudflare workflow deploys changes pushed to main and checks the upstream
catalogue generation once daily at 07:17 UTC. Unchanged generations stop after
a small D1 state query and Git metadata check; the large database download,
SQL export and D1 writes run only when the snapshot or patch hashes change.
The validation workflow performs Worker tests and a Wrangler dry run on pull requests.

The workflow retains a verified copy of the upstream SQLite database in GitHub
Actions cache. Changed snapshots and patches are diffed against that copy, so
only changed titles, episodes and complete link groups are written to D1. Delta
files are capped and resumable, with a conservative 90,000 indexed-row daily
write budget for the Free plan. Oversized updates continue automatically on
the next daily run instead of exhausting the account quota.

This feature branch does not deploy automatically.

## Development

    cd stremio
    npm ci
    npm run config
    npx wrangler d1 migrations apply mirantir-stremio --local --config wrangler.generated.jsonc
    cp .dev.vars.example .dev.vars
    npm run dev
    npm test

Set a unique CONFIG_KEY in .dev.vars. To import a fixture database locally,
run python3 scripts/export_catalogue.py --db /path/to/moria.cm3
and then node scripts/import_d1.mjs --local.

## Modules

- src/index.js: Stremio HTTP router and configuration UI
- src/protocol.js: manifest, IDs and metadata formatting
- src/catalogue.js: indexed D1 SQL queries
- src/security.js: stateless AES-GCM credential envelopes
- src/streams.js: per-user debrid link resolution
- migrations/0001_catalogue.sql: D1 tables and indexes
- scripts/export_catalogue.py: source discovery, full+incremental sync, SQL export
- scripts/import_d1.mjs: staged import and final generation activation

Identifiers: mirantir:movie:<tmdb>, mirantir:series:<tmdb>,
and mirantir:series:<tmdb>:<season>:<episode> for episode streams.
Catalogues support search and skip extras.

D1's initial full import uses atomic generation activation. Subsequent source
updates are idempotent deltas against the verified cached source database; the
source generation marker advances only after every delta chunk succeeds.
Public catalogue and metadata responses share a ten-minute edge cache,
including requests made through configured installation URLs; stream responses
and configuration data are never cached.
The Worker does not proxy videos, store user API keys, or parse unsupported
.p4u files. Actual Cloudflare deployment and live debrid playback still require
account-level verification.
