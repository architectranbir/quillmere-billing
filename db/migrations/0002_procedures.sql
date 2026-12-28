CREATE FUNCTION ref.CurrentSetting (@Code nvarchar(60)) RETURNS decimal(19,2) AS
BEGIN
  RETURN (SELECT TOP (1) Value FROM ref.Setting WHERE Code = @Code AND ValidFrom <= SYSUTCDATETIME() ORDER BY ValidFrom DESC);
END;
GO

-- The one access check. Result: Allowed, Denied, or CheckNeeded when the assignments must be read from SAP first.
CREATE PROCEDURE sec.CheckProjectAccess @UserId int, @ProjectId nvarchar(40), @Result nvarchar(12) OUTPUT AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @CheckedAt datetime2(3), @Active bit;
  SELECT @CheckedAt = AssignmentsCheckedAt, @Active = IsActive FROM sec.AppUser WHERE UserId = @UserId;
  IF @Active = 1 AND (@CheckedAt IS NULL OR @CheckedAt < DATEADD(SECOND, -60 * ISNULL(ref.CurrentSetting(N'AccessCheckMinutes'), 0), SYSUTCDATETIME()))
  BEGIN
    SET @Result = N'CheckNeeded';
    RETURN;
  END;
  IF @Active = 1 AND EXISTS (SELECT 1 FROM sec.ProjectAssignment WHERE UserId = @UserId AND ProjectId = @ProjectId AND ValidTo IS NULL)
  BEGIN
    SET @Result = N'Allowed';
    RETURN;
  END;
  SET @Result = N'Denied';
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId) VALUES (@UserId, N'AccessDenied', N'Project', @ProjectId);
END;
GO

-- Replaces the assignments of one user with the list just read from SAP.
-- @Assignments: [{"projectId":"P1","role":"Manager"}]
CREATE PROCEDURE sec.ApplyAssignments @UserId int, @Assignments nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  IF ISJSON(@Assignments) <> 1 OR LEFT(LTRIM(@Assignments), 1) <> N'[' THROW 51001, 'The assignment list is not valid.', 1;
  DECLARE @New TABLE (ProjectId nvarchar(40) NOT NULL, RoleCode nvarchar(20) NOT NULL, PRIMARY KEY (ProjectId, RoleCode));
  DECLARE @Now datetime2(3) = SYSUTCDATETIME(), @Changes int = 0;
  INSERT @New SELECT DISTINCT projectId, role FROM OPENJSON(@Assignments) WITH (projectId nvarchar(40), role nvarchar(20));
  BEGIN TRANSACTION;
  IF NOT EXISTS (SELECT 1 FROM sec.AppUser WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @UserId) THROW 51002, 'Unknown user.', 1;
  UPDATE a SET ValidTo = @Now FROM sec.ProjectAssignment a
  WHERE a.UserId = @UserId AND a.ValidTo IS NULL
    AND NOT EXISTS (SELECT 1 FROM @New n WHERE n.ProjectId = a.ProjectId AND n.RoleCode = a.RoleCode);
  SET @Changes += @@ROWCOUNT;
  INSERT sec.ProjectAssignment (UserId, ProjectId, RoleCode, ValidFrom)
  SELECT @UserId, n.ProjectId, n.RoleCode, @Now FROM @New n
  WHERE NOT EXISTS (SELECT 1 FROM sec.ProjectAssignment a WHERE a.UserId = @UserId AND a.ValidTo IS NULL AND a.ProjectId = n.ProjectId AND a.RoleCode = n.RoleCode);
  SET @Changes += @@ROWCOUNT;
  UPDATE sec.AppUser SET AssignmentsCheckedAt = @Now, AccessVersion += CASE WHEN @Changes > 0 THEN 1 ELSE 0 END WHERE UserId = @UserId;
  COMMIT;
END;
GO

-- Result: Ready (200), Syncing (202), Denied (403) or CheckNeeded.
CREATE PROCEDURE ops.OpenProject @UserId int, @ProjectId nvarchar(40), @Result nvarchar(12) OUTPUT AS
BEGIN
  SET NOCOUNT ON;
  EXEC sec.CheckProjectAccess @UserId, @ProjectId, @Result OUTPUT;
  IF @Result <> N'Allowed' RETURN;
  IF EXISTS (SELECT 1 FROM sap.Project WHERE ProjectId = @ProjectId AND IsDeleted = 0)
  BEGIN
    SET @Result = N'Ready';
    RETURN;
  END;
  INSERT ops.ProjectLoad (ProjectId, RequestedBy)
  SELECT @ProjectId, @UserId
  WHERE NOT EXISTS (SELECT 1 FROM ops.ProjectLoad WITH (UPDLOCK, HOLDLOCK) WHERE ProjectId = @ProjectId AND FinishedAt IS NULL);
  SET @Result = N'Syncing';
END;
GO

-- Saves a new version. @Lines: [{"entryId":"E1","bill":1.00,"postpone":0,"writeOff":0,"reason":null}]
CREATE PROCEDURE bill.SaveVersion @BillId int, @ExpectedVersion int, @UserId int, @Lines nvarchar(max), @NewVersion int OUTPUT AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @ProjectId nvarchar(40), @Status nvarchar(20), @Version int, @Access nvarchar(12), @Hash binary(32);
  DECLARE @L TABLE (EntryId nvarchar(50) NOT NULL PRIMARY KEY, Bill decimal(19,2) NOT NULL, Postpone decimal(19,2) NOT NULL, WriteOff decimal(19,2) NOT NULL, Reason nvarchar(200) NULL, OpenAmount decimal(19,2) NULL);
  SELECT @ProjectId = ProjectId FROM bill.Bill WHERE BillId = @BillId;
  IF @ProjectId IS NULL THROW 51003, 'Not available.', 1;
  EXEC sec.CheckProjectAccess @UserId, @ProjectId, @Access OUTPUT;
  IF @Access <> N'Allowed' THROW 51003, 'Not available.', 1;
  INSERT @L (EntryId, Bill, Postpone, WriteOff, Reason)
  SELECT entryId, bill, postpone, writeOff, reason FROM OPENJSON(@Lines)
  WITH (entryId nvarchar(50), bill decimal(19,2), postpone decimal(19,2), writeOff decimal(19,2), reason nvarchar(200));
  IF NOT EXISTS (SELECT 1 FROM @L) THROW 51004, 'A bill needs at least one line.', 1;
  UPDATE l SET OpenAmount = e.OpenAmount
  FROM @L l JOIN sap.OpenEntry e ON e.EntryId = l.EntryId AND e.IsDeleted = 0
  JOIN sap.BillingElement b ON b.BillingElementId = e.BillingElementId AND b.ProjectId = @ProjectId AND b.IsDeleted = 0;
  IF EXISTS (SELECT 1 FROM @L WHERE OpenAmount IS NULL) THROW 51005, 'An entry does not belong to this project.', 1;
  IF EXISTS (SELECT 1 FROM @L WHERE Bill + Postpone + WriteOff <> OpenAmount) THROW 51006, 'Choose postpone or write off for the amount that is not billed.', 1;
  IF EXISTS (SELECT 1 FROM @L WHERE WriteOff <> 0 AND LEN(LTRIM(ISNULL(Reason, N''))) = 0) THROW 51007, 'A write-off needs a reason.', 1;
  SELECT @Hash = HASHBYTES('SHA2_256', (SELECT EntryId, OpenAmount, Bill, Postpone, WriteOff, Reason FROM @L ORDER BY EntryId FOR JSON PATH));
  BEGIN TRANSACTION;
  SELECT @Status = Status, @Version = CurrentVersion FROM bill.Bill WITH (UPDLOCK, HOLDLOCK) WHERE BillId = @BillId;
  IF @Status NOT IN (N'Draft', N'Returned', N'Submitted', N'Refused') THROW 51008, 'This bill can no longer be changed.', 1;
  IF @Version <> @ExpectedVersion THROW 51009, 'Someone saved a newer version.', 1;
  SET @NewVersion = @Version + 1;
  INSERT bill.BillVersion (BillId, VersionNo, ContentHash, BillAmount, PostponeAmount, WriteOffAmount, SavedBy)
  SELECT @BillId, @NewVersion, @Hash, SUM(Bill), SUM(Postpone), SUM(WriteOff), @UserId FROM @L;
  INSERT bill.BillLine (BillId, VersionNo, EntryId, OpenAmount, BillAmount, PostponeAmount, WriteOffAmount, WriteOffReason)
  SELECT @BillId, @NewVersion, EntryId, OpenAmount, Bill, Postpone, WriteOff, Reason FROM @L;
  UPDATE bill.Bill SET CurrentVersion = @NewVersion, Status = N'Draft' WHERE BillId = @BillId;
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'Saved', N'Bill', @BillId, CONCAT(N'Version ', @NewVersion));
  COMMIT;
END;
GO

-- @SapCheckedAt is the time of the live check against SAP, made by the service just before the call.
CREATE PROCEDURE bill.Submit @BillId int, @VersionNo int, @UserId int, @SapCheckedAt datetime2(3) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @ProjectId nvarchar(40), @Access nvarchar(12);
  SELECT @ProjectId = ProjectId FROM bill.Bill WHERE BillId = @BillId;
  IF @ProjectId IS NULL THROW 51003, 'Not available.', 1;
  EXEC sec.CheckProjectAccess @UserId, @ProjectId, @Access OUTPUT;
  IF @Access <> N'Allowed' THROW 51003, 'Not available.', 1;
  IF @SapCheckedAt IS NULL OR @SapCheckedAt < DATEADD(MINUTE, -5, SYSUTCDATETIME()) THROW 51010, 'The bill must be checked against SAP first.', 1;
  IF EXISTS (SELECT 1 FROM sap.Project WHERE ProjectId = @ProjectId AND LEN(LTRIM(ISNULL(PurchaseOrder, N''))) = 0)
    THROW 51011, 'The purchase order number is missing. Add it in SAP, then check again.', 1;
  IF EXISTS (SELECT 1 FROM bill.BillLine l JOIN sap.OpenEntry e ON e.EntryId = l.EntryId JOIN sap.BillingElement b ON b.BillingElementId = e.BillingElementId
             WHERE l.BillId = @BillId AND l.VersionNo = @VersionNo AND b.BlockReason IS NOT NULL)
    THROW 51012, 'SAP has blocked billing for this project.', 1;
  BEGIN TRANSACTION;
  UPDATE bill.Bill SET Status = N'Submitted' WHERE BillId = @BillId AND CurrentVersion = @VersionNo AND @VersionNo > 0 AND Status = N'Draft';
  IF @@ROWCOUNT = 0 THROW 51009, 'This version can no longer be submitted.', 1;
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'Submitted', N'Bill', @BillId, CONCAT(N'Version ', @VersionNo));
  COMMIT;
END;
GO

-- Saves a decision. For an approval it also saves the posting instruction, in the same transaction.
CREATE PROCEDURE bill.Decide @BillId int, @VersionNo int, @ContentHash binary(32), @UserId int, @Decision nvarchar(10), @Comment nvarchar(1000), @SapCheckedAt datetime2(3) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @Status nvarchar(20), @Version int, @Hash binary(32), @SavedBy int, @CreatedBy int;
  IF NOT EXISTS (SELECT 1 FROM sec.AppUser WHERE UserId = @UserId AND IsApprover = 1 AND IsActive = 1)
  BEGIN
    INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'ApprovalDenied', N'Bill', @BillId, N'Not an approver');
    THROW 51003, 'Not available.', 1;
  END;
  IF @Decision NOT IN (N'Approve', N'Return', N'Reject') THROW 51013, 'Unknown decision.', 1;
  IF @Decision <> N'Approve' AND LEN(LTRIM(ISNULL(@Comment, N''))) = 0 THROW 51014, 'Please add a comment.', 1;
  IF @Decision = N'Approve' AND (@SapCheckedAt IS NULL OR @SapCheckedAt < DATEADD(MINUTE, -5, SYSUTCDATETIME())) THROW 51010, 'The bill must be checked against SAP first.', 1;
  IF EXISTS (SELECT 1 FROM bill.BillVersion WHERE BillId = @BillId AND SavedBy = @UserId) OR EXISTS (SELECT 1 FROM bill.Bill WHERE BillId = @BillId AND CreatedBy = @UserId)
  BEGIN
    INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'ApprovalDenied', N'Bill', @BillId, N'Prepared this bill');
    THROW 51015, 'You prepared this bill, so someone else must approve it.', 1;
  END;
  BEGIN TRANSACTION;
  SELECT @Status = Status, @Version = CurrentVersion FROM bill.Bill WITH (UPDLOCK, HOLDLOCK) WHERE BillId = @BillId;
  -- A second click with the same decision changes nothing.
  IF EXISTS (SELECT 1 FROM bill.Decision WHERE BillId = @BillId AND VersionNo = @VersionNo AND DecidedBy = @UserId AND Decision = @Decision)
  BEGIN
    COMMIT;
    RETURN;
  END;
  SELECT @Hash = ContentHash FROM bill.BillVersion WHERE BillId = @BillId AND VersionNo = @VersionNo;
  IF @Version IS NULL OR @Version <> @VersionNo OR @Hash IS NULL OR @ContentHash IS NULL OR @Hash <> @ContentHash THROW 51016, 'The bill has changed. Please review the new version.', 1;
  IF @Status <> N'Submitted' THROW 51017, 'This bill is not waiting for a decision.', 1;
  INSERT bill.Decision (BillId, VersionNo, Decision, DecidedBy, Comment) VALUES (@BillId, @VersionNo, @Decision, @UserId, @Comment);
  UPDATE bill.Bill SET Status = CASE @Decision WHEN N'Approve' THEN N'Approved' WHEN N'Return' THEN N'Returned' ELSE N'Rejected' END WHERE BillId = @BillId;
  IF @Decision = N'Approve' INSERT ops.Posting (BillId, VersionNo) VALUES (@BillId, @VersionNo);
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, @Decision, N'Bill', @BillId, CONCAT(N'Version ', @VersionNo));
  COMMIT;
END;
GO

-- Gives one posting to one worker. MustLookUp = 1 means: look in SAP for OurReference before posting.
CREATE PROCEDURE ops.TakePosting @Worker nvarchar(60), @LeaseSeconds int AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @Now datetime2(3) = SYSUTCDATETIME();
  WITH NextOne AS (
    SELECT TOP (1) * FROM ops.Posting WITH (UPDLOCK, READPAST, ROWLOCK)
    WHERE (Status = N'Waiting' AND NextTryAt <= @Now) OR (Status = N'Working' AND LeaseUntil < @Now)
    ORDER BY NextTryAt, PostingId)
  UPDATE NextOne SET MustLookUp = CASE WHEN Status = N'Working' THEN 1 ELSE MustLookUp END,
    Status = N'Working', Worker = @Worker, LeaseUntil = DATEADD(SECOND, @LeaseSeconds, @Now), Attempts += 1
  OUTPUT inserted.PostingId, inserted.BillId, inserted.VersionNo, inserted.OurReference, inserted.MustLookUp, inserted.Attempts;
END;
GO

-- @Outcome: Posted, Refused, Later (SAP surely did not save it), Unknown (no answer) or Person (lookup did not settle it).
CREATE PROCEDURE ops.FinishPosting @PostingId int, @Worker nvarchar(60), @Outcome nvarchar(10), @SapDocument nvarchar(20) = NULL, @Message nvarchar(500) = NULL AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  IF @Outcome NOT IN (N'Posted', N'Refused', N'Later', N'Unknown', N'Person') THROW 51018, 'Unknown outcome.', 1;
  IF @Outcome = N'Posted' AND @SapDocument IS NULL THROW 51019, 'The SAP document number is missing.', 1;
  DECLARE @BillId int;
  BEGIN TRANSACTION;
  UPDATE ops.Posting SET @BillId = BillId,
    Status = CASE WHEN @Outcome IN (N'Later', N'Unknown') THEN N'Waiting' ELSE @Outcome END,
    MustLookUp = CASE WHEN @Outcome = N'Unknown' THEN 1 ELSE MustLookUp END,
    NextTryAt = DATEADD(SECOND, CASE WHEN Attempts > 6 THEN 640 ELSE 10 * POWER(2, Attempts - 1) END, SYSUTCDATETIME()),
    Worker = NULL, LeaseUntil = NULL, SapDocument = ISNULL(@SapDocument, SapDocument), Message = @Message
  WHERE PostingId = @PostingId AND Status = N'Working' AND Worker = @Worker;
  IF @@ROWCOUNT = 0 THROW 51020, 'Another worker has taken over this posting.', 1;
  IF @Outcome IN (N'Posted', N'Refused') UPDATE bill.Bill SET Status = @Outcome, SapDocument = @SapDocument WHERE BillId = @BillId;
  INSERT ops.AuditLog (Action, ObjectType, ObjectId, Detail) VALUES (CONCAT(N'Posting', @Outcome), N'Bill', @BillId, ISNULL(@SapDocument, @Message));
  COMMIT;
END;
GO
