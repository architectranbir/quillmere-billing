SET NOCOUNT ON;
DECLARE @N int, @Bill int, @V int, @R nvarchar(12), @Now datetime2(3) = SYSUTCDATETIME();

EXEC sec.ApplyAssignments 2, N'[{"projectId":"CEDAR-01","role":"Manager"}]';
EXEC bill.OpenBill N'CEDAR-01', 2, @Bill OUTPUT;
SET @V = @Bill;
SET @Bill = NULL;
EXEC bill.OpenBill N'CEDAR-01', 2, @Bill OUTPUT;
SET @N = @Bill - @V;
EXEC test.Same N'003 Opening twice gives the same bill', N'0', @N;
EXEC sec.CheckBillAccess 3, @Bill, @R OUTPUT;
EXEC test.Same N'004 An approver does not see a draft', N'CheckNeeded', @R;

DECLARE @P nvarchar(max) = N'{"projectId":"CEDAR-01","projectName":"Cedar system change","currency":"GBP","usesProjectBilling":true,"purchaseOrder":"PO-7710",
 "workPackages":[{"workPackageId":"CEDAR-01.1","name":"Design, new name"}],"plannedHours":[],
 "billingElements":[{"billingElementId":"CEDAR-01.B1","description":"System change"}],"rates":[{"grade":"Manager","hourlyRate":230}],
 "openEntries":[{"entryId":"E-3002","billingElementId":"CEDAR-01.B1","type":"Time","postingDate":"2026-12-09","quantity":1,"appliedRate":230,"openAmount":230}]}';
EXEC sap.ApplyProject @P;
SELECT @R = WorkPackageName FROM sap.WorkPackage WHERE WorkPackageId = N'CEDAR-01.1';
EXEC test.Same N'002 A renamed work package keeps its identity', N'Design, new ', @R;
SELECT @N = IsDeleted FROM sap.OpenEntry WHERE EntryId = N'E-3001';
EXEC test.Same N'002.7 An entry that SAP no longer has is marked as deleted', N'1', @N;
UPDATE sap.OpenEntry SET SyncedAt = '2026-01-01' WHERE EntryId = N'E-3002';
EXEC sap.ApplyProject @P;
SELECT @N = COUNT(*) FROM sap.OpenEntry WHERE EntryId = N'E-3002' AND SyncedAt = '2026-01-01';
EXEC test.Same N'002.1 An unchanged entry is not rewritten', N'1', @N;

EXEC bill.SaveVersion @Bill, 0, 2, N'[{"entryId":"E-3002","bill":230,"postpone":0,"writeOff":0}]', @V OUTPUT;
UPDATE sap.OpenEntry SET OpenAmount = 460 WHERE EntryId = N'E-3002';
DECLARE @Sql nvarchar(max) = CONCAT(N'EXEC bill.CheckAgainstCopy ', @Bill, N', 1;');
EXEC test.Fails N'003 A bill with an old amount is refused', 51021, @Sql;
GO

CREATE USER t_sync WITHOUT LOGIN;
ALTER ROLE svc_sync_worker ADD MEMBER t_sync;
CREATE USER t_gateway WITHOUT LOGIN;
ALTER ROLE svc_sap_gateway ADD MEMBER t_gateway;
CREATE USER t_api WITHOUT LOGIN;
ALTER ROLE svc_billing_api ADD MEMBER t_api;
CREATE USER t_none WITHOUT LOGIN;
GO
EXEC test.Fails N'Security: the sync service cannot read bills', 229, N'EXECUTE AS USER = ''t_sync''; SELECT TOP (1) BillId FROM bill.Bill;';
GO
EXEC test.Fails N'Security: the SAP gateway cannot approve', 229, N'EXECUTE AS USER = ''t_gateway''; EXEC bill.Decide 1, 1, 0x00, 3, N''Approve'', NULL, NULL;';
GO
EXEC test.Fails N'Security: the API cannot write to a bill directly', 229, N'EXECUTE AS USER = ''t_api''; UPDATE bill.Bill SET Status = N''Approved'';';
GO
EXEC test.Fails N'Security: the API cannot take a posting', 229, N'EXECUTE AS USER = ''t_api''; EXEC ops.TakePosting N''x'', 1;';
GO
EXEC test.Fails N'Security: an unknown service sees nothing', 229, N'EXECUTE AS USER = ''t_none''; SELECT TOP (1) UserId FROM sec.AppUser;';
GO
