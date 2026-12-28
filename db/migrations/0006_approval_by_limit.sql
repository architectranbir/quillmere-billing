-- Finance approves only when a bill crosses a limit. Every other bill goes to SAP when the manager submits it.
CREATE FUNCTION ref.WriteOffLimitOf (@ProjectId nvarchar(40)) RETURNS decimal(19,2) AS
BEGIN
  RETURN ISNULL((SELECT TOP (1) l.Amount FROM ref.WriteOffLimit l JOIN sap.BillingDetail d ON d.BusinessUnit = l.BusinessUnit WHERE d.ProjectId = @ProjectId AND l.ValidFrom <= SYSUTCDATETIME() ORDER BY l.ValidFrom DESC),
    ISNULL(ref.CurrentSetting(N'WriteOffApprovalLimit'), 0));
END;
GO

-- Why Finance has to approve this version, or NULL when nobody has to. An amount equal to a limit is inside it.
CREATE FUNCTION bill.ApprovalReason (@BillId int, @VersionNo int) RETURNS nvarchar(200) AS
BEGIN
  DECLARE @WriteOff decimal(19,2), @Open decimal(19,2), @Limit decimal(19,2), @Percent decimal(19,2) = ref.CurrentSetting(N'WriteOffApprovalPercent');
  SELECT @WriteOff = SUM(WriteOffAmount), @Open = SUM(OpenAmount) FROM bill.BillLine WHERE BillId = @BillId AND VersionNo = @VersionNo;
  SELECT @Limit = ref.WriteOffLimitOf(ProjectId) FROM bill.Bill WHERE BillId = @BillId;
  RETURN CASE
    WHEN ref.CurrentSetting(N'ApproveEveryBill') = 1 THEN N'Every bill needs an approval'
    WHEN @WriteOff > @Limit THEN CONCAT(N'The write-off is above the limit of ', FORMAT(@Limit, N'#,0.##', N'en-GB'))
    WHEN @Percent > 0 AND @WriteOff * 100 > @Percent * @Open THEN CONCAT(N'The write-off is more than ', FORMAT(@Percent, N'0.##', N'en-GB'), N'% of the open amount')
  END;
END;
GO

CREATE OR ALTER PROCEDURE bill.Submit @BillId int, @VersionNo int, @UserId int, @SapCheckedAt datetime2(3), @NeedsApproval bit = NULL OUTPUT AS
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
  DECLARE @Why nvarchar(200) = bill.ApprovalReason(@BillId, @VersionNo);
  SET @NeedsApproval = CASE WHEN @Why IS NULL THEN 0 ELSE 1 END;
  UPDATE bill.Bill SET Status = CASE @NeedsApproval WHEN 1 THEN N'Submitted' ELSE N'Approved' END
  WHERE BillId = @BillId AND CurrentVersion = @VersionNo AND @VersionNo > 0 AND Status = N'Draft';
  IF @@ROWCOUNT = 0 THROW 51009, 'This version can no longer be submitted.', 1;
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'Submitted', N'Bill', @BillId, CONCAT(N'Version ', @VersionNo, N'. ', ISNULL(@Why, N'No approval needed')));
  -- Without a reason for an approval, the order to post is saved together with the submission.
  IF @NeedsApproval = 0 INSERT ops.Posting (BillId, VersionNo) VALUES (@BillId, @VersionNo);
  COMMIT;
END;
GO

GRANT EXECUTE ON ref.WriteOffLimitOf TO svc_billing_api;
GO
