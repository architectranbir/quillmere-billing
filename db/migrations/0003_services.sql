-- One open bill for each project, so an entry cannot be billed twice.
CREATE UNIQUE INDEX UX_Bill_OpenProject ON bill.Bill (ProjectId)
WHERE Status IN (N'Draft', N'Submitted', N'Approved', N'Returned', N'Refused');

-- Findings a manager has confirmed. The key holds the facts, so a changed fact needs a new confirmation.
CREATE TABLE bill.Confirmation (
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  FindingKey nvarchar(200) NOT NULL,
  ConfirmedBy int NOT NULL CONSTRAINT FK_Confirmation_User REFERENCES sec.AppUser (UserId),
  ConfirmedAt datetime2(3) NOT NULL CONSTRAINT DF_Confirmation_At DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_Confirmation PRIMARY KEY (BillId, VersionNo, FindingKey),
  CONSTRAINT FK_Confirmation_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo)
);

CREATE TABLE ops.Reminder (
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  ReminderNo int NOT NULL,
  At datetime2(3) NOT NULL CONSTRAINT DF_Reminder_At DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_Reminder PRIMARY KEY (BillId, VersionNo, ReminderNo)
);

CREATE TABLE ops.Alert (
  AlertId int IDENTITY NOT NULL CONSTRAINT PK_Alert PRIMARY KEY,
  Code nvarchar(40) NOT NULL,
  ObjectId nvarchar(50) NOT NULL,
  OpenedAt datetime2(3) NOT NULL CONSTRAINT DF_Alert_Opened DEFAULT SYSUTCDATETIME(),
  ClosedAt datetime2(3) NULL
);
CREATE UNIQUE INDEX UX_Alert_Open ON ops.Alert (Code, ObjectId) WHERE ClosedAt IS NULL;
GO

CREATE PROCEDURE bill.OpenBill @ProjectId nvarchar(40), @UserId int, @BillId int OUTPUT AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @Access nvarchar(12);
  EXEC sec.CheckProjectAccess @UserId, @ProjectId, @Access OUTPUT;
  IF @Access <> N'Allowed' THROW 51003, 'Not available.', 1;
  BEGIN TRANSACTION;
  SELECT @BillId = BillId FROM bill.Bill WITH (UPDLOCK, HOLDLOCK)
  WHERE ProjectId = @ProjectId AND Status IN (N'Draft', N'Submitted', N'Approved', N'Returned', N'Refused');
  IF @BillId IS NULL
  BEGIN
    INSERT bill.Bill (ProjectId, Status, CreatedBy) VALUES (@ProjectId, N'Draft', @UserId);
    SET @BillId = SCOPE_IDENTITY();
    INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId) VALUES (@UserId, N'Opened', N'Bill', @BillId);
  END;
  COMMIT;
END;
GO

-- A bill is visible to people on the project, and to approvers once it has been submitted.
CREATE PROCEDURE sec.CheckBillAccess @UserId int, @BillId int, @Result nvarchar(12) OUTPUT AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @ProjectId nvarchar(40), @Status nvarchar(20);
  SELECT @ProjectId = ProjectId, @Status = Status FROM bill.Bill WHERE BillId = @BillId;
  IF @ProjectId IS NULL
  BEGIN
    SET @Result = N'Denied';
    RETURN;
  END;
  IF @Status IN (N'Submitted', N'Approved', N'Returned', N'Rejected', N'Posted', N'Refused')
     AND EXISTS (SELECT 1 FROM sec.AppUser WHERE UserId = @UserId AND IsApprover = 1 AND IsActive = 1)
  BEGIN
    SET @Result = N'Allowed';
    RETURN;
  END;
  EXEC sec.CheckProjectAccess @UserId, @ProjectId, @Result OUTPUT;
END;
GO

-- Refuses a version when an amount in SAP is no longer the amount on the bill.
CREATE PROCEDURE bill.CheckAgainstCopy @BillId int, @VersionNo int AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM bill.BillLine l LEFT JOIN sap.OpenEntry e ON e.EntryId = l.EntryId
             WHERE l.BillId = @BillId AND l.VersionNo = @VersionNo AND (e.EntryId IS NULL OR e.IsDeleted = 1 OR e.OpenAmount <> l.OpenAmount))
    THROW 51021, 'Amounts have changed in SAP. Open the bill again and save it.', 1;
END;
GO

-- Saves one project as read from SAP. Rows that SAP no longer has are marked as deleted. Unchanged rows are not rewritten.
CREATE PROCEDURE sap.ApplyProject @Project nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  IF ISJSON(@Project) <> 1 OR JSON_VALUE(@Project, '$.projectId') IS NULL THROW 51022, 'The project from SAP is not valid.', 1;
  DECLARE @Id nvarchar(40) = JSON_VALUE(@Project, '$.projectId'), @Now datetime2(3) = SYSUTCDATETIME();
  BEGIN TRANSACTION;

  UPDATE t WITH (UPDLOCK, HOLDLOCK) SET ProjectName = s.projectName, Stage = s.stage, OrgId = s.orgId, Category = s.category, Currency = s.currency, StartDate = s.startDate, EndDate = s.endDate,
    CustomerId = s.customerId, CustomerName = s.customerName, ProfitCentre = s.profitCentre, UsesProjectBilling = s.usesProjectBilling, PurchaseOrder = s.purchaseOrder, SapChangedOn = s.changedOn, SyncedAt = @Now, IsDeleted = 0
  FROM sap.Project t CROSS JOIN OPENJSON(@Project) WITH (projectName nvarchar(80), stage nvarchar(10), orgId nvarchar(10), category nvarchar(10), currency char(3), startDate date, endDate date,
    customerId nvarchar(20), customerName nvarchar(120), profitCentre nvarchar(20), usesProjectBilling bit, purchaseOrder nvarchar(40), changedOn datetime2(3)) s
  WHERE t.ProjectId = @Id;
  IF @@ROWCOUNT = 0
    INSERT sap.Project (ProjectId, ProjectName, Stage, OrgId, Category, Currency, StartDate, EndDate, CustomerId, CustomerName, ProfitCentre, UsesProjectBilling, PurchaseOrder, SapChangedOn, SyncedAt)
    SELECT @Id, projectName, stage, orgId, category, currency, startDate, endDate, customerId, customerName, profitCentre, usesProjectBilling, purchaseOrder, changedOn, @Now
    FROM OPENJSON(@Project) WITH (projectName nvarchar(80), stage nvarchar(10), orgId nvarchar(10), category nvarchar(10), currency char(3), startDate date, endDate date,
      customerId nvarchar(20), customerName nvarchar(120), profitCentre nvarchar(20), usesProjectBilling bit, purchaseOrder nvarchar(40), changedOn datetime2(3));

  DECLARE @W TABLE (Id nvarchar(50) NOT NULL PRIMARY KEY, Name nvarchar(80) NOT NULL, StartDate date NULL, EndDate date NULL, Blocked bit NOT NULL, ChangedOn datetime2(3) NULL);
  INSERT @W SELECT workPackageId, name, startDate, endDate, ISNULL(blocked, 0), changedOn FROM OPENJSON(@Project, '$.workPackages')
    WITH (workPackageId nvarchar(50), name nvarchar(80), startDate date, endDate date, blocked bit, changedOn datetime2(3));
  UPDATE t SET WorkPackageName = s.Name, StartDate = s.StartDate, EndDate = s.EndDate, TimePostingBlocked = s.Blocked, SapChangedOn = s.ChangedOn, SyncedAt = @Now, IsDeleted = 0
  FROM sap.WorkPackage t JOIN @W s ON s.Id = t.WorkPackageId
  WHERE t.ProjectId = @Id AND EXISTS (SELECT s.Name, s.StartDate, s.EndDate, s.Blocked, s.ChangedOn, CAST(0 AS bit) EXCEPT SELECT t.WorkPackageName, t.StartDate, t.EndDate, t.TimePostingBlocked, t.SapChangedOn, t.IsDeleted);
  INSERT sap.WorkPackage (ProjectId, WorkPackageId, WorkPackageName, StartDate, EndDate, TimePostingBlocked, SapChangedOn, SyncedAt)
  SELECT @Id, Id, Name, StartDate, EndDate, Blocked, ChangedOn, @Now FROM @W s WHERE NOT EXISTS (SELECT 1 FROM sap.WorkPackage t WHERE t.ProjectId = @Id AND t.WorkPackageId = s.Id);
  UPDATE sap.WorkPackage SET IsDeleted = 1, SyncedAt = @Now WHERE ProjectId = @Id AND IsDeleted = 0 AND WorkPackageId NOT IN (SELECT Id FROM @W);

  DECLARE @H TABLE (Wp nvarchar(50) NOT NULL, Demand nvarchar(20) NOT NULL, PlanVersion nvarchar(10) NOT NULL, Supply nvarchar(20) NOT NULL, Y smallint NOT NULL, M tinyint NOT NULL, Partner nvarchar(20) NULL, Hours decimal(12,2) NOT NULL,
    PRIMARY KEY (Wp, Demand, PlanVersion, Supply, Y, M));
  INSERT @H SELECT workPackageId, demandId, planVersion, ISNULL(supplyId, N''), [year], [month], partnerId, hours FROM OPENJSON(@Project, '$.plannedHours')
    WITH (workPackageId nvarchar(50), demandId nvarchar(20), planVersion nvarchar(10), supplyId nvarchar(20), [year] smallint, [month] tinyint, partnerId nvarchar(20), hours decimal(12,2));
  UPDATE t SET SapPartnerId = s.Partner, Hours = s.Hours, SyncedAt = @Now, IsDeleted = 0
  FROM sap.PlannedHours t JOIN @H s ON s.Wp = t.WorkPackageId AND s.Demand = t.DemandId AND s.PlanVersion = t.PlanVersion AND s.Supply = t.SupplyId AND s.Y = t.CalendarYear AND s.M = t.CalendarMonth
  WHERE t.ProjectId = @Id AND EXISTS (SELECT s.Partner, s.Hours, CAST(0 AS bit) EXCEPT SELECT t.SapPartnerId, t.Hours, t.IsDeleted);
  INSERT sap.PlannedHours (ProjectId, WorkPackageId, DemandId, PlanVersion, SupplyId, CalendarYear, CalendarMonth, SapPartnerId, Hours, SyncedAt)
  SELECT @Id, Wp, Demand, PlanVersion, Supply, Y, M, Partner, Hours, @Now FROM @H s
  WHERE NOT EXISTS (SELECT 1 FROM sap.PlannedHours t WHERE t.ProjectId = @Id AND s.Wp = t.WorkPackageId AND s.Demand = t.DemandId AND s.PlanVersion = t.PlanVersion AND s.Supply = t.SupplyId AND s.Y = t.CalendarYear AND s.M = t.CalendarMonth);
  UPDATE t SET IsDeleted = 1, SyncedAt = @Now FROM sap.PlannedHours t WHERE t.ProjectId = @Id AND t.IsDeleted = 0
    AND NOT EXISTS (SELECT 1 FROM @H s WHERE s.Wp = t.WorkPackageId AND s.Demand = t.DemandId AND s.PlanVersion = t.PlanVersion AND s.Supply = t.SupplyId AND s.Y = t.CalendarYear AND s.M = t.CalendarMonth);

  DECLARE @B TABLE (Id nvarchar(50) NOT NULL PRIMARY KEY, Description nvarchar(80) NOT NULL, NextDate date NULL, Block nvarchar(100) NULL);
  INSERT @B SELECT billingElementId, description, nextBillingDate, blockReason FROM OPENJSON(@Project, '$.billingElements')
    WITH (billingElementId nvarchar(50), description nvarchar(80), nextBillingDate date, blockReason nvarchar(100));
  UPDATE t SET Description = s.Description, NextBillingDate = s.NextDate, BlockReason = s.Block, SyncedAt = @Now, IsDeleted = 0
  FROM sap.BillingElement t JOIN @B s ON s.Id = t.BillingElementId
  WHERE t.ProjectId = @Id AND EXISTS (SELECT s.Description, s.NextDate, s.Block, CAST(0 AS bit) EXCEPT SELECT t.Description, t.NextBillingDate, t.BlockReason, t.IsDeleted);
  INSERT sap.BillingElement (BillingElementId, ProjectId, Description, NextBillingDate, BlockReason, SyncedAt)
  SELECT Id, @Id, Description, NextDate, Block, @Now FROM @B s WHERE NOT EXISTS (SELECT 1 FROM sap.BillingElement t WHERE t.BillingElementId = s.Id);
  UPDATE sap.BillingElement SET IsDeleted = 1, SyncedAt = @Now WHERE ProjectId = @Id AND IsDeleted = 0 AND BillingElementId NOT IN (SELECT Id FROM @B);

  DELETE sap.AgreedRate WHERE ProjectId = @Id;
  INSERT sap.AgreedRate (ProjectId, Grade, HourlyRate, SyncedAt) SELECT @Id, grade, hourlyRate, @Now FROM OPENJSON(@Project, '$.rates') WITH (grade nvarchar(30), hourlyRate decimal(19,2));

  DECLARE @E TABLE (Id nvarchar(50) NOT NULL PRIMARY KEY, Element nvarchar(50) NOT NULL, EntryType nvarchar(10) NOT NULL, PostingDate date NOT NULL, Partner nvarchar(20) NULL, Grade nvarchar(30) NULL, EntryText nvarchar(200) NULL,
    Quantity decimal(12,2) NOT NULL, Rate decimal(19,2) NULL, Amount decimal(19,2) NOT NULL);
  INSERT @E SELECT entryId, billingElementId, type, postingDate, partnerId, grade, text, quantity, appliedRate, openAmount FROM OPENJSON(@Project, '$.openEntries')
    WITH (entryId nvarchar(50), billingElementId nvarchar(50), type nvarchar(10), postingDate date, partnerId nvarchar(20), grade nvarchar(30), text nvarchar(200), quantity decimal(12,2), appliedRate decimal(19,2), openAmount decimal(19,2));
  UPDATE t SET BillingElementId = s.Element, EntryType = s.EntryType, PostingDate = s.PostingDate, SapPartnerId = s.Partner, Grade = s.Grade, EntryText = s.EntryText, Quantity = s.Quantity, AppliedRate = s.Rate, OpenAmount = s.Amount, SyncedAt = @Now, IsDeleted = 0
  FROM sap.OpenEntry t JOIN @E s ON s.Id = t.EntryId
  WHERE EXISTS (SELECT s.Element, s.EntryType, s.PostingDate, s.Partner, s.Grade, s.EntryText, s.Quantity, s.Rate, s.Amount, CAST(0 AS bit)
         EXCEPT SELECT t.BillingElementId, t.EntryType, t.PostingDate, t.SapPartnerId, t.Grade, t.EntryText, t.Quantity, t.AppliedRate, t.OpenAmount, t.IsDeleted);
  INSERT sap.OpenEntry (EntryId, BillingElementId, EntryType, PostingDate, SapPartnerId, Grade, EntryText, Quantity, AppliedRate, OpenAmount, SyncedAt)
  SELECT Id, Element, EntryType, PostingDate, Partner, Grade, EntryText, Quantity, Rate, Amount, @Now FROM @E s WHERE NOT EXISTS (SELECT 1 FROM sap.OpenEntry t WHERE t.EntryId = s.Id);
  UPDATE t SET IsDeleted = 1, SyncedAt = @Now FROM sap.OpenEntry t JOIN sap.BillingElement b ON b.BillingElementId = t.BillingElementId
  WHERE b.ProjectId = @Id AND t.IsDeleted = 0 AND t.EntryId NOT IN (SELECT Id FROM @E);

  UPDATE ops.ProjectLoad SET FinishedAt = @Now, Error = NULL WHERE ProjectId = @Id AND FinishedAt IS NULL;
  COMMIT;
END;
GO

-- One role for each service that uses the database. web-bff, rules-service and agent-host have no access at all.
CREATE ROLE svc_billing_api;
CREATE ROLE svc_sync_worker;
CREATE ROLE svc_sap_gateway;
CREATE ROLE svc_workflow_worker;
CREATE ROLE svc_monitor;
GO
GRANT SELECT ON SCHEMA::sap TO svc_billing_api;
GRANT SELECT ON SCHEMA::bill TO svc_billing_api;
GRANT SELECT ON SCHEMA::ref TO svc_billing_api;
GRANT EXECUTE ON ref.CurrentSetting TO svc_billing_api;
GRANT SELECT ON sec.AppUser TO svc_billing_api;
GRANT SELECT ON sec.ProjectAssignment TO svc_billing_api;
GRANT SELECT ON ops.Posting TO svc_billing_api;
GRANT SELECT ON ops.AuditLog TO svc_billing_api;
GRANT EXECUTE ON sec.CheckProjectAccess TO svc_billing_api;
GRANT EXECUTE ON sec.CheckBillAccess TO svc_billing_api;
GRANT EXECUTE ON ops.OpenProject TO svc_billing_api;
GRANT EXECUTE ON SCHEMA::bill TO svc_billing_api;
GRANT INSERT ON bill.Confirmation TO svc_billing_api;

GRANT SELECT ON SCHEMA::sap TO svc_sync_worker;
GRANT UPDATE ON sap.Project TO svc_sync_worker;
GRANT EXECUTE ON sap.ApplyProject TO svc_sync_worker;
GRANT EXECUTE ON sec.ApplyAssignments TO svc_sync_worker;
GRANT SELECT ON sec.AppUser TO svc_sync_worker;
GRANT SELECT ON sec.ProjectAssignment TO svc_sync_worker;
GRANT EXECUTE ON ref.CurrentSetting TO svc_sync_worker;
GRANT SELECT, INSERT, UPDATE ON ops.SyncState TO svc_sync_worker;
GRANT SELECT, UPDATE ON ops.ProjectLoad TO svc_sync_worker;

GRANT EXECUTE ON ops.TakePosting TO svc_sap_gateway;
GRANT EXECUTE ON ops.FinishPosting TO svc_sap_gateway;
GRANT SELECT ON SCHEMA::bill TO svc_sap_gateway;
GRANT SELECT ON SCHEMA::sap TO svc_sap_gateway;

GRANT SELECT ON SCHEMA::bill TO svc_workflow_worker;
GRANT EXECUTE ON ref.CurrentSetting TO svc_workflow_worker;
GRANT SELECT, INSERT ON ops.Reminder TO svc_workflow_worker;

GRANT SELECT ON SCHEMA::ops TO svc_monitor;
GRANT EXECUTE ON ref.CurrentSetting TO svc_monitor;
GRANT INSERT, UPDATE ON ops.Alert TO svc_monitor;
GO
