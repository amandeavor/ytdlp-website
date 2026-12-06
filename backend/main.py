"""FastAPI backend for the yt-dlp web interface.

Runs yt-dlp in worker threads, keeps memory small enough for a 512 MB free tier
instance, and never lets user input reach a shell.
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import mimetypes
import os
import re
import shutil
import socket
import tempfile
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator
from urllib.parse import quote, urlparse

# ffmpeg/ffprobe/deno are downloaded into ./bin by build.sh. They must be on PATH
# before yt-dlp is imported so its post-processors can find them.
BIN_DIR = Path(__file__).resolve().parent / "bin"
os.environ["PATH"] = f"{BIN_DIR}{os.pathsep}{os.environ.get('PATH', '')}"

import yt_dlp  # noqa: E402
from fastapi import FastAPI, HTTPException, Query, Request  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402
from starlette.background import BackgroundTask  # noqa: E402
from yt_dlp.utils import DownloadError, ExtractorError  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("ytdlp-web")

MAX_FILESIZE = 250 * 1024 * 1024
MAX_HEIGHT = 1080
MAX_FORMATS = 20
INFO_TIMEOUT_SECONDS = 45
DOWNLOAD_TIMEOUT_SECONDS = 600
INFO_CACHE_TTL_SECONDS = 15 * 60
INFO_CACHE_MAX_ENTRIES = 100
STALE_TEMP_SECONDS = 30 * 60
BEST_FORMAT_ID = "best[height<=1080]/bestvideo[height<=1080]+bestaudio/best"

FORMAT_ID_RE = re.compile(r"^[A-Za-z0-9_+./\[\]<>=,-]+$")
ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")
UNSAFE_FILENAME_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')
PATH_FRAGMENT_RE = re.compile(r"(?:/[\w.\-]+){3,}")

# Anything that is not globally routable is refused: SSRF protection.
BLOCKED_NETWORKS = tuple(
    ipaddress.ip_network(network)
    for network in (
        "0.0.0.0/8",
        "10.0.0.0/8",
        "100.64.0.0/10",
        "127.0.0.0/8",
        "169.254.0.0/16",
        "172.16.0.0/12",
        "192.0.0.0/24",
        "192.0.2.0/24",
        "192.168.0.0/16",
        "198.18.0.0/15",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
        "::/128",
        "::1/128",
        "64:ff9b::/96",
        "100::/64",
        "2001:db8::/32",
        "fc00::/7",
        "fe80::/10",
        "ff00::/8",
    )
)

INFO_SEMAPHORE = asyncio.Semaphore(2)
DOWNLOAD_SEMAPHORE = asyncio.Semaphore(1)

INFO_CACHE: "OrderedDict[str, tuple[float, dict[str, Any]]]" = OrderedDict()


# --------------------------------------------------------------------------- #
# Cache
# --------------------------------------------------------------------------- #
def _cache_get(key: str) -> dict[str, Any] | None:
    entry = INFO_CACHE.get(key)
    if entry is None:
        return None

    expires_at, payload = entry
    if expires_at <= time.monotonic():
        INFO_CACHE.pop(key, None)
        return None

    INFO_CACHE.move_to_end(key)
    return payload


def _cache_set(key: str, payload: dict[str, Any]) -> None:
    INFO_CACHE[key] = (time.monotonic() + INFO_CACHE_TTL_SECONDS, payload)
    INFO_CACHE.move_to_end(key)

    while len(INFO_CACHE) > INFO_CACHE_MAX_ENTRIES:
        INFO_CACHE.popitem(last=False)


def _cache_key(url: str) -> str:
    return url.split("#", 1)[0].strip()


def _purge_cache() -> None:
    now = time.monotonic()
    for key in [k for k, (expires_at, _) in INFO_CACHE.items() if expires_at <= now]:
        INFO_CACHE.pop(key, None)
    while len(INFO_CACHE) > INFO_CACHE_MAX_ENTRIES:
        INFO_CACHE.popitem(last=False)


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #
def _check_address(raw_ip: str) -> None:
    address = ipaddress.ip_address(raw_ip.split("%", 1)[0])

    for network in BLOCKED_NETWORKS:
        if address.version == network.version and address in network:
            raise HTTPException(
                status_code=400,
                detail="That link points to a private or reserved address.",
            )

    if not address.is_global:
        raise HTTPException(
            status_code=400,
            detail="That link points to a private or reserved address.",
        )


def _validate_url(raw: str) -> str:
    """Validate a user supplied URL and resolve it, rejecting non public hosts."""
    value = (raw or "").strip()

    if not value:
        raise HTTPException(status_code=400, detail="A video link is required.")
    if len(value) > 2048:
        raise HTTPException(status_code=400, detail="That link is too long.")

    parsed = urlparse(value)

    if parsed.scheme not in {"http", "https"}:
        raise HTTPException(status_code=400, detail="Only http and https links are supported.")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="Links with credentials are not supported.")

    host = parsed.hostname
    if not host:
        raise HTTPException(status_code=400, detail="That link has no host name.")

    try:
        infos = socket.getaddrinfo(host, None)
    except (socket.gaierror, UnicodeError, ValueError):
        raise HTTPException(status_code=400, detail="That link could not be resolved.") from None

    if not infos:
        raise HTTPException(status_code=400, detail="That link could not be resolved.")

    for info in infos:
        _check_address(str(info[4][0]))

    return value


def _validate_format_id(format_id: str) -> str:
    if not format_id or len(format_id) > 200:
        raise HTTPException(status_code=400, detail="That quality selection is not valid.")
    if not FORMAT_ID_RE.fullmatch(format_id):
        raise HTTPException(status_code=400, detail="That quality selection is not valid.")
    return format_id


# --------------------------------------------------------------------------- #
# yt-dlp helpers
# --------------------------------------------------------------------------- #
def _clean_text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = " ".join(ANSI_RE.sub("", value).split())
    return cleaned or None


def _sanitise(message: str) -> str:
    text = ANSI_RE.sub("", message or "")
    text = PATH_FRAGMENT_RE.sub("", text)
    text = text.replace("ERROR:", "").strip()
    text = " ".join(text.split())
    return text[:200]


def _friendly_http_error(exc: Exception) -> HTTPException:
    message = _sanitise(str(exc))
    lowered = message.lower()

    if "unsupported url" in lowered or "no suitable" in lowered:
        return HTTPException(status_code=422, detail="This site or link isn't supported.")
    if "ffmpeg is not installed" in lowered or "merging of multiple formats" in lowered:
        return HTTPException(
            status_code=422,
            detail="This server cannot merge separate video and audio streams right now.",
        )
    if "private" in lowered or "sign in" in lowered or "login" in lowered:
        return HTTPException(
            status_code=422,
            detail="This video needs a signed-in session, which this tool cannot provide.",
        )
    return HTTPException(
        status_code=422,
        detail=message or "That link could not be read. Check the URL and try again.",
    )


def _human_size(bytes_value: float) -> str:
    megabytes = bytes_value / (1024 * 1024)
    if megabytes >= 1024:
        return f"{megabytes / 1024:.1f} GB"
    if megabytes >= 100:
        return f"{megabytes:.0f} MB"
    if megabytes >= 10:
        return f"{megabytes:.0f} MB"
    return f"{megabytes:.1f} MB"


def _extract_info(url: str) -> dict[str, Any]:
    options: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "noplaylist": True,
        "socket_timeout": 15,
        "extract_flat": False,
        "noprogress": True,
    }

    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=False)
    except (DownloadError, ExtractorError) as exc:
        raise _friendly_http_error(exc) from None

    if not isinstance(info, dict):
        raise HTTPException(status_code=422, detail="That link could not be read.")

    entries = info.get("entries")
    if isinstance(entries, list) and entries:
        first = entries[0]
        if isinstance(first, dict):
            info = first

    return info


def _build_format_item(fmt: dict[str, Any]) -> dict[str, Any] | None:
    ext = str(fmt.get("ext") or "").lower()
    if ext in {"mhtml", "none", ""}:
        return None

    vcodec = fmt.get("vcodec")
    acodec = fmt.get("acodec")
    has_video = bool(vcodec) and vcodec != "none"
    has_audio = bool(acodec) and acodec != "none"

    if not has_video and not has_audio:
        return None

    height = fmt.get("height")
    height_value = int(height) if isinstance(height, (int, float)) and height > 0 else None
    if height_value is not None and height_value > MAX_HEIGHT:
        return None

    filesize = fmt.get("filesize") or fmt.get("filesize_approx")
    filesize_value = int(filesize) if isinstance(filesize, (int, float)) and filesize > 0 else None
    if filesize_value is not None and filesize_value > MAX_FILESIZE:
        return None

    format_id = fmt.get("format_id")
    if not isinstance(format_id, str) or not format_id:
        return None

    if has_video:
        label = f"{height_value}p" if height_value else "Video"
        label = f"{label} · {ext.upper()}"
        if not has_audio:
            label = f"{label} (video only)"
    else:
        label = f"Audio only · {ext.upper()}"

    if filesize_value:
        label = f"{label} · ~{_human_size(filesize_value)}"

    return {
        "format_id": format_id,
        "label": label,
        "ext": ext,
        "height": height_value,
        "filesize": filesize_value,
        "has_video": has_video,
        "has_audio": has_audio,
    }


def _select_formats(raw_formats: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_formats, list):
        return []

    seen: set[tuple[int | None, str, bool]] = set()
    video: list[dict[str, Any]] = []
    audio: list[dict[str, Any]] = []

    for raw_format in raw_formats:
        if not isinstance(raw_format, dict):
            continue

        item = _build_format_item(raw_format)
        if item is None:
            continue

        key = (item["height"], item["ext"], item["has_audio"])
        if key in seen:
            continue
        seen.add(key)

        if item["has_video"]:
            video.append(item)
        else:
            audio.append(item)

    video.sort(key=lambda entry: (entry["height"] or 0, entry["filesize"] or 0), reverse=True)
    audio.sort(key=lambda entry: (entry["filesize"] or 0), reverse=True)

    combined = video[: MAX_FORMATS - 3] + audio[:2]
    return combined[: MAX_FORMATS - 1]


def _build_info_payload(info: dict[str, Any], fallback_url: str) -> dict[str, Any]:
    thumbnail = info.get("thumbnail")
    thumbnail_url = thumbnail if isinstance(thumbnail, str) and thumbnail.startswith("http") else None

    duration = info.get("duration")
    duration_value = int(duration) if isinstance(duration, (int, float)) and duration > 0 else None

    webpage_url = info.get("webpage_url")
    webpage = webpage_url if isinstance(webpage_url, str) and webpage_url else fallback_url

    best = {
        "format_id": BEST_FORMAT_ID,
        "label": "Best available (up to 1080p)",
        "ext": "mp4",
        "height": MAX_HEIGHT,
        "filesize": None,
        "has_video": True,
        "has_audio": True,
    }

    formats = [best, *_select_formats(info.get("formats"))]

    return {
        "title": _clean_text(info.get("title")) or "Untitled video",
        "uploader": _clean_text(info.get("uploader") or info.get("channel")),
        "duration": duration_value,
        "thumbnail": thumbnail_url,
        "webpage_url": webpage,
        "formats": formats[:MAX_FORMATS],
    }


def _run_download(url: str, format_id: str, tmp_dir: str) -> tuple[Path, str]:
    options: dict[str, Any] = {
        "format": format_id,
        "merge_output_format": "mp4",
        "max_filesize": MAX_FILESIZE,
        "outtmpl": str(Path(tmp_dir) / "%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "restrictfilenames": True,
        "socket_timeout": 15,
        "concurrent_fragment_downloads": 1,
        "retries": 3,
    }

    # Only pin ffmpeg when build.sh produced the bundled binaries; otherwise let
    # yt-dlp discover ffmpeg on PATH (useful for local development).
    if (BIN_DIR / "ffmpeg").exists():
        options["ffmpeg_location"] = str(BIN_DIR)

    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
    except (DownloadError, ExtractorError) as exc:
        raise _friendly_http_error(exc) from None

    directory = Path(tmp_dir)
    complete_files = [
        path
        for path in directory.rglob("*")
        if path.is_file() and path.suffix not in {".part", ".ytdl", ".temp"}
    ]

    if not complete_files:
        raise HTTPException(status_code=413, detail="This file is larger than the 250 MB limit.")

    target = max(complete_files, key=lambda path: path.stat().st_size)

    if target.stat().st_size > MAX_FILESIZE:
        raise HTTPException(status_code=413, detail="This file is larger than the 250 MB limit.")

    title = _clean_text(info.get("title")) if isinstance(info, dict) else None
    return target, title or "video"


def _safe_filename(title: str, suffix: str) -> str:
    base = UNSAFE_FILENAME_RE.sub(" ", title)
    base = " ".join(base.split()).strip()[:120]
    extension = suffix if re.fullmatch(r"\.[A-Za-z0-9]{1,5}", suffix) else ".mp4"
    return f"{base or 'video'}{extension}"


def _media_type(path: Path) -> str:
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def _content_disposition(filename: str) -> str:
    """ASCII fallback plus an RFC 5987 encoded name for non-ASCII titles."""
    fallback = filename.encode("ascii", "replace").decode("ascii").replace("?", "_")
    fallback = fallback.replace('"', "'")
    encoded = quote(filename, safe="")
    return f"attachment; filename=\"{fallback}\"; filename*=utf-8''{encoded}"


def _cleanup_stale_tempdirs() -> None:
    root = Path(tempfile.gettempdir())
    cutoff = time.time() - STALE_TEMP_SECONDS

    try:
        candidates = list(root.glob("ytdlp_*"))
    except OSError:
        return

    for candidate in candidates:
        try:
            if candidate.is_dir() and candidate.stat().st_mtime < cutoff:
                shutil.rmtree(candidate, ignore_errors=True)
                logger.info("Removed stale temp dir %s", candidate)
        except OSError:
            continue


async def _finish_download(tmp_dir: str) -> None:
    await asyncio.to_thread(shutil.rmtree, tmp_dir, True)
    DOWNLOAD_SEMAPHORE.release()


# --------------------------------------------------------------------------- #
# App
# --------------------------------------------------------------------------- #
@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await asyncio.to_thread(_cleanup_stale_tempdirs)
    yield
    _purge_cache()


ENABLE_DOCS = os.environ.get("ENABLE_DOCS") == "1"

app = FastAPI(
    title="yt-dlp web backend",
    version="1.0.0",
    docs_url="/docs" if ENABLE_DOCS else None,
    redoc_url="/redoc" if ENABLE_DOCS else None,
    openapi_url="/openapi.json" if ENABLE_DOCS else None,
    lifespan=lifespan,
)

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "http://localhost:4321").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    expose_headers=["Content-Disposition"],
    allow_credentials=False,
)


class InfoRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


@app.exception_handler(RequestValidationError)
async def _validation_handler(_request: Request, _exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        {"detail": "That request was not valid. Check the link and try again."},
        status_code=422,
    )


@app.exception_handler(Exception)
async def _unhandled_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error: %s", exc)
    return JSONResponse(
        {"detail": "Something went wrong on the server. Please try again."},
        status_code=500,
    )


@app.get("/health")
async def health() -> dict[str, Any]:
    """Instant liveness probe. Never touches the network or yt-dlp."""
    return {
        "status": "ok",
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "ffprobe": shutil.which("ffprobe") is not None,
        "deno": shutil.which("deno") is not None,
    }


@app.post("/api/info")
async def api_info(payload: InfoRequest) -> dict[str, Any]:
    url = await asyncio.to_thread(_validate_url, payload.url)
    key = _cache_key(url)

    cached = _cache_get(key)
    if cached is not None:
        return cached

    async with INFO_SEMAPHORE:
        cached = _cache_get(key)
        if cached is not None:
            return cached

        try:
            info = await asyncio.wait_for(
                asyncio.to_thread(_extract_info, url),
                timeout=INFO_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            raise HTTPException(
                status_code=504,
                detail="The site took too long to respond. Please try again.",
            ) from None

    result = _build_info_payload(info, url)
    _cache_set(key, result)
    logger.info("Info resolved for %s", key)
    return result


@app.get("/api/download")
async def api_download(
    url: str = Query(min_length=1, max_length=2048),
    format_id: str = Query(min_length=1, max_length=200),
) -> FileResponse:
    if DOWNLOAD_SEMAPHORE.locked():
        raise HTTPException(
            status_code=503,
            detail="The server is busy with another download. Please try again in a minute.",
            headers={"Retry-After": "30"},
        )

    await DOWNLOAD_SEMAPHORE.acquire()

    tmp_dir: str | None = None
    handed_off = False

    try:
        checked_url = await asyncio.to_thread(_validate_url, url)
        _validate_format_id(format_id)

        tmp_dir = tempfile.mkdtemp(prefix="ytdlp_")

        try:
            path, title = await asyncio.wait_for(
                asyncio.to_thread(_run_download, checked_url, format_id, tmp_dir),
                timeout=DOWNLOAD_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            raise HTTPException(
                status_code=504,
                detail="That download took too long. Try a smaller format or another video.",
            ) from None

        if path.stat().st_size > MAX_FILESIZE:
            raise HTTPException(
                status_code=413,
                detail="This file is larger than the 250 MB limit.",
            )

        filename = _safe_filename(title, path.suffix)
        response = FileResponse(
            path,
            media_type=_media_type(path),
            headers={"Content-Disposition": _content_disposition(filename)},
            background=BackgroundTask(_finish_download, tmp_dir),
        )
        handed_off = True
        logger.info("Serving download %s (%s bytes)", path.name, path.stat().st_size)
        return response

    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Download failed: %s", exc)
        raise HTTPException(
            status_code=500,
            detail="The download failed. Please try again.",
        ) from None
    finally:
        if not handed_off:
            if tmp_dir is not None:
                shutil.rmtree(tmp_dir, ignore_errors=True)
            DOWNLOAD_SEMAPHORE.release()


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8000")),
    )
