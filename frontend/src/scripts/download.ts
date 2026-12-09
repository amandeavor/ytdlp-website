import {
  ApiError,
  fetchInfo,
  formatBytes,
  formatDuration,
  isConfigured,
  prepareDownload,
  prewarm,
  saveDownload,
  type FormatOption,
  type InfoResponse,
} from '../lib/api';

const COLD_START_DELAY_MS = 4000;
const INFO_TIMEOUT_MS = 90_000;
const PREPARE_TIMEOUT_MS = 620_000;

const REQUIRED_IDS = [
  'dl-form',
  'dl-url',
  'dl-submit',
  'dl-submit-label',
  'dl-status',
  'dl-result',
  'dl-formats',
  'dl-format-form',
  'dl-file',
  'dl-note',
] as const;

type MessageKind = 'info' | 'warn' | 'error';

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function isMounted(): boolean {
  return REQUIRED_IDS.every((id) => document.getElementById(id) !== null);
}

function normaliseUrl(raw: string): string | null {
  const value = raw.trim();
  if (value.length === 0 || value.length > 2048) return null;

  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username.length > 0 || parsed.password.length > 0) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function initDownloadForm(): void {
  if (!isMounted()) return;

  const form = el<HTMLFormElement>('dl-form');
  const input = el<HTMLInputElement>('dl-url');
  const submit = el<HTMLButtonElement>('dl-submit');
  const submitLabel = el<HTMLSpanElement>('dl-submit-label');
  const status = el<HTMLDivElement>('dl-status');
  const result = el<HTMLElement>('dl-result');
  const thumb = el<HTMLImageElement>('dl-thumb');
  const titleEl = el<HTMLHeadingElement>('dl-title');
  const metaEl = el<HTMLParagraphElement>('dl-meta');
  const formatsEl = el<HTMLDivElement>('dl-formats');
  const formatForm = el<HTMLFormElement>('dl-format-form');
  const fileButton = el<HTMLButtonElement>('dl-file');
  const note = el<HTMLParagraphElement>('dl-note');

  let info: InfoResponse | null = null;
  let sourceUrl = '';
  let selected: FormatOption | null = null;
  let prewarmed = false;
  let controller: AbortController | null = null;
  let downloading = false;

  const warm = (): void => {
    if (prewarmed) return;
    prewarmed = true;
    prewarm();
  };

  input.addEventListener('focus', warm);
  input.addEventListener('paste', warm);

  function clearStatus(): void {
    status.replaceChildren();
  }

  function showMessage(text: string, kind: MessageKind = 'info', onRetry?: () => void): void {
    const message = document.createElement('p');
    message.className =
      kind === 'error'
        ? 'dl-msg dl-msg--error'
        : kind === 'warn'
          ? 'dl-msg dl-msg--warn'
          : 'dl-msg';
    message.textContent = text;
    status.append(message);

    if (onRetry) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'arrow-link';
      retry.textContent = 'Try again';
      retry.addEventListener('click', onRetry);
      status.append(retry);
    }
  }

  function showPending(text: string): void {
    clearStatus();
    const message = document.createElement('p');
    message.className = 'dl-msg';
    message.textContent = text;

    const bar = document.createElement('div');
    bar.className = 'dl-bar';
    bar.setAttribute('aria-hidden', 'true');
    const filler = document.createElement('span');
    bar.append(filler);

    status.append(message, bar);
  }

  function setSubmitting(busy: boolean): void {
    submit.disabled = busy;
    submitLabel.textContent = busy ? 'Reading…' : 'Download';
    form.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function setSelected(option: FormatOption): void {
    selected = option;
    const radios = formatsEl.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    for (const radio of radios) {
      radio.checked = radio.value === option.format_id;
    }
  }

  function render(next: InfoResponse, url: string): void {
    info = next;
    sourceUrl = url;
    selected = null;

    titleEl.textContent = next.title;

    const parts: string[] = [];
    if (next.uploader) parts.push(next.uploader);
    const duration = formatDuration(next.duration);
    if (duration) parts.push(duration);
    parts.push(`${next.formats.length} options`);
    metaEl.textContent = parts.join('  ·  ');

    const thumbSource = typeof next.thumbnail === 'string' ? next.thumbnail : '';
    if (thumbSource.startsWith('https://') || thumbSource.startsWith('http://')) {
      thumb.src = thumbSource;
      thumb.alt = `Thumbnail for ${next.title}`;
      thumb.hidden = false;
    } else {
      thumb.removeAttribute('src');
      thumb.alt = '';
      thumb.hidden = true;
    }

    formatsEl.replaceChildren();
    note.textContent = '';
    fileButton.disabled = false;

    const options = next.formats.slice(0, 40);

    for (const option of options) {
      const row = document.createElement('label');
      row.className = 'fmt';

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'format';
      radio.value = option.format_id;
      radio.addEventListener('change', () => {
        selected = option;
      });

      const [head, ...rest] = option.label.split(' · ');
      const size = rest.length > 0 && rest[rest.length - 1]?.startsWith('~') ? rest.pop() : null;

      const name = document.createElement('span');
      name.className = 'fmt-name';
      name.textContent = head ?? option.label;

      row.append(radio, name);

      if (rest.length > 0) {
        const meta = document.createElement('span');
        meta.className = 'fmt-meta';
        meta.textContent = rest.join(' · ');
        row.append(meta);
      }

      const sizeEl = document.createElement('span');
      sizeEl.className = 'fmt-size';
      sizeEl.textContent = size ?? '';
      row.append(sizeEl);

      formatsEl.append(row);
    }

    const preferred = options.find((option) => option.has_video && option.has_audio) ?? options[0];
    if (preferred) setSelected(preferred);

    result.hidden = false;
  }

  async function run(): Promise<void> {
    clearStatus();

    if (!isConfigured()) {
      showMessage(
        'This deployment has no backend URL configured (PUBLIC_API_URL), so downloads are unavailable.',
        'error',
      );
      return;
    }

    const url = normaliseUrl(input.value);
    if (url === null) {
      showMessage('Enter a valid video link that starts with http:// or https://.', 'error');
      input.focus();
      return;
    }

    controller?.abort();
    const request = new AbortController();
    controller = request;

    const timeout = window.setTimeout(() => request.abort(), INFO_TIMEOUT_MS);
    const coldTimer = window.setTimeout(() => {
      const warning = document.createElement('p');
      warning.className = 'dl-msg dl-msg--warn';
      warning.textContent = 'Waking up the server — this can take up to a minute on first use…';
      status.append(warning);
    }, COLD_START_DELAY_MS);

    setSubmitting(true);
    showPending('Reading the link…');

    try {
      const data = await fetchInfo(url, request.signal);
      clearStatus();
      render(data, url);
    } catch (error) {
      clearStatus();
      const message =
        error instanceof ApiError ? error.message : "Couldn't reach the server. Try again.";
      showMessage(message, 'error', () => {
        void run();
      });
    } finally {
      window.clearTimeout(timeout);
      window.clearTimeout(coldTimer);
      setSubmitting(false);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run();
  });

  async function startDownload(): Promise<void> {
    if (selected === null || sourceUrl.length === 0 || downloading) return;

    const option = selected;
    downloading = true;
    fileButton.disabled = true;
    note.textContent = 'Preparing your file on the server… this can take a moment.';

    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), PREPARE_TIMEOUT_MS);

    try {
      const prepared = await prepareDownload(sourceUrl, option, request.signal);
      saveDownload(prepared);

      const size = formatBytes(prepared.size);
      note.textContent = size
        ? `${size} sent to your downloads — check your browser’s download list.`
        : 'Your download has started — check your browser’s download list.';
    } catch (error) {
      note.textContent = '';
      const message =
        error instanceof ApiError ? error.message : 'The download failed. Please try again.';
      showMessage(message, 'error', () => {
        void startDownload();
      });
    } finally {
      window.clearTimeout(timeout);
      downloading = false;
      fileButton.disabled = false;
    }
  }

  formatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (info === null || selected === null || sourceUrl.length === 0) return;
    void startDownload();
  });

  if (!isConfigured()) {
    showMessage(
      'This deployment has no backend URL configured (PUBLIC_API_URL), so downloads are unavailable.',
      'warn',
    );
  }
}
