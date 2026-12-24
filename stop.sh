#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
DIR="$(pwd)"
pkill -f "$DIR/proxy.js" 2>/dev/null || true
pkill -f "$DIR/pure-transport/proxy.js" 2>/dev/null || true
