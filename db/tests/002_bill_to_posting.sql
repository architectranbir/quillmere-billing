SET NOCOUNT ON;
DECLARE @N int, @S nvarchar(20), @V int, @Bill int, @Sql nvarchar(max), @Hash binary(32), @H nvarchar(70), @Now datetime2(3) = SYSUTCDATETIME();
INSERT bill.Bill (ProjectId, Status, CreatedBy) VALUES (N'ALDER-01', N'Draft', 1);
SET @Bill = SCOPE_IDENTITY();

SET @Sql = CONCAT(N'DECLARE @v int; EXEC bill.SaveVersion ', @Bill, N', 0, 1, N''[{"entryId":"E-1002","bill":1000,"postpone":0,"writeOff":0}]'', @v OUTPUT;');
EXEC test.Fails N'003.1 A lower amount without a choice is refused', 51006, @Sql;
SET @Sql = CONCAT(N'DECLARE @v int; EXEC bill.SaveVersion ', @Bill, N', 0, 1, N''[{"entryId":"E-1002","bill":6000,"postpone":0,"writeOff":600}]'', @v OUTPUT;');
EXEC test.Fails N'003 A write-off without a reason is refused', 51007, @Sql;
SET @Sql = CONCAT(N'DECLARE @v int; EXEC bill.SaveVersion ', @Bill, N', 0, 1, N''[{"entryId":"E-3001","bill":2400,"postpone":0,"writeOff":0}]'', @v OUTPUT;');
EXEC test.Fails N'003 An entry of another project is refused', 51005, @Sql;
SET @Sql = CONCAT(N'DECLARE @v int; EXEC bill.SaveVersion ', @Bill, N', 0, 2, N''[{"entryId":"E-1001","bill":1840,"postpone":0,"writeOff":0}]'', @v OUTPUT;');
EXEC test.Fails N'003 Arjun cannot save a bill of Vikram''s project', 51003, @Sql;

EXEC bill.SaveVersion @Bill, 0, 1, N'[{"entryId":"E-1001","bill":1840,"postpone":0,"writeOff":0},{"entryId":"E-1002","bill":6000,"postpone":600,"writeOff":0}]', @V OUTPUT;
EXEC test.Same N'003 The first save makes version 1', N'1', @V;
SET @Sql = CONCAT(N'DECLARE @v int; EXEC bill.SaveVersion ', @Bill, N', 0, 1, N''[{"entryId":"E-1001","bill":1840,"postpone":0,"writeOff":0}]'', @v OUTPUT;');
EXEC test.Fails N'003 Saving over a newer version is refused', 51009, @Sql;
SET @Sql = CONCAT(N'UPDATE bill.BillLine SET BillAmount = 1 WHERE BillId = ', @Bill, N';');
EXEC test.Fails N'003 A saved version cannot be changed', 51000, @Sql;

SET @Sql = CONCAT(N'EXEC bill.Submit ', @Bill, N', 1, 1, NULL;');
EXEC test.Fails N'002.6 Submit without a live check is refused', 51010, @Sql;
EXEC bill.Submit @Bill, 1, 1, @Now;

SELECT @Hash = ContentHash FROM bill.BillVersion WHERE BillId = @Bill AND VersionNo = 1;
SET @H = CONVERT(nvarchar(70), @Hash, 1);
SET @Sql = CONCAT(N'DECLARE @t datetime2(3) = SYSUTCDATETIME(); EXEC bill.Decide ', @Bill, N', 1, ', @H, N', 1, N''Approve'', NULL, @t;');
EXEC test.Fails N'004.1 Vikram is not an approver', 51003, @Sql;
UPDATE sec.AppUser SET IsApprover = 1 WHERE UserId = 1;
EXEC test.Fails N'004.1 The preparer cannot approve, even as an approver', 51015, @Sql;
UPDATE sec.AppUser SET IsApprover = 0 WHERE UserId = 1;
SET @Sql = CONCAT(N'EXEC bill.Decide ', @Bill, N', 1, ', @H, N', 3, N''Return'', N'' '', NULL;');
EXEC test.Fails N'004 Returning needs a comment', 51014, @Sql;

EXEC bill.SaveVersion @Bill, 1, 1, N'[{"entryId":"E-1001","bill":1840,"postpone":0,"writeOff":0}]', @V OUTPUT;
SET @Sql = CONCAT(N'DECLARE @t datetime2(3) = SYSUTCDATETIME(); EXEC bill.Decide ', @Bill, N', 1, ', @H, N', 3, N''Approve'', NULL, @t;');
EXEC test.Fails N'004.2 Approving an old version is refused', 51016, @Sql;

EXEC bill.Submit @Bill, 2, 1, @Now;
SELECT @Hash = ContentHash FROM bill.BillVersion WHERE BillId = @Bill AND VersionNo = 2;
EXEC bill.Decide @Bill, 2, @Hash, 3, N'Approve', NULL, @Now;
EXEC bill.Decide @Bill, 2, @Hash, 3, N'Approve', NULL, @Now;
SELECT @N = COUNT(*) FROM bill.Decision WHERE BillId = @Bill;
EXEC test.Same N'004.3 Two clicks make one decision', N'1', @N;
SELECT @N = COUNT(*) FROM ops.Posting WHERE BillId = @Bill;
EXEC test.Same N'004.3 Two clicks make one posting', N'1', @N;

DECLARE @T TABLE (PostingId int, BillId int, VersionNo int, OurReference nvarchar(40), MustLookUp bit, Attempts int);
DECLARE @P int, @L int;
INSERT @T EXEC ops.TakePosting N'worker-a', 60;
SELECT @P = PostingId, @L = MustLookUp FROM @T;
EXEC test.Same N'005 The first try needs no lookup', N'0', @L;
DELETE @T;
INSERT @T EXEC ops.TakePosting N'worker-b', 60;
SELECT @N = COUNT(*) FROM @T;
EXEC test.Same N'005 A second worker gets nothing', N'0', @N;

UPDATE ops.Posting SET LeaseUntil = DATEADD(SECOND, -1, SYSUTCDATETIME()) WHERE PostingId = @P;
INSERT @T EXEC ops.TakePosting N'worker-b', 60;
SELECT @L = MustLookUp FROM @T;
EXEC test.Same N'005.3 After a crash the next worker looks in SAP first', N'1', @L;
SET @Sql = CONCAT(N'EXEC ops.FinishPosting ', @P, N', N''worker-a'', N''Posted'', N''90001'';');
EXEC test.Fails N'005.3 The first worker can no longer finish it', 51020, @Sql;

EXEC ops.FinishPosting @P, N'worker-b', N'Unknown', NULL, N'No answer';
SELECT @L = MustLookUp, @S = Status FROM ops.Posting WHERE PostingId = @P;
EXEC test.Same N'005.1 A lost answer leads to a lookup', N'1', @L;
EXEC test.Same N'005.1 A lost answer is not counted as posted', N'Waiting', @S;
UPDATE ops.Posting SET NextTryAt = DATEADD(SECOND, -1, SYSUTCDATETIME()) WHERE PostingId = @P;
DELETE @T;
INSERT @T EXEC ops.TakePosting N'worker-b', 60;
EXEC ops.FinishPosting @P, N'worker-b', N'Posted', N'90001', NULL;
SELECT @S = Status FROM bill.Bill WHERE BillId = @Bill;
EXEC test.Same N'005 The bill is posted', N'Posted', @S;

-- Birch has no purchase order.
INSERT bill.Bill (ProjectId, Status, CreatedBy) VALUES (N'BIRCH-01', N'Draft', 1);
SET @Bill = SCOPE_IDENTITY();
EXEC bill.SaveVersion @Bill, 0, 1, N'[{"entryId":"E-2001","bill":10000,"postpone":36000,"writeOff":0}]', @V OUTPUT;
SET @Sql = CONCAT(N'DECLARE @t datetime2(3) = SYSUTCDATETIME(); EXEC bill.Submit ', @Bill, N', 1, 1, @t;');
EXEC test.Fails N'003.2 A missing purchase order blocks the bill', 51011, @Sql;
GO
