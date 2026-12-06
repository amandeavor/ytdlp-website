# yt-dlp web

A simple, free, open-source web interface for [yt-dlp](https://github.com/yt-dlp/yt-dlp).

The frontend is a static Astro site (Swiss/editorial print-poster design) and the backend is a
FastAPI service that runs yt-dlp on a small free-tier instance. Nothing is stored: downloads are
streamed to the browser from a temporary directory that is deleted afterwards.

## Architecture

```
                    ┌─────────────────────────┐
  browser ────────▶ │  Cloudflare Pages       │   static Astro build (dist/)
                    │  frontend/              │
                    └───────────┬─────────────┘
                                │  POST /api/info        (JSON metadata + formats)
                                │  GET  /api/download    (streamed file, 1080p / 250 MB cap)
                                ▼
                    ┌─────────────────────────┐
                    │  Render web service     │   FastAPI + uvicorn, native Python 3
                    │  backend/               │   yt-dlp + bundled ffmpeg/ffprobe/deno
                    └─────────────────────────┘
```

* **Two-step flow:** paste a URL → `POST /api/info` returns title, uploader, duration, thumbnail and
  a filtered list of formats → pick a quality → `GET /api/download` streams the file to disk.
* **One job at a time:** the download endpoint uses a semaphore and answers `503` with `Retry-After`
  while busy, so a 512 MB instance never runs two merges at once.
* **SSRF protection:** every URL is resolved and rejected unless every address is globally routable.
* **Format cache:** metadata is cached in memory for 15 minutes (max 100 entries, LRU).

```
yt-dlp-web/
├── frontend/                 Astro + Tailwind CSS + TypeScript, output: static
│   ├── public/               favicon, robots.txt, _headers (Cloudflare)
│   └── src/
│       ├── assets/           photography used by the heroes
│       ├── components/       Header, Footer, Hero, DownloadForm, SiteCard, icons…
│       ├── data/             sites.ts, faq.ts (all copy lives here)
│       ├── layouts/Base.astro
│       ├── lib/api.ts        typed backend client
│       ├── pages/            index, supported-sites, faq, about, 404
│       └── styles/global.css design tokens + layout motifs
└── backend/                  FastAPI service
    ├── main.py
    ├── requirements.txt
    ├── build.sh              installs deps + downloads static ffmpeg/ffprobe/deno
    └── bin/                  created by build.sh (git-ignored)
```

## Local development

**Frontend** (Node 20+):

```bash
cd frontend
npm install
cp .env.example .env          # then set PUBLIC_API_URL
npm run dev                   # http://localhost:4321
npm run build                 # astro check && astro build -> dist/
```

**Backend** (Python 3.12):

```bash
cd backend
python -m venv .venv
source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
curl http://localhost:8000/health
```

`ffmpeg` and `deno` are optional locally. `/health` reports whether yt-dlp can find them:

```json
{ "status": "ok", "ffmpeg": true, "ffprobe": true, "deno": false }
```

Without ffmpeg, single-file formats still download but separate video+audio streams cannot be merged.
On Render they are downloaded by `build.sh` into `backend/bin/`.

### Environment variables

| Variable | Where | Example | Purpose |
| --- | --- | --- | --- |
| `PUBLIC_API_URL` | frontend (build time) | `https://ytdlp-api.onrender.com` | Base URL of the backend. No trailing slash. |
| `PUBLIC_SITE_URL` | frontend (build time) | `https://yt-dlp-web.pages.dev` | Optional. Enables canonical tags and the generated sitemap. |
| `ALLOWED_ORIGINS` | backend | `https://yt-dlp-web.pages.dev,https://example.com` | Comma-separated CORS allow-list. Defaults to `http://localhost:4321`. |
| `PYTHON_VERSION` | backend (Render) | `3.12.8` | Python runtime version. |
| `ENABLE_DOCS` | backend | `1` | Optional. Serves `/docs` and `/redoc` (off by default). |

No secrets are required and none belong in the repository.

## Deploying the backend to Render

1. New → **Web Service**, connect this repository.
2. **Language:** Python 3 (native runtime, no Docker).
3. **Root directory:** `backend`
4. **Build command:** `chmod +x build.sh && ./build.sh`
5. **Start command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
6. **Health check path:** `/health`
7. Environment: `PYTHON_VERSION=3.12.8` and
   `ALLOWED_ORIGINS=https://your-project.pages.dev,https://your-domain.com`
8. Deploy, then check `https://<service>.onrender.com/health` returns `200` with `"status": "ok"`.

`build.sh` installs the Python dependencies, then downloads static Linux binaries for `ffmpeg`,
`ffprobe` (BtbN builds) and `deno` (used by `yt-dlp[default]`) into `backend/bin/`. It is idempotent:
existing working binaries are reused.

## Deploying the frontend to Cloudflare Pages

1. Pages → **Create a project** → connect this repository.
2. **Framework preset:** Astro · **Root directory:** `frontend`
3. **Build command:** `npm run build` · **Output directory:** `dist`
4. Node 20 or newer (see `frontend/.nvmrc`).
5. Environment variable: `PUBLIC_API_URL=https://<service>.onrender.com`
   (optionally `PUBLIC_SITE_URL=https://<project>.pages.dev`).
6. Deploy.

### CORS and CSP

`_headers` cannot read environment variables, so after the backend URL is known edit
`frontend/public/_headers` and replace the placeholder origin in `connect-src`:

```
connect-src 'self' https://your-service.onrender.com;
```

Then add the same Pages origin to `ALLOWED_ORIGINS` on Render and redeploy both sides.

## Free-tier caveats

* **Cold starts:** the Render instance sleeps after 15 minutes of inactivity. The first request can
  take up to a minute; the UI warms the service on the first focus/paste and shows a “waking up”
  notice after 4 seconds.
* **One download at a time:** a second concurrent download gets `503` with `Retry-After: 30`.
* **Caps:** output is limited to **1080p** and **250 MB** per file to keep memory and bandwidth
  inside the free tier.
* **No storage:** files live in a temporary directory and are deleted as soon as the response
  finishes. Nothing is logged beyond URLs at INFO level.

## Legal

This is an unofficial interface and is not affiliated with the yt-dlp project. yt-dlp is released
into the public domain under the Unlicense. Only download content you own or have permission to
download, and respect each site's terms of service and the rights of copyright holders.
