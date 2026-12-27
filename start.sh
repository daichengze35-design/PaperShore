#!/usr/bin/env bash
# The Python worker enforces a single CPU and preserves a 20% RAM reserve.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
export MALLOC_ARENA_MAX=1
exec python3 -E -s -B "$here/deploy/reader.py" "$@"
