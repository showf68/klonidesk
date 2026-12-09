#!/usr/bin/env bash
# Quick installer & launcher for KloniDesk on Linux / macOS (0 npm packages).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22+ is required (https://nodejs.org)." >&2
  exit 1
fi

MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${MAJOR:-0}" -lt 22 ]; then
  echo "Error: Node.js 22+ is required (found $(node -v))." >&2
  exit 1
fi

BIN_DIR="${HOME}/.local/bin"
mkdir -p "${BIN_DIR}"
cat > "${BIN_DIR}/klonidesk" <<EOF
#!/usr/bin/env bash
exec node "${ROOT}/kloni.js" "\$@"
EOF
chmod +x "${BIN_DIR}/klonidesk"

echo "Installed launcher: ${BIN_DIR}/klonidesk"
if [[ ":${PATH}:" != *":${BIN_DIR}:"* ]]; then
  echo "Tip: add ${BIN_DIR} to your PATH to run 'klonidesk' from anywhere."
fi
echo "Starting KloniDesk..."
exec node "${ROOT}/kloni.js" "$@"
