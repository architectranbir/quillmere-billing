#!/usr/bin/env bash
# Checks the migration hook in a small repository of its own.
set -euo pipefail
hook="$(cd "$(dirname "$0")" && pwd)/keep-migrations.sh"
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT; cd "$dir"
git init -q -b main; mkdir -p db/migrations; echo "SELECT 1;" >db/migrations/0001_a.sql
git add .; git -c user.name=t -c user.email=t@example.test commit -qm a
export CLAUDE_PROJECT_DIR=$dir
try() { local r=0; echo "{\"tool_input\":{\"file_path\":\"$dir/$1\"}}" | "$hook" 2>/dev/null || r=$?; [ "$r" = "$2" ] || { echo "$1: expected $2, got $r"; exit 1; }; }
try db/migrations/0001_a.sql 2
try db/migrations/0002_b.sql 0
try README.md 0
echo "Hook works."
