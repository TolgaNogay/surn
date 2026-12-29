#!/usr/bin/env bash
set -euo pipefail

# Surn One-Line Installer (https://surn.dev)
RELEASE_REPO="TolgaNogay/surn-releases"
INSTALL_BIN="/usr/local/bin/surn"
DATA_DIR="${SURN_DATA_DIR:-/var/lib/surn}"
PORT="${SURN_PORT:-8000}"

BOLD='\033[1m'
CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
RESET='\033[0m'

print_banner() {
  printf "${CYAN}${BOLD}"
  cat <<'EOF'
  ____  _   _ ____  _   _       ____  _______     __
 / ___|| | | |  _ \| \ | |     |  _ \| ____\ \   / /
 \___ \| | | | |_) |  \| |     | | | |  _|  \ \ / / 
  ___) | |_| |  _ <| |\  |  _  | |_| | |___  \ V /  
 |____/ \___/|_| \_\_| \_| (_) |____/|_____|  \_/   
EOF
  printf "${RESET}\n"
  printf "${BOLD}Surn Self-Hosted Deployment & Infrastructure Panel${RESET}\n"
  printf "https://surn.dev\n\n"
}

log()  { printf "${CYAN}==>${RESET} %s\n" "$*"; }
ok()   { printf "${GREEN} ✓ ${RESET} %s\n" "$*"; }
warn() { printf "${YELLOW} ! ${RESET} %s\n" "$*"; }
fail() { printf "${RED} ✗ ${RESET} %s\n" "$*" >&2; exit 1; }

require_root() {
  if [ "${EUID:-$(id -u)}" -ne 0 ]; then
    if command -v sudo >/dev/null 2>&1; then
      SUDO="sudo"
    else
      fail "Please run as root or install sudo."
    fi
  else
    SUDO=""
  fi
}

detect_platform() {
  local raw_os raw_arch
  raw_os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  raw_arch="$(uname -m)"

  case "$raw_os" in
    linux)  OS="linux" ;;
    darwin) OS="darwin" ;;
    *)      fail "Unsupported OS: $raw_os" ;;
  esac

  case "$raw_arch" in
    x86_64|amd64)  ARCH="amd64" ;;
    aarch64|arm64) ARCH="arm64" ;;
    *)             fail "Unsupported architecture: $raw_arch" ;;
  esac

  ASSET="surn-${OS}-${ARCH}"
  ok "Detected platform: ${OS}/${ARCH}"
}

detect_ip() {
  PUBLIC_IP="$(curl -fsSL --max-time 4 https://api.ipify.org 2>/dev/null || true)"
  if [ -z "$PUBLIC_IP" ]; then
    PUBLIC_IP="$(curl -fsSL --max-time 4 https://ifconfig.me 2>/dev/null || true)"
  fi
  if [ -z "$PUBLIC_IP" ]; then
    PUBLIC_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  fi
  if [ -z "$PUBLIC_IP" ]; then
    PUBLIC_IP="127.0.0.1"
  fi
}

ensure_docker() {
  if command -v docker >/dev/null 2>&1; then
    ok "Docker is already installed (existing setup preserved)"
    return
  fi
  if [ "$OS" != "linux" ]; then
    warn "Docker not found. Please install Docker Desktop before deploying apps."
    return
  fi
  log "Installing Docker..."
  curl -fsSL https://get.docker.com | $SUDO sh
  $SUDO systemctl enable --now docker >/dev/null 2>&1 || true
  ok "Docker installed and running"
}

download_binary() {
  local base_url version_tag expected actual
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR:-}"' EXIT
  local tmp_dir="$TMP_DIR"

  version_tag="${SURN_VERSION:-latest}"
  if [ "$version_tag" = "latest" ]; then
    base_url="https://github.com/${RELEASE_REPO}/releases/latest/download"
  else
    case "$version_tag" in
      v*) ;;
      *)  version_tag="v${version_tag}" ;;
    esac
    base_url="https://github.com/${RELEASE_REPO}/releases/download/${version_tag}"
  fi

  log "Downloading ${ASSET} (${version_tag})..."
  if ! curl -fsSL "${base_url}/${ASSET}" -o "${tmp_dir}/${ASSET}"; then
    fail "Could not download ${ASSET} (${version_tag}). Verify the release exists at https://surn.dev or check SURN_VERSION."
  fi
  if ! curl -fsSL "${base_url}/checksums.txt" -o "${tmp_dir}/checksums.txt"; then
    fail "Could not download checksums.txt for ${version_tag}."
  fi

  expected="$(awk -v file="$ASSET" '$2 == file {print $1}' "${tmp_dir}/checksums.txt")"
  [ -n "$expected" ] || fail "SHA-256 checksum entry not found for ${ASSET} in checksums.txt."

  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "${tmp_dir}/${ASSET}" | awk '{print $1}')"
  else
    actual="$(shasum -a 256 "${tmp_dir}/${ASSET}" | awk '{print $1}')"
  fi
  [ "$expected" = "$actual" ] || fail "SHA-256 checksum mismatch for ${ASSET} (expected ${expected}, got ${actual})."
  ok "Verified SHA-256 checksum"

  local staged_bin
  staged_bin="$($SUDO mktemp "${INSTALL_BIN}.XXXXXX")"
  if ! $SUDO install -m 0755 "${tmp_dir}/${ASSET}" "$staged_bin"; then
    $SUDO rm -f "$staged_bin"
    fail "Could not stage the verified binary."
  fi
  if ! $SUDO mv -f "$staged_bin" "$INSTALL_BIN"; then
    $SUDO rm -f "$staged_bin"
    fail "Could not replace the installed binary."
  fi
  ok "Installed binary to ${INSTALL_BIN}"
}

setup_systemd() {
  $SUDO mkdir -p "$DATA_DIR"
  local bind_addr="${PANEL_BIND_HOST:-127.0.0.1}:${PORT}"
  if [ "$OS" != "linux" ] || ! command -v systemctl >/dev/null 2>&1; then
    warn "systemd not available; start manually with: SURN_ADDR=${bind_addr} SURN_DATA_DIR=${DATA_DIR} SURN_URL=${PANEL_URL} surn serve"
    return
  fi

  log "Configuring systemd service (surn.service)..."
  $SUDO tee /etc/systemd/system/surn.service >/dev/null <<EOF
[Unit]
Description=Surn Deployment & Infrastructure Panel
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=simple
Environment=SURN_ADDR=${bind_addr}
Environment=SURN_DATA_DIR=${DATA_DIR}
Environment=SURN_URL=${PANEL_URL}
ExecStart=${INSTALL_BIN} serve
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

  $SUDO systemctl daemon-reload
  $SUDO systemctl enable surn
  $SUDO systemctl restart surn
  ok "surn.service is active and running"
}

main() {
  print_banner
  require_root
  command -v curl >/dev/null 2>&1 || fail "curl is required."
  detect_platform
  [[ "$PORT" =~ ^[1-9][0-9]{0,4}$ ]] && (( PORT <= 65535 )) || fail "Invalid SURN_PORT"
  PANEL_URL="http://127.0.0.1:${PORT}"
  if [ -n "${SURN_URL:-}" ]; then
    [[ "$SURN_URL" =~ ^https://[a-zA-Z0-9.-]+/?$ ]] || fail "Use an HTTPS panel domain for SURN_URL"
    PANEL_URL="${SURN_URL%/}"
  else
    detect_ip
  fi
  ensure_docker
  PANEL_BIND_HOST="127.0.0.1"
  if [ -n "${SURN_URL:-}" ] && [ "$OS" = "linux" ]; then
    PANEL_BIND_HOST="$(docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || true)"
    [[ "$PANEL_BIND_HOST" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || fail "Could not determine the Docker bridge gateway for the HTTPS panel proxy."
    ok "Panel bound to the private Docker bridge (${PANEL_BIND_HOST}:${PORT}); HTTPS stays on the panel domain"
  fi
  download_binary
  setup_systemd

  local setup_url
  setup_url="$($SUDO env SURN_DATA_DIR="$DATA_DIR" SURN_URL="${PANEL_URL}" "$INSTALL_BIN" setup-link 2>/dev/null | grep -Eo 'https?://[^ ]+' | head -n 1 || true)"

  printf "\n${GREEN}${BOLD}Surn is ready!${RESET}\n"
  printf "  Panel URL   : ${BOLD}%s${RESET}\n" "$PANEL_URL"
  if [ -z "${SURN_URL:-}" ]; then
    printf "  Remote access via SSH: ssh -N -L 127.0.0.1:%s:127.0.0.1:%s USER@%s\n" "$PORT" "$PORT" "$PUBLIC_IP"
  fi
  if [ -n "$setup_url" ]; then
    printf "  Setup Link  : ${CYAN}${BOLD}%s${RESET}\n" "$setup_url"
  else
    printf "  Setup Link  : Run ${BOLD}SURN_DATA_DIR=%s surn setup-link${RESET}\n" "$DATA_DIR"
  fi
  printf "  Data Dir    : %s\n" "$DATA_DIR"
  printf "  Logs        : journalctl -u surn -f\n\n"
}

main "$@"
