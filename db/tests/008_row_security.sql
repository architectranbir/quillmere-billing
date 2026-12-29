SET NOCOUNT ON;
-- The user t_api of test 003 stands for billing-app. The person comes from the session.
EXEC sec.ApplyAssignments 1, N'[{"projectId":"ALDER-01","role":"Manager"}]';
EXEC sec.ApplyAssignments 2, N'[{"projectId":"CEDAR-01","role":"Manager"}]';
DECLARE @N int, @Bill int;
EXECUTE AS USER = 't_api';
SELECT @N = COUNT(*) FROM sap.Project;
REVERT;
EXEC test.Same N'012 Without a person billing-app sees no project', N'0', @N;
EXEC sys.sp_set_session_context N'UserId', 1;
EXECUTE AS USER = 't_api';
SELECT @N = COUNT(*) FROM sap.Project WHERE ProjectId IN (N'ALDER-01', N'CEDAR-01');
REVERT;
EXEC test.Same N'012 A manager sees only the own projects, even when a query forgets to ask', N'1', @N;
EXECUTE AS USER = 't_api';
SELECT @N = COUNT(*) FROM bill.Bill WHERE ProjectId = N'CEDAR-01';
REVERT;
EXEC test.Same N'012 The same is true for bills', N'0', @N;
EXEC sys.sp_set_session_context N'UserId', 3;
EXECUTE AS USER = 't_api';
SELECT @N = COUNT(*) FROM sap.Project WHERE ProjectId IN (N'ALDER-01', N'CEDAR-01');
REVERT;
EXEC test.Same N'012 An approver may need any project', N'2', @N;
EXECUTE AS USER = 't_gateway';
SELECT @N = COUNT(*) FROM sap.Project WHERE ProjectId IN (N'ALDER-01', N'CEDAR-01');
REVERT;
EXEC test.Same N'012 A service without people sees every project', N'2', @N;
EXEC sys.sp_set_session_context N'UserId', NULL;
GO

EXEC test.Fails N'013 A decision cannot be changed, not even by an administrator', 37359, N'UPDATE bill.Decision SET Comment = N''x'';';
EXEC test.Fails N'Security: the sync job cannot change who may see a project', 229, N'EXECUTE AS USER = ''t_sync''; EXEC sec.ApplyAssignments 1, N''[]'';';
GO

DECLARE @R nvarchar(200);
UPDATE sap.OpenEntry SET IsDeleted = 1, SyncedAt = '2026-01-01', EntryText = N'Old text', SapPartnerId = N'9200000001' WHERE EntryId = N'E-3001';
EXEC sap.RemoveOldDetail;
SELECT @R = CONCAT(ISNULL(EntryText, N'-'), N' ', ISNULL(SapPartnerId, N'-'), N' ', CASE WHEN Quantity > 0 THEN N'hours stay' END) FROM sap.OpenEntry WHERE EntryId = N'E-3001';
EXEC test.Same N'014 Old detail is removed, the numbers stay', N'- - hours stay', @R;
SELECT @R = COUNT(*) FROM sap.OpenEntry WHERE IsDeleted = 0 AND EntryId = N'E-1001' AND EntryText IS NOT NULL;
EXEC test.Same N'014 An open entry keeps its text', N'1', @R;
GO
