#!/usr/bin/env bash
# Checks the services that have no screen. For CI: it writes test rows to the local database.
set -euo pipefail
cd "$(dirname "$0")/.."
ask() { docker compose exec -T sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d billing -Q "SET NOCOUNT ON; $1" </dev/null | tr -d '[:space:]'; }
wait_for() { # name, query that returns 1
  local i
  for i in $(seq 1 45); do [ "$(ask "$2")" = 1 ] && { echo "  ok    $1"; return; }; sleep 3; done
  echo "  FAIL  $1"; exit 1
}
if [ "${1:-}" = before ]; then
  ask "INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'ReminderHours', '2026-02-01', 0.01, N'Test'); INSERT ops.SyncState (Source, LastGoodRunAt) VALUES (N'Test', '2026-01-01');"
  exit
fi
wait_for "sync-worker finished a scheduled run" "SELECT COUNT(*) FROM ops.SyncState WHERE Source = N'Projects' AND LastGoodRunAt IS NOT NULL AND LastError IS NULL"
wait_for "workflow-worker reminded the approver of a waiting bill" "SELECT CASE WHEN EXISTS (SELECT 1 FROM ops.Reminder) THEN 1 ELSE 0 END"
wait_for "monitor-scheduler opened an alert for a late sync" "SELECT COUNT(*) FROM ops.Alert WHERE Code = N'SyncIsLate' AND ObjectId = N'Test' AND ClosedAt IS NULL"
ask "DELETE ops.SyncState WHERE Source = N'Test';" >/dev/null
wait_for "monitor-scheduler closed it when the problem was gone" "SELECT COUNT(*) FROM ops.Alert WHERE Code = N'SyncIsLate' AND ObjectId = N'Test' AND ClosedAt IS NOT NULL"
