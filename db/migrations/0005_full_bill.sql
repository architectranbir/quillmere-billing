-- Fixed price, accruals, tax, currency, margin and the text of the bill.
ALTER TABLE sap.BillingDetail ADD
  TaxCode nvarchar(10) NULL,
  IsFixedPrice bit NOT NULL CONSTRAINT DF_BillingDetail_Fixed DEFAULT 0,
  ContractValue decimal(19,2) NULL,
  BilledToDate decimal(19,2) NULL,
  -- Cost of the open entries as one sum. Never the cost of a person.
  OpenCost decimal(19,2) NULL,
  PlannedMargin decimal(5,2) NULL;
ALTER TABLE sap.OpenEntry ADD WorkPackageId nvarchar(50) NULL, DueOn date NULL, ExpenseType nvarchar(40) NULL;
ALTER TABLE sap.OpenEntry DROP CONSTRAINT CK_OpenEntry_Type;
ALTER TABLE sap.OpenEntry ADD CONSTRAINT CK_OpenEntry_Type CHECK (EntryType IN (N'Time', N'Expense', N'Milestone'));

-- Looks after stuck work. Sees references and messages, never amounts or customers.
ALTER TABLE sec.AppUser ADD IsSupport bit NOT NULL CONSTRAINT DF_AppUser_Support DEFAULT 0;

CREATE TABLE sap.PlannedExpense (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_PlannedExpense_Project REFERENCES sap.Project (ProjectId),
  ExpenseType nvarchar(40) NOT NULL,
  Amount decimal(19,2) NOT NULL,
  CONSTRAINT PK_PlannedExpense PRIMARY KEY (ProjectId, ExpenseType)
);
-- Known in SAP, but not booked yet: an expense claim that waits for a signature, an invoice that is still to come.
CREATE TABLE sap.PendingItem (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_PendingItem_Project REFERENCES sap.Project (ProjectId),
  ItemId nvarchar(50) NOT NULL,
  ItemType nvarchar(10) NOT NULL CONSTRAINT CK_PendingItem_Type CHECK (ItemType IN (N'Expense', N'Invoice')),
  ItemText nvarchar(200) NOT NULL,
  Amount decimal(19,2) NOT NULL,
  ExpectedOn date NULL,
  CONSTRAINT PK_PendingItem PRIMARY KEY (ProjectId, ItemId)
);
CREATE TABLE sap.ExchangeRate (
  FromCurrency char(3) NOT NULL,
  ToCurrency char(3) NOT NULL,
  RateDate date NOT NULL,
  Rate decimal(19,6) NOT NULL,
  Source nvarchar(60) NOT NULL,
  CONSTRAINT PK_ExchangeRate PRIMARY KEY (FromCurrency, ToCurrency, RateDate)
);
CREATE TABLE ref.TaxCode (
  Code nvarchar(10) NOT NULL,
  ValidFrom date NOT NULL,
  Description nvarchar(80) NOT NULL,
  Percentage decimal(5,2) NOT NULL,
  NeedsConfirmation bit NOT NULL,
  CONSTRAINT PK_TaxCode PRIMARY KEY (Code, ValidFrom)
);

-- What the customer reads on the bill. Part of the version, so the approver approves it too.
CREATE TABLE bill.BillText (
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  Text nvarchar(1000) NOT NULL,
  DraftedByAi bit NOT NULL,
  CONSTRAINT PK_BillText PRIMARY KEY (BillId, VersionNo),
  CONSTRAINT FK_BillText_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo)
);

-- Accruals to post to SAP. Works like ops.Posting: one worker at a time, our reference, lookup before repeat.
CREATE TABLE ops.Accrual (
  AccrualId int IDENTITY NOT NULL CONSTRAINT PK_Accrual PRIMARY KEY,
  ProjectId nvarchar(40) NOT NULL,
  ItemId nvarchar(50) NOT NULL,
  ItemText nvarchar(200) NOT NULL,
  Amount decimal(19,2) NOT NULL,
  RequestedBy int NOT NULL CONSTRAINT FK_Accrual_User REFERENCES sec.AppUser (UserId),
  RequestedAt datetime2(3) NOT NULL CONSTRAINT DF_Accrual_Requested DEFAULT SYSUTCDATETIME(),
  OurReference AS (CONCAT(N'QA-', AccrualId)) PERSISTED NOT NULL,
  Status nvarchar(10) NOT NULL CONSTRAINT DF_Accrual_Status DEFAULT N'Waiting' CONSTRAINT CK_Accrual_Status CHECK (Status IN (N'Waiting', N'Working', N'Posted', N'Refused', N'Person')),
  MustLookUp bit NOT NULL CONSTRAINT DF_Accrual_LookUp DEFAULT 0,
  Attempts int NOT NULL CONSTRAINT DF_Accrual_Attempts DEFAULT 0,
  NextTryAt datetime2(3) NOT NULL CONSTRAINT DF_Accrual_Next DEFAULT SYSUTCDATETIME(),
  Worker nvarchar(60) NULL,
  LeaseUntil datetime2(3) NULL,
  SapDocument nvarchar(20) NULL,
  Message nvarchar(500) NULL
);
-- The same item is never accrued twice, unless SAP refused the first try.
CREATE UNIQUE INDEX UX_Accrual_Item ON ops.Accrual (ProjectId, ItemId) WHERE Status IN (N'Waiting', N'Working', N'Posted', N'Person');
GO
CREATE TRIGGER bill.BillText_NoChange ON bill.BillText INSTEAD OF UPDATE, DELETE AS
THROW 51000, 'A saved version cannot be changed.', 1;
GO

CREATE OR ALTER PROCEDURE bill.SaveVersion @BillId int, @ExpectedVersion int, @UserId int, @Lines nvarchar(max), @NewVersion int OUTPUT, @Text nvarchar(1000) = NULL, @DraftedByAi bit = 0 AS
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
  SELECT @Hash = HASHBYTES('SHA2_256', CONCAT((SELECT EntryId, OpenAmount, Bill, Postpone, WriteOff, Reason FROM @L ORDER BY EntryId FOR JSON PATH), N'|', @Text));
  BEGIN TRANSACTION;
  SELECT @Status = Status, @Version = CurrentVersion FROM bill.Bill WITH (UPDLOCK, HOLDLOCK) WHERE BillId = @BillId;
  IF @Status NOT IN (N'Draft', N'Returned', N'Submitted', N'Refused') THROW 51008, 'This bill can no longer be changed.', 1;
  IF @Version <> @ExpectedVersion THROW 51009, 'Someone saved a newer version.', 1;
  SET @NewVersion = @Version + 1;
  INSERT bill.BillVersion (BillId, VersionNo, ContentHash, BillAmount, PostponeAmount, WriteOffAmount, SavedBy)
  SELECT @BillId, @NewVersion, @Hash, SUM(Bill), SUM(Postpone), SUM(WriteOff), @UserId FROM @L;
  INSERT bill.BillLine (BillId, VersionNo, EntryId, OpenAmount, BillAmount, PostponeAmount, WriteOffAmount, WriteOffReason)
  SELECT @BillId, @NewVersion, EntryId, OpenAmount, Bill, Postpone, WriteOff, Reason FROM @L;
  IF LEN(LTRIM(ISNULL(@Text, N''))) > 0 INSERT bill.BillText (BillId, VersionNo, Text, DraftedByAi) VALUES (@BillId, @NewVersion, @Text, @DraftedByAi);
  UPDATE bill.Bill SET CurrentVersion = @NewVersion, Status = N'Draft' WHERE BillId = @BillId;
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'Saved', N'Bill', @BillId, CONCAT(N'Version ', @NewVersion));
  COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE sap.SaveProject @Project nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  BEGIN TRANSACTION;
  EXEC sap.ApplyProject @Project;
  DECLARE @Id nvarchar(40) = JSON_VALUE(@Project, '$.projectId');
  DELETE sap.BillingDetail WHERE ProjectId = @Id;
  INSERT sap.BillingDetail (ProjectId, BusinessUnit, BillingEmail, BillingCurrency, IsMemberFirm, EndClient, ReceivingCode, TaxCode, IsFixedPrice, ContractValue, BilledToDate, OpenCost, PlannedMargin)
  SELECT @Id, businessUnit, billingEmail, billingCurrency, ISNULL(memberFirm, 0), endClient, receivingCode, taxCode, ISNULL(fixedPrice, 0), contractValue, billedToDate, openCost, plannedMargin FROM OPENJSON(@Project)
    WITH (businessUnit nvarchar(40), billingEmail nvarchar(200), billingCurrency char(3), memberFirm bit, endClient nvarchar(120), receivingCode nvarchar(40), taxCode nvarchar(10), fixedPrice bit, contractValue decimal(19,2),
      billedToDate decimal(19,2), openCost decimal(19,2), plannedMargin decimal(5,2));
  DELETE sap.PlannedPerson WHERE ProjectId = @Id;
  INSERT sap.PlannedPerson (ProjectId, SapPartnerId, IsChargeable)
  SELECT @Id, partnerId, MIN(CAST(ISNULL(chargeable, 1) AS int)) FROM OPENJSON(@Project, '$.plannedHours') WITH (partnerId nvarchar(20), chargeable bit) WHERE partnerId IS NOT NULL GROUP BY partnerId;
  DELETE sap.PlannedExpense WHERE ProjectId = @Id;
  INSERT sap.PlannedExpense (ProjectId, ExpenseType, Amount) SELECT @Id, type, amount FROM OPENJSON(@Project, '$.plannedExpenses') WITH (type nvarchar(40), amount decimal(19,2));
  DELETE sap.PendingItem WHERE ProjectId = @Id;
  INSERT sap.PendingItem (ProjectId, ItemId, ItemType, ItemText, Amount, ExpectedOn)
  SELECT @Id, itemId, type, text, amount, expectedOn FROM OPENJSON(@Project, '$.pendingItems') WITH (itemId nvarchar(50), type nvarchar(10), text nvarchar(200), amount decimal(19,2), expectedOn date);
  UPDATE t SET WorkPackageId = s.workPackageId, DueOn = s.dueOn, ExpenseType = s.expenseType
  FROM sap.OpenEntry t JOIN OPENJSON(@Project, '$.openEntries') WITH (entryId nvarchar(50), workPackageId nvarchar(50), dueOn date, expenseType nvarchar(40)) s ON s.entryId = t.EntryId
  WHERE EXISTS (SELECT s.workPackageId, s.dueOn, s.expenseType EXCEPT SELECT t.WorkPackageId, t.DueOn, t.ExpenseType);
  MERGE sap.ExchangeRate AS t USING (SELECT fromCurrency, toCurrency, rate, rateDate, source FROM OPENJSON(@Project, '$.exchangeRate') WITH (fromCurrency char(3), toCurrency char(3), rate decimal(19,6), rateDate date, source nvarchar(60)) WHERE rate IS NOT NULL) AS s
    ON t.FromCurrency = s.fromCurrency AND t.ToCurrency = s.toCurrency AND t.RateDate = s.rateDate
  WHEN MATCHED THEN UPDATE SET Rate = s.rate, Source = s.source
  WHEN NOT MATCHED THEN INSERT (FromCurrency, ToCurrency, RateDate, Rate, Source) VALUES (s.fromCurrency, s.toCurrency, s.rateDate, s.rate, s.source);
  UPDATE t SET TimesPostponed = ISNULL(s.timesPostponed, 0) FROM sap.OpenEntry t JOIN OPENJSON(@Project, '$.openEntries') WITH (entryId nvarchar(50), timesPostponed int) s ON s.entryId = t.EntryId
  WHERE t.TimesPostponed <> ISNULL(s.timesPostponed, 0);
  COMMIT;
END;
GO

CREATE PROCEDURE ops.RequestAccrual @ProjectId nvarchar(40), @ItemId nvarchar(50), @UserId int AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @Access nvarchar(12);
  EXEC sec.CheckProjectAccess @UserId, @ProjectId, @Access OUTPUT;
  IF @Access <> N'Allowed' THROW 51003, 'Not available.', 1;
  BEGIN TRANSACTION;
  IF NOT EXISTS (SELECT 1 FROM ops.Accrual WITH (UPDLOCK, HOLDLOCK) WHERE ProjectId = @ProjectId AND ItemId = @ItemId AND Status <> N'Refused')
  BEGIN
    INSERT ops.Accrual (ProjectId, ItemId, ItemText, Amount, RequestedBy) SELECT ProjectId, ItemId, ItemText, Amount, @UserId FROM sap.PendingItem WHERE ProjectId = @ProjectId AND ItemId = @ItemId;
    IF @@ROWCOUNT = 0 THROW 51023, 'This item is no longer waiting in SAP.', 1;
    INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId, Detail) VALUES (@UserId, N'AccrualRequested', N'Project', @ProjectId, @ItemId);
  END;
  COMMIT;
END;
GO

CREATE PROCEDURE ops.TakeAccrual @Worker nvarchar(60), @LeaseSeconds int AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @Now datetime2(3) = SYSUTCDATETIME();
  WITH NextOne AS (
    SELECT TOP (1) * FROM ops.Accrual WITH (UPDLOCK, READPAST, ROWLOCK)
    WHERE (Status = N'Waiting' AND NextTryAt <= @Now) OR (Status = N'Working' AND LeaseUntil < @Now) ORDER BY NextTryAt, AccrualId)
  UPDATE NextOne SET MustLookUp = CASE WHEN Status = N'Working' THEN 1 ELSE MustLookUp END, Status = N'Working', Worker = @Worker, LeaseUntil = DATEADD(SECOND, @LeaseSeconds, @Now), Attempts += 1
  OUTPUT inserted.AccrualId, inserted.ProjectId, inserted.ItemId, inserted.Amount, inserted.OurReference, inserted.MustLookUp, inserted.Attempts;
END;
GO

CREATE PROCEDURE ops.FinishAccrual @AccrualId int, @Worker nvarchar(60), @Outcome nvarchar(10), @SapDocument nvarchar(20) = NULL, @Message nvarchar(500) = NULL AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  IF @Outcome NOT IN (N'Posted', N'Refused', N'Later', N'Unknown', N'Person') THROW 51018, 'Unknown outcome.', 1;
  IF @Outcome = N'Posted' AND @SapDocument IS NULL THROW 51019, 'The SAP document number is missing.', 1;
  DECLARE @ProjectId nvarchar(40);
  BEGIN TRANSACTION;
  UPDATE ops.Accrual SET @ProjectId = ProjectId, Status = CASE WHEN @Outcome IN (N'Later', N'Unknown') THEN N'Waiting' ELSE @Outcome END, MustLookUp = CASE WHEN @Outcome = N'Unknown' THEN 1 ELSE MustLookUp END,
    NextTryAt = DATEADD(SECOND, CASE WHEN Attempts > 6 THEN 640 ELSE 10 * POWER(2, Attempts - 1) END, SYSUTCDATETIME()), Worker = NULL, LeaseUntil = NULL, SapDocument = ISNULL(@SapDocument, SapDocument), Message = @Message
  WHERE AccrualId = @AccrualId AND Status = N'Working' AND Worker = @Worker;
  IF @@ROWCOUNT = 0 THROW 51020, 'Another worker has taken over this accrual.', 1;
  INSERT ops.AuditLog (Action, ObjectType, ObjectId, Detail) VALUES (CONCAT(N'Accrual', @Outcome), N'Project', @ProjectId, ISNULL(@SapDocument, @Message));
  COMMIT;
END;
GO

-- Gives stuck work back to the worker. The worker looks in SAP for our reference first, so nothing is posted twice.
CREATE PROCEDURE ops.TryAgain @Reference nvarchar(40), @UserId int AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  IF NOT EXISTS (SELECT 1 FROM sec.AppUser WHERE UserId = @UserId AND IsSupport = 1 AND IsActive = 1) THROW 51003, 'Not available.', 1;
  DECLARE @Rows int;
  BEGIN TRANSACTION;
  UPDATE ops.Posting SET Status = N'Waiting', MustLookUp = 1, Attempts = 0, NextTryAt = SYSUTCDATETIME() WHERE OurReference = @Reference AND Status = N'Person';
  SET @Rows = @@ROWCOUNT;
  UPDATE ops.Accrual SET Status = N'Waiting', MustLookUp = 1, Attempts = 0, NextTryAt = SYSUTCDATETIME() WHERE OurReference = @Reference AND Status = N'Person';
  SET @Rows += @@ROWCOUNT;
  IF @Rows = 0 THROW 51024, 'This is already under way or finished.', 1;
  INSERT ops.AuditLog (UserId, Action, ObjectType, ObjectId) VALUES (@UserId, N'TryAgain', N'Reference', @Reference);
  COMMIT;
END;
GO

GRANT EXECUTE ON ops.TryAgain TO svc_billing_api;
GRANT SELECT ON ops.Alert TO svc_billing_api;
GRANT EXECUTE ON ops.RequestAccrual TO svc_billing_api;
GRANT SELECT ON ops.Accrual TO svc_billing_api;
GRANT EXECUTE ON ops.TakeAccrual TO svc_sap_gateway;
GRANT EXECUTE ON ops.FinishAccrual TO svc_sap_gateway;
DELETE ops.SyncState;
GO
