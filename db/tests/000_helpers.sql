CREATE SCHEMA test;
GO
CREATE PROCEDURE test.Same @Name nvarchar(200), @Expected nvarchar(200), @Actual nvarchar(200) AS
BEGIN
  IF @Expected = @Actual BEGIN PRINT CONCAT(N'  ok    ', @Name); RETURN; END;
  DECLARE @M nvarchar(700) = CONCAT(@Name, N': expected ', ISNULL(@Expected, N'(empty)'), N', got ', ISNULL(@Actual, N'(empty)'));
  THROW 59000, @M, 1;
END;
GO
-- Runs a statement that must fail with one exact error number.
CREATE PROCEDURE test.Fails @Name nvarchar(200), @Number int, @Sql nvarchar(max) AS
BEGIN
  DECLARE @Got int = 0;
  BEGIN TRY EXEC sys.sp_executesql @Sql; END TRY
  BEGIN CATCH
    SET @Got = ERROR_NUMBER();
    IF XACT_STATE() <> 0 ROLLBACK;
  END CATCH;
  DECLARE @E nvarchar(20) = CONCAT(N'error ', @Number), @A nvarchar(20) = CONCAT(N'error ', @Got);
  EXEC test.Same @Name, @E, @A;
END;
GO

-- The first tests are about the approval itself, so there every bill needs one. 006 tests the limits.
INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'ApproveEveryBill', '2026-01-02', 1, N'Test');
GO
