#!/usr/bin/env bash
# Render build script: install Python deps and fetch static ffmpeg/ffprobe/deno
# binaries into ./bin so the free instance never needs system packages.
set -euo pipefail

cd "$(dirname "$0")"

if command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
else
  PYTHON_BIN="python"
fi

echo "==> Installing Python dependencies"
"$PYTHON_BIN" -m pip install --upgrade pip
"$PYTHON_BIN" -m pip install -r requirements.txt

mkdir -p bin

FFMPEG_URL="https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz"
DENO_URL="https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip"

if [ -x "bin/ffmpeg" ] && [ -x "bin/ffprobe" ] && ./bin/ffmpeg -version >/dev/null 2>&1; then
  echo "==> ffmpeg and ffprobe already present"
else
  echo "==> Downloading ffmpeg"
  work_dir="$(mktemp -d)"
  trap 'rm -rf "$work_dir"' EXIT

  curl -fsSL --retry 3 -o "$work_dir/ffmpeg.tar.xz" "$FFMPEG_URL"
  tar -xJf "$work_dir/ffmpeg.tar.xz" -C "$work_dir"

  ffmpeg_src="$(find "$work_dir" -type f -name ffmpeg -print -quit)"
  ffprobe_src="$(find "$work_dir" -type f -name ffprobe -print -quit)"

  if [ -z "$ffmpeg_src" ] || [ -z "$ffprobe_src" ]; then
    echo "ffmpeg archive did not contain the expected binaries" >&2
    exit 1
  fi

  cp "$ffmpeg_src" bin/ffmpeg
  cp "$ffprobe_src" bin/ffprobe
  chmod +x bin/ffmpeg bin/ffprobe

  rm -rf "$work_dir"
  trap - EXIT
fi

if [ -x "bin/deno" ] && ./bin/deno --version >/dev/null 2>&1; then
  echo "==> deno already present"
else
  echo "==> Downloading deno"
  work_dir="$(mktemp -d)"
  trap 'rm -rf "$work_dir"' EXIT

  curl -fsSL --retry 3 -o "$work_dir/deno.zip" "$DENO_URL"
  "$PYTHON_BIN" -m zipfile -e "$work_dir/deno.zip" "$work_dir"

  cp "$work_dir/deno" bin/deno
  chmod +x bin/deno

  rm -rf "$work_dir"
  trap - EXIT
fi

echo "==> Verifying binaries"
./bin/ffmpeg -version | head -1
./bin/deno --version | head -1

echo "==> Build complete"
