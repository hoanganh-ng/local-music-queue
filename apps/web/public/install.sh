#!/bin/bash
set -euo pipefail

readonly snap_brave="/snap/bin/brave"
readonly os_release="/etc/os-release"
readonly releases="https://github.com/hoanganh-ng/local-music-queue/releases"

fail() {
  echo "$1" >&2
  exit 1
}

debian_or_ubuntu() {
  local line
  [[ -r "$os_release" ]] || return 1
  while IFS= read -r line; do
    case "$line" in
      ID=ubuntu|ID=debian|'ID="ubuntu"'|'ID="debian"') return 0 ;;
    esac
  done < "$os_release"
  return 1
}

missing_package() {
  if debian_or_ubuntu; then
    missing+=("Install $1 with: sudo apt install $2")
  else
    missing+=("Install $1 ($2).")
  fi
}

requirements() {
  local tool
  local -a missing=()
  [[ "$(id -u)" =~ ^[1-9][0-9]*$ ]] || fail "Run this as yourself, not as root."
  [[ "$(uname -s)" == Linux ]] || missing+=("This player needs Linux.")
  case "$(uname -m)" in
    x86_64) processor=x64 ;;
    aarch64) processor=arm64 ;;
    *) missing+=("Use a 64-bit machine (x86_64 or aarch64).") ;;
  esac
  if ! systemctl --user show-environment >/dev/null 2>&1 || [[ -z "${XDG_RUNTIME_DIR:-}" ]]; then
    missing+=("Sign in on a machine with systemd user services.")
  fi
  for tool in curl tar gzip; do
    command -v "$tool" >/dev/null || missing_package "$tool" "$tool"
  done
  command -v sha256sum >/dev/null || missing_package sha256sum coreutils
  command -v flock >/dev/null || missing_package flock util-linux
  if ! command -v brave-browser >/dev/null && [[ ! -x "$snap_brave" ]]; then
    if debian_or_ubuntu; then
      missing+=("Install Brave with: sudo snap install brave")
    else
      missing+=("Install Brave (brave-browser).")
    fi
  fi
  command -v Xvfb >/dev/null || missing_package Xvfb xvfb
  if (( ${#missing[@]} )); then
    printf '%s\n' "${missing[@]}" >&2
    exit 1
  fi
}

local_address() {
  [[ "$1" =~ ^http://127\.0\.0\.1(:[0-9]+)?(/|$) ]]
}

check_address() {
  [[ "$1" == https://* ]] || { local_address "$base" && local_address "$1"; } ||
    fail "Unsafe release address."
}

# Check each redirect before following it. Only the local test server may use HTTP.
request() {
  local protocol='=https'
  check_address "$1"
  if local_address "$1"; then protocol='=http'; fi
  curl --disable --globoff --fail --silent --show-error --connect-timeout 15 \
    --speed-limit 1000 --speed-time 30 \
    --proto "$protocol" --proto-redir "$protocol" \
    --output "$2" --write-out '%{redirect_url}' -- "$1"
}

newest() {
  local target
  target="$(request "$base/latest" /dev/null)" || fail "Could not find the newest release."
  [[ -n "$target" ]] || fail "Could not find the newest release."
  check_address "$target"
  [[ "$target" =~ ^[^?#]+/tag/player-v([^/]+)$ ]] || fail "Could not find the newest release."
  printf '%s\n' "${BASH_REMATCH[1]}"
}

download() {
  local url="$1" target hop
  for hop in 0 1 2 3 4 5; do
    target="$(request "$url" "$2")" || fail "Could not download $2."
    [[ -n "$target" ]] || return 0
    url="$target"
  done
  fail "Too many release redirects."
}

verify() {
  local hash name
  while read -r hash name; do
    if [[ "$name" == "$1" && "$hash" =~ ^[0-9a-fA-F]{64}$ ]]; then
      printf '%s  %s\n' "$hash" "$1" | sha256sum --check --status || fail "The release checksum did not match."
      return
    fi
  done < SHA256SUMS
  fail "No matching release checksum."
}

install() {
  local archive="player-linux-$processor.tar.gz" url="$base/download/player-v$version"
  echo "Downloading Mueue player $version..."
  download "$url/SHA256SUMS" SHA256SUMS
  download "$url/$archive" "$archive"
  echo "Checking and unpacking the player..."
  verify "$archive"
  mkdir player
  tar --no-same-owner -xzf "$archive" -C player
  cd ./player
  [[ -f version && "$(<version)" == "$version" ]] ||
    fail "The release does not hold version $version."
  ./node --version >/dev/null 2>&1 || fail "This version of Node.js does not run on this computer."
  echo "Installing the player and waiting for it to start..."
  ./node program.js install </dev/null
}

main() {
  requirements
  unset CDPATH
  exec 9>"${XDG_RUNTIME_DIR:?}/mueue.lock"
  flock -n 9 || fail "An update is running. Try again in a minute."
  local base="${MUSIC_QUEUE_RELEASES:-$releases}" version="${MUSIC_QUEUE_VERSION:-}"
  check_address "$base"
  if [[ -z "$version" ]]; then
    echo "Finding the newest release..."
    version="$(newest)"
  fi
  [[ "$version" =~ ^[0-9]{1,4}(\.[0-9]{1,4}){2}$ ]] || fail "Invalid player version."
  work="$(mktemp -d)"
  trap 'rm -rf -- "$work"' EXIT
  (cd "$work" && install)
}

main
