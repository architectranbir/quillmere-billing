SET NOCOUNT ON;
DECLARE @Bill int, @V int, @User int, @R nvarchar(200);
SELECT TOP (1) @Bill = BillId, @V = VersionNo, @User = SavedBy FROM bill.BillVersion ORDER BY BillId, VersionNo;
INSERT bill.RequestNote (BillId, VersionNo, Note, WrittenBy) VALUES (@Bill, @V, N'Agreed with the customer in December', @User);
SELECT @R = Note FROM bill.RequestNote WHERE BillId = @Bill AND VersionNo = @V;
EXEC test.Same N'011 A note is kept with its version', N'Agreed with the customer in December', @R;
EXEC test.Fails N'011 A note cannot be changed', 51000, N'UPDATE bill.RequestNote SET Note = N''x'';';
EXEC test.Fails N'011 A note cannot be deleted', 51000, N'DELETE bill.RequestNote;';
DECLARE @Again nvarchar(max) = CONCAT(N'INSERT bill.RequestNote (BillId, VersionNo, Note, WrittenBy) VALUES (', @Bill, N', ', @V, N', N''again'', ', @User, N');');
EXEC test.Fails N'011 One version has one note', 2627, @Again;
GO
