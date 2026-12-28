SET NOCOUNT ON;
INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'ApproveEveryBill', '2026-01-03', 0, N'Test');
INSERT ref.WriteOffLimit (BusinessUnit, ValidFrom, Amount) VALUES (N'Limit test', '2026-01-01', 100);
DECLARE @P nvarchar(max) = N'{"projectId":"FIR-01","projectName":"Fir","currency":"GBP","usesProjectBilling":true,"purchaseOrder":"PO-1","businessUnit":"Limit test","workPackages":[],"plannedHours":[],"rates":[],
 "billingElements":[{"billingElementId":"FIR-01.B1","description":"x"}],"openEntries":[{"entryId":"E-9101","billingElementId":"FIR-01.B1","type":"Expense","postingDate":"2026-12-09","quantity":1,"openAmount":5000}]}';
EXEC sec.ApplyAssignments 2, N'[{"projectId":"FIR-01","role":"Manager"}]';
EXEC sap.SaveProject @P;
DECLARE @Bill int, @V int = 0, @Now datetime2(3) = SYSUTCDATETIME(), @Needs bit, @R nvarchar(200), @N int;
EXEC bill.OpenBill N'FIR-01', 2, @Bill OUTPUT;

EXEC bill.SaveVersion @Bill, 0, 2, N'[{"entryId":"E-9101","bill":4900,"postpone":0,"writeOff":100,"reason":"Agreed"}]', @V OUTPUT;
SET @R = ISNULL(bill.ApprovalReason(@Bill, @V), N'none');
EXEC test.Same N'010 A write-off equal to the limit needs no approval', N'none', @R;
EXEC bill.SaveVersion @Bill, @V, 2, N'[{"entryId":"E-9101","bill":4899.99,"postpone":0,"writeOff":100.01,"reason":"Agreed"}]', @V OUTPUT;
SET @R = bill.ApprovalReason(@Bill, @V);
EXEC test.Same N'010 A write-off above the limit needs one', N'The write-off is above the limit of 100', @R;
EXEC bill.Submit @Bill, @V, 2, @Now, @Needs OUTPUT;
SELECT @R = CONCAT(@Needs, N' ', Status, N' ', (SELECT COUNT(*) FROM ops.Posting WHERE BillId = @Bill)) FROM bill.Bill WHERE BillId = @Bill;
EXEC test.Same N'010 It waits for Finance and nothing is posted', N'1 Submitted 0', @R;

INSERT ref.WriteOffLimit (BusinessUnit, ValidFrom, Amount) VALUES (N'Limit test', '2026-01-02', 100000);
INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'WriteOffApprovalPercent', '2026-01-02', 10, N'Test');
EXEC bill.SaveVersion @Bill, @V, 2, N'[{"entryId":"E-9101","bill":4500,"postpone":0,"writeOff":500,"reason":"Agreed"}]', @V OUTPUT;
SET @R = ISNULL(bill.ApprovalReason(@Bill, @V), N'none');
EXEC test.Same N'010 Exactly 10 percent needs no approval', N'none', @R;
EXEC bill.SaveVersion @Bill, @V, 2, N'[{"entryId":"E-9101","bill":4499.99,"postpone":0,"writeOff":500.01,"reason":"Agreed"}]', @V OUTPUT;
SET @R = bill.ApprovalReason(@Bill, @V);
EXEC test.Same N'010 More than 10 percent needs one', N'The write-off is more than 10% of the open amount', @R;

INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'WriteOffApprovalPercent', '2026-01-03', 0, N'Test');
SET @R = ISNULL(bill.ApprovalReason(@Bill, @V), N'none');
EXEC test.Same N'010 Without a percentage only the amount counts', N'none', @R;
EXEC bill.SaveVersion @Bill, @V, 2, N'[{"entryId":"E-9101","bill":5000,"postpone":0,"writeOff":0}]', @V OUTPUT;
EXEC bill.Submit @Bill, @V, 2, @Now, @Needs OUTPUT;
SELECT @R = CONCAT(@Needs, N' ', Status, N' ', (SELECT COUNT(*) FROM ops.Posting WHERE BillId = @Bill AND VersionNo = @V)) FROM bill.Bill WHERE BillId = @Bill;
EXEC test.Same N'010 A bill inside the limits goes to SAP once, without an approval', N'0 Approved 1', @R;
DECLARE @Sql nvarchar(max) = CONCAT(N'EXEC bill.Submit ', @Bill, N', ', @V, N', 2, ''', CONVERT(nvarchar(30), @Now, 126), N''';');
EXEC test.Fails N'010 A second click does not send it again', 51009, @Sql;
GO
