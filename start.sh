#!/usr/bin/env bash
set -u
cd "$(dirname "$0")"

CFG="${GATEWAY_CONFIG:-config.json}"

read_cfg () {
  node -e '
    const cfg = require(require("path").resolve(process.argv[1]))
    const v = cfg[process.argv[2]]
    console.log(v === undefined ? process.argv[3] : String(v))
  ' "$CFG" "$1" "$2" 2>/dev/null
}

if [ "$(read_cfg gateway_enabled false)" != "true" ]; then
  echo "gateway_enabled=false，未启动"
  exit 0
fi

if ! node -e "require('bedrock-protocol')" >/dev/null 2>&1; then
  echo "缺少依赖：请先在 $(pwd) 执行 npm install" >&2
  exit 1
fi

MODE=$(read_cfg mode bedrock_relay)
AUTO=$(read_cfg auto_restart true)

while true; do
  if [ "$MODE" = "pure-transport" ]; then
    node pure-transport/proxy.js
  else
    node proxy.js
  fi
  code=$?
  echo "[raknet-gateway] exited code=$code" | tee -a gateway.out
  if [ "$AUTO" != "true" ]; then
    echo "[raknet-gateway] auto_restart=false，不重启" | tee -a gateway.out
    exit "$code"
  fi
  echo "[raknet-gateway] restart in 3s" | tee -a gateway.out
  sleep 3
done