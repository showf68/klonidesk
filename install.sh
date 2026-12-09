#!/usr/bin/env bash
# One-line installer & launcher for KloniDesk on Linux / macOS (0 npm packages).
# Usage (remote): curl -fsSL https://raw.githubusercontent.com/showf68/klonidesk/main/install.sh | bash
# Usage (local):  bash install.sh
set -euo pipefail

REPO_URL="https://github.com/showf68/klonidesk.git"
TAR_URL="https://github.com/showf68/klonidesk/archive/refs/heads/main.tar.gz"
INSTALL_DIR="${HOME}/.local/share/klonidesk/app"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22+ is required (https://nodejs.org)." >&2
  exit 1
fi

MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${MAJOR:-0}" -lt 22 ]; then
  echo "Error: Node.js 22+ is required (found $(node -v))." >&2
  exit 1
fi

SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

if [ -n "${SCRIPT_DIR}" ] && [ -f "${SCRIPT_DIR}/kloni.js" ]; then
  ROOT="${SCRIPT_DIR}"
else
  ROOT="${INSTALL_DIR}"
  mkdir -p "$(dirname "${ROOT}")"
  if command -v git >/dev/null 2>&1; then
    if [ -d "${ROOT}/.git" ]; then
      echo "Updating KloniDesk in ${ROOT}..."
      git -C "${ROOT}" pull --ff-only -q
    else
      rm -rf "${ROOT}"
      echo "Cloning KloniDesk into ${ROOT}..."
      git clone --depth 1 -q "${REPO_URL}" "${ROOT}"
    fi
  else
    echo "Downloading KloniDesk into ${ROOT}..."
    TMP="$(mktemp -d)"
    curl -fsSL "${TAR_URL}" | tar -xz -C "${TMP}"
    rm -rf "${ROOT}"
    mv "${TMP}"/klonidesk-* "${ROOT}"
    rm -rf "${TMP}"
  fi
fi

BIN_DIR="${HOME}/.local/bin"
mkdir -p "${BIN_DIR}"
cat > "${BIN_DIR}/klonidesk" <<EOF
#!/usr/bin/env bash
exec node "${ROOT}/kloni.js" "\$@"
EOF
chmod +x "${BIN_DIR}/klonidesk"

echo ""
echo "KloniDesk installed in: ${ROOT}"
echo "Launcher: ${BIN_DIR}/klonidesk"
echo "Chrome extension folder: ${ROOT}/extension"
echo "  -> Open chrome://extensions, enable Developer mode, click \"Load unpacked\" and pick the folder above."
if [[ ":${PATH}:" != *":${BIN_DIR}:"* ]]; then
  echo "Tip: add ${BIN_DIR} to your PATH to run 'klonidesk' from anywhere."
fi
echo ""
echo "Starting KloniDesk..."
exec node "${ROOT}/kloni.js" "$@"
