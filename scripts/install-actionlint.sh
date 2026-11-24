#!/bin/sh
# Download a pinned actionlint binary (no package manager). Usage: scripts/install-actionlint.sh [dest-dir]
set -eu
DEST="${1:-/tmp/actionlint-bin}"
VER="1.7.7"
OS="$(uname -s | tr 'A-Z' 'a-z')"
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) echo "unsupported arch $ARCH" >&2; exit 1 ;;
esac
URL="https://github.com/rhysd/actionlint/releases/download/v${VER}/actionlint_${VER}_${OS}_${ARCH}.tar.gz"
mkdir -p "$DEST"
TMP="$(mktemp -d)"
# curl follows redirects; file is a public GitHub release, not a secret.
curl -fsSL "$URL" -o "$TMP/actionlint.tgz"
# Pinned sha256 from the v1.7.7 release checksums file; refuse a mismatched download.
case "${OS}_${ARCH}" in
  linux_amd64) SUM=023070a287cd8cccd71515fedc843f1985bf96c436b7effaecce67290e7e0757 ;;
  linux_arm64) SUM=401942f9c24ed71e4fe71b76c7d638f66d8633575c4016efd2977ce7c28317d0 ;;
  darwin_amd64) SUM=28e5de5a05fc558474f638323d736d822fff183d2d492f0aecb2b73cc44584f5 ;;
  darwin_arm64) SUM=2693315b9093aeacb4ebd91a993fea54fc215057bf0da2659056b4bc033873db ;;
  *) echo "no pinned checksum for ${OS}_${ARCH}" >&2; exit 1 ;;
esac
if command -v sha256sum >/dev/null 2>&1; then GOT="$(sha256sum "$TMP/actionlint.tgz" | cut -d' ' -f1)"; else GOT="$(shasum -a 256 "$TMP/actionlint.tgz" | cut -d' ' -f1)"; fi
[ "$GOT" = "$SUM" ] || { echo "actionlint checksum mismatch" >&2; exit 1; }
tar -xzf "$TMP/actionlint.tgz" -C "$TMP" actionlint
install -m 0755 "$TMP/actionlint" "$DEST/actionlint"
rm -rf "$TMP"
echo "$DEST/actionlint"
