#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[ERROR] 未检测到 python3，请先安装 Python 3.9+ 后重试。"
  exit 1
fi

# 自动静默尝试安装 rich 以呈现最佳 TUI 视觉效果（失败则自动降级为纯文本交互）
python3 -c "import rich" >/dev/null 2>&1 || python3 -m pip install --user -q rich >/dev/null 2>&1 || true

exec python3 "$SCRIPT_DIR/deploy.py" "$@"
