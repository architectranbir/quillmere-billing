-- Examples. The business has to confirm them before a real project.
-- WriteOffApprovalPercent: 0 means that only the amount counts.
INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES
 (N'WriteOffApprovalPercent', '2026-01-01', 0, N'Finance'),
 (N'ApproveEveryBill', '2026-01-01', 0, N'Finance');
-- The example projects have changed, so the next sync reads all of them again.
UPDATE ops.SyncState SET LastGoodRunAt = NULL, LastFullCheckAt = NULL WHERE Source = N'Projects';
