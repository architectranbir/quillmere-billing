#!/usr/bin/env bash
# Refuses an edit to a migration that is already on main. Exit code 2 blocks the edit.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 2
name=$(grep -oE '"file_path"[[:space:]]*:[[:space:]]*"[^"]*db/migrations/[^"/]+"' | head -1 | sed -E 's/.*db\/migrations\/([^"]+)"$/\1/')
[ -z "$name" ] && exit 0
for ref in origin/main main; do
  if git cat-file -e "$ref:db/migrations/$name" 2>/dev/null; then
    echo "db/migrations/$name is on main. Add a new migration instead." >&2
    exit 2
  fi
done
exit 0
