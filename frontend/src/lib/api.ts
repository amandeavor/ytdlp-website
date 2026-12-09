const rawBase = String(import.meta.env.PUBLIC_API_URL ?? '').trim();

/** Base URL of the FastAPI backend, without a trailing slash. */
export const API_BASE = rawBase.replace(/\/+$/, '');

export interface FormatOption {
  format_id: string;
  label: string;
  ext?: string;
  height?: number | null;
  filesize?: number | null;
  has_video: boolean;
  has_audio: boolean;
}

export interface InfoResponse {
  title: string;
  uploader: string | null;
  duration: number | null;
  thumbnail: string | null;
  webpage_url: string;
  formats: FormatOption[];
}

interface ApiErrorBody {
  detail?: unknown;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** True when a backend URL was configured at build time. */
export function isConfigured(): boolean {
  return API_BASE.length > 0;
}

function detailFrom(body: unknown): string {
  if (typeof body !== 'object' || body === null) return '';
  const detail = (body as ApiErrorBody).detail;
  return typeof detail === 'string' ? detail.trim() : '';
}

function messageForStatus(status: number, detail: string): string {
  if (status === 400 || status === 422) {
    return detail || 'That link could not be read. Check the URL and try again.';
  }
  if (status === 413) {
    return 'This file is larger than the 250 MB limit.';
  }
  if (status === 429 || status === 503) {
    return 'The server is busy with another download. Please try again in a minute.';
  }
  if (status === 504) {
    return 'The server took too long to read that link. Please try again.';
  }
  if (status >= 500) {
    return 'Something went wrong on the server. Please try again shortly.';
  }
  return detail || 'Something went wrong. Please try again.';
}

/**
 * Wake the backend before the user submits, so a cold Render instance has a
 * head start. Fire and forget: failures are intentionally ignored.
 */
export function prewarm(): void {
  if (!isConfigured()) return;
  void fetch(`${API_BASE}/health`, { method: 'GET', keepalive: true, mode: 'cors' }).catch(
    () => undefined,
  );
}

export async function fetchInfo(url: string, signal: AbortSignal): Promise<InfoResponse> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE}/api/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
      mode: 'cors',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('The server took too long to answer. Please try again.', 0);
    }
    throw new ApiError("Couldn't reach the server. Try again.", 0);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const parsed: unknown = await response.json();
      detail = detailFrom(parsed);
    } catch {
      detail = '';
    }
    throw new ApiError(messageForStatus(response.status, detail), response.status);
  }

  const data = (await response.json()) as InfoResponse;

  if (typeof data !== 'object' || data === null || !Array.isArray(data.formats)) {
    throw new ApiError('The server sent an unexpected response. Please try again.', response.status);
  }

  return data;
}

/** Pick the format id to send, pairing DASH video with the best audio stream. */
export function resolveFormatId(option: FormatOption): string {
  if (option.has_video && !option.has_audio) {
    return `${option.format_id}+bestaudio/${option.format_id}`;
  }
  return option.format_id;
}

export interface PreparedDownload {
  /** Single-use URL the browser can stream straight to disk. */
  url: string;
  filename: string;
  size: number | null;
}

/**
 * Ask the backend to fetch the file and hold it behind a single-use ticket.
 *
 * The bytes never pass through this page: only this small JSON answer does.
 * Handing the ticket to the browser's own downloader means a 250 MB file
 * streams to disk instead of being buffered in JavaScript memory, which is
 * what used to break downloads on a phone.
 */
export async function prepareDownload(
  sourceUrl: string,
  option: FormatOption,
  signal: AbortSignal,
): Promise<PreparedDownload> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: sourceUrl, format_id: resolveFormatId(option) }),
      signal,
      mode: 'cors',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('The download took too long. Please try again.', 0);
    }
    throw new ApiError("Couldn't reach the server. Try again.", 0);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const parsed: unknown = await response.json();
      detail = detailFrom(parsed);
    } catch {
      detail = '';
    }
    throw new ApiError(messageForStatus(response.status, detail), response.status);
  }

  const data = (await response.json()) as { id?: unknown; filename?: unknown; size?: unknown };

  if (typeof data.id !== 'string' || data.id.length === 0) {
    throw new ApiError('The server sent an unexpected response. Please try again.', response.status);
  }

  return {
    url: `${API_BASE}/api/download/${encodeURIComponent(data.id)}`,
    filename:
      typeof data.filename === 'string' && data.filename.length > 0
        ? data.filename
        : `video.${option.ext ?? 'mp4'}`,
    size: typeof data.size === 'number' && data.size > 0 ? data.size : null,
  };
}

/** Hand a prepared ticket to the browser so it streams the file to disk. */
export function saveDownload(prepared: PreparedDownload): void {
  const link = document.createElement('a');
  link.href = prepared.url;
  link.download = prepared.filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
}

export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 100) return `${Math.round(mb)} MB`;
  if (mb >= 10) return `${mb.toFixed(0)} MB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number): string => value.toString().padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}
