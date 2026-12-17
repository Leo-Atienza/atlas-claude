#!/usr/bin/env bash
# Fetch Atkinson Hyperlegible Next + Mono (SIL OFL) into assets/engine/fonts so build.py can embed them as base64.
# Without them the page falls back to the system font stack, which is fine for QA but worse for reading.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HERE/../engine/fonts"
mkdir -p "$DEST" && cd "$DEST"
npm pack @fontsource/atkinson-hyperlegible-next@5.3.0 @fontsource/atkinson-hyperlegible-mono@5.3.0 >/dev/null
for t in fontsource-atkinson-hyperlegible-*-5.3.0.tgz; do
  tar xzf "$t" --strip-components=2 --wildcards 'package/files/*-latin-[47]00-*.woff2'
done
tar xzf fontsource-atkinson-hyperlegible-next-5.3.0.tgz -O package/LICENSE > OFL-atkinson-next.txt
tar xzf fontsource-atkinson-hyperlegible-mono-5.3.0.tgz -O package/LICENSE > OFL-atkinson-mono.txt
rm -f fontsource-*.tgz
ls -1 "$DEST"
