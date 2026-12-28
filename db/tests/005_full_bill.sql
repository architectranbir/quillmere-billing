SET NOCOUNT ON;
DECLARE @N int, @Bill int, @V int, @R nvarchar(60), @H1 binary(32), @H2 binary(32), @Sql nvarchar(max);
DECLARE @P nvarchar(max) = N'{"projectId":"CEDAR-01","projectName":"Cedar","currency":"GBP","usesProjectBilling":true,"taxCode":"S20","fixedPrice":true,"contractValue":1000,"billedToDate":200,"openCost":50,"workPackages":[],"plannedHours":[],
 "billingElements":[{"billingElementId":"CEDAR-01.B1","description":"x"}],"rates":[],"plannedExpenses":[{"type":"Travel","amount":100}],"exchangeRate":{"fromCurrency":"GBP","toCurrency":"EUR","rate":1.15,"rateDate":"2026-12-24","source":"Bank"},
 "pendingItems":[{"itemId":"P-1","type":"Invoice","text":"Lab tests","amount":300}],
 "openEntries":[{"entryId":"E-9001","billingElementId":"CEDAR-01.B1","type":"Milestone","postingDate":"2026-12-09","dueOn":"2026-12-09","quantity":1,"openAmount":500}]}';
EXEC sec.ApplyAssignments 2, N'[{"projectId":"CEDAR-01","role":"Manager"}]';
EXEC sap.SaveProject @P;
EXEC sap.SaveProject @P;
SELECT @N = COUNT(*) FROM sap.ExchangeRate;
EXEC test.Same N'007 An exchange rate is saved once for each day', N'1', @N;

EXEC bill.OpenBill N'CEDAR-01', 2, @Bill OUTPUT;
SELECT @V = CurrentVersion FROM bill.Bill WHERE BillId = @Bill;
EXEC bill.SaveVersion @Bill, @V, 2, N'[{"entryId":"E-9001","bill":500,"postpone":0,"writeOff":0}]', @V OUTPUT, N'Design work', 1;
SELECT @H1 = ContentHash FROM bill.BillVersion WHERE BillId = @Bill AND VersionNo = @V;
EXEC bill.SaveVersion @Bill, @V, 2, N'[{"entryId":"E-9001","bill":500,"postpone":0,"writeOff":0}]', @V OUTPUT, N'Other text', 0;
SELECT @H2 = ContentHash FROM bill.BillVersion WHERE BillId = @Bill AND VersionNo = @V;
SET @N = CASE WHEN @H1 = @H2 THEN 1 ELSE 0 END;
EXEC test.Same N'007 A new text needs a new approval', N'0', @N;
EXEC test.Fails N'007 The text of a saved version cannot be changed', 51000, N'DELETE bill.BillText;';

EXEC ops.RequestAccrual N'CEDAR-01', N'P-1', 2;
EXEC ops.RequestAccrual N'CEDAR-01', N'P-1', 2;
SELECT @N = COUNT(*) FROM ops.Accrual;
EXEC test.Same N'008 Two clicks make one accrual', N'1', @N;
EXEC test.Fails N'008 An accrual on a project of someone else is refused', 51003, N'EXEC ops.RequestAccrual N''CEDAR-01'', N''P-1'', 1;';
EXEC test.Fails N'008 An unknown item is refused', 51023, N'EXEC ops.RequestAccrual N''CEDAR-01'', N''P-2'', 2;';
DECLARE @T TABLE (AccrualId int, ProjectId nvarchar(40), ItemId nvarchar(50), Amount decimal(19,2), OurReference nvarchar(40), MustLookUp bit, Attempts int);
INSERT @T EXEC ops.TakeAccrual N'a', 60;
SELECT @N = AccrualId FROM @T;
EXEC ops.FinishAccrual @N, N'a', N'Unknown', NULL, N'No answer';
SELECT @R = CONCAT(Status, N' ', MustLookUp) FROM ops.Accrual WHERE AccrualId = @N;
EXEC test.Same N'008 A lost answer leads to a lookup', N'Waiting 1', @R;

DECLARE @Ref nvarchar(40) = (SELECT OurReference FROM ops.Accrual WHERE AccrualId = @N);
SET @Sql = CONCAT(N'EXEC ops.TryAgain N''', @Ref, N''', 1;');
EXEC test.Fails N'009 Only support can start stuck work again', 51003, @Sql;
UPDATE ops.Accrual SET Status = N'Person', MustLookUp = 0, Attempts = 10 WHERE AccrualId = @N;
DECLARE @Support int = (SELECT UserId FROM sec.AppUser WHERE IsSupport = 1);
EXEC ops.TryAgain @Ref, @Support;
SELECT @R = CONCAT(Status, N' ', MustLookUp, N' ', Attempts) FROM ops.Accrual WHERE AccrualId = @N;
EXEC test.Same N'009 Stuck work starts again with a lookup', N'Waiting 1 0', @R;
GO
