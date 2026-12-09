#!/usr/bin/env bash
# Deletes the generated H2 card databases (server, tests, bridge data) so they are rebuilt on next start.
set -euo pipefail
cd "$(dirname "$0")/.."
find . -path ./ui/node_modules -prune -o -type f -iname 'cards.h2*.db' -print -delete
