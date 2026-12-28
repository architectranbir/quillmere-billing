CREATE SCHEMA ref;
GO
CREATE SCHEMA sap;
GO
CREATE SCHEMA sec;
GO
CREATE SCHEMA bill;
GO
CREATE SCHEMA ops;
GO

-- Settings and limits. A new value is a new row, so old decisions can be explained.
CREATE TABLE ref.Setting (
  Code nvarchar(60) NOT NULL,
  ValidFrom datetime2(0) NOT NULL,
  Value decimal(19,2) NOT NULL,
  Owner nvarchar(60) NOT NULL,
  CONSTRAINT PK_Setting PRIMARY KEY (Code, ValidFrom)
);
GO

-- Read copy of SAP. Only sync-worker writes here.
CREATE TABLE sap.Project (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT PK_Project PRIMARY KEY,
  ProjectName nvarchar(80) NOT NULL,
  Stage nvarchar(10) NULL,
  OrgId nvarchar(10) NULL,
  Category nvarchar(10) NULL,
  Currency char(3) NOT NULL,
  StartDate date NULL,
  EndDate date NULL,
  CustomerId nvarchar(20) NULL,
  CustomerName nvarchar(120) NULL,
  ProfitCentre nvarchar(20) NULL,
  UsesProjectBilling bit NOT NULL CONSTRAINT DF_Project_Uses DEFAULT 0,
  PurchaseOrder nvarchar(40) NULL,
  SapChangedOn datetime2(3) NULL,
  SyncedAt datetime2(3) NOT NULL,
  IsDeleted bit NOT NULL CONSTRAINT DF_Project_Deleted DEFAULT 0
);

CREATE TABLE sap.WorkPackage (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_WorkPackage_Project REFERENCES sap.Project (ProjectId),
  WorkPackageId nvarchar(50) NOT NULL,
  WorkPackageName nvarchar(80) NOT NULL,
  StartDate date NULL,
  EndDate date NULL,
  TimePostingBlocked bit NOT NULL CONSTRAINT DF_WorkPackage_Blocked DEFAULT 0,
  SapChangedOn datetime2(3) NULL,
  SyncedAt datetime2(3) NOT NULL,
  IsDeleted bit NOT NULL CONSTRAINT DF_WorkPackage_Deleted DEFAULT 0,
  CONSTRAINT PK_WorkPackage PRIMARY KEY (ProjectId, WorkPackageId)
);

-- Planned hours per month. SupplyId is empty when nobody has been assigned yet.
CREATE TABLE sap.PlannedHours (
  ProjectId nvarchar(40) NOT NULL,
  WorkPackageId nvarchar(50) NOT NULL,
  DemandId nvarchar(20) NOT NULL,
  PlanVersion nvarchar(10) NOT NULL,
  SupplyId nvarchar(20) NOT NULL CONSTRAINT DF_PlannedHours_Supply DEFAULT N'',
  CalendarYear smallint NOT NULL,
  CalendarMonth tinyint NOT NULL,
  SapPartnerId nvarchar(20) NULL,
  Hours decimal(12,2) NOT NULL,
  SyncedAt datetime2(3) NOT NULL,
  IsDeleted bit NOT NULL CONSTRAINT DF_PlannedHours_Deleted DEFAULT 0,
  CONSTRAINT PK_PlannedHours PRIMARY KEY (ProjectId, WorkPackageId, DemandId, PlanVersion, SupplyId, CalendarYear, CalendarMonth),
  CONSTRAINT FK_PlannedHours_WorkPackage FOREIGN KEY (ProjectId, WorkPackageId) REFERENCES sap.WorkPackage (ProjectId, WorkPackageId),
  CONSTRAINT CK_PlannedHours_Month CHECK (CalendarMonth BETWEEN 1 AND 12)
);

CREATE TABLE sap.BillingElement (
  BillingElementId nvarchar(50) NOT NULL CONSTRAINT PK_BillingElement PRIMARY KEY,
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_BillingElement_Project REFERENCES sap.Project (ProjectId),
  Description nvarchar(80) NOT NULL,
  NextBillingDate date NULL,
  BlockReason nvarchar(100) NULL,
  SyncedAt datetime2(3) NOT NULL,
  IsDeleted bit NOT NULL CONSTRAINT DF_BillingElement_Deleted DEFAULT 0
);
CREATE INDEX IX_BillingElement_Project ON sap.BillingElement (ProjectId);

CREATE TABLE sap.AgreedRate (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_AgreedRate_Project REFERENCES sap.Project (ProjectId),
  Grade nvarchar(30) NOT NULL,
  HourlyRate decimal(19,2) NOT NULL,
  SyncedAt datetime2(3) NOT NULL,
  CONSTRAINT PK_AgreedRate PRIMARY KEY (ProjectId, Grade)
);

-- Time and expenses that can be billed.
CREATE TABLE sap.OpenEntry (
  EntryId nvarchar(50) NOT NULL CONSTRAINT PK_OpenEntry PRIMARY KEY,
  BillingElementId nvarchar(50) NOT NULL CONSTRAINT FK_OpenEntry_Element REFERENCES sap.BillingElement (BillingElementId),
  EntryType nvarchar(10) NOT NULL CONSTRAINT CK_OpenEntry_Type CHECK (EntryType IN (N'Time', N'Expense')),
  PostingDate date NOT NULL,
  SapPartnerId nvarchar(20) NULL,
  Grade nvarchar(30) NULL,
  EntryText nvarchar(200) NULL,
  Quantity decimal(12,2) NOT NULL,
  AppliedRate decimal(19,2) NULL,
  OpenAmount decimal(19,2) NOT NULL,
  SyncedAt datetime2(3) NOT NULL,
  IsDeleted bit NOT NULL CONSTRAINT DF_OpenEntry_Deleted DEFAULT 0
);
CREATE INDEX IX_OpenEntry_Element ON sap.OpenEntry (BillingElementId) INCLUDE (OpenAmount, IsDeleted);
GO

-- Who may see what.
CREATE TABLE sec.AppUser (
  UserId int IDENTITY NOT NULL CONSTRAINT PK_AppUser PRIMARY KEY,
  SignInName nvarchar(120) NOT NULL CONSTRAINT UQ_AppUser_SignIn UNIQUE,
  DisplayName nvarchar(80) NOT NULL,
  SapPartnerId nvarchar(20) NOT NULL CONSTRAINT UQ_AppUser_Partner UNIQUE,
  IsApprover bit NOT NULL CONSTRAINT DF_AppUser_Approver DEFAULT 0,
  IsActive bit NOT NULL CONSTRAINT DF_AppUser_Active DEFAULT 1,
  AssignmentsCheckedAt datetime2(3) NULL,
  AccessVersion int NOT NULL CONSTRAINT DF_AppUser_Version DEFAULT 0
);

CREATE TABLE sec.ProjectAssignment (
  AssignmentId bigint IDENTITY NOT NULL CONSTRAINT PK_ProjectAssignment PRIMARY KEY,
  UserId int NOT NULL CONSTRAINT FK_ProjectAssignment_User REFERENCES sec.AppUser (UserId),
  ProjectId nvarchar(40) NOT NULL,
  RoleCode nvarchar(20) NOT NULL,
  ValidFrom datetime2(3) NOT NULL,
  ValidTo datetime2(3) NULL,
  CONSTRAINT CK_ProjectAssignment_Period CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom)
);
CREATE UNIQUE INDEX UX_ProjectAssignment_Active ON sec.ProjectAssignment (UserId, ProjectId, RoleCode) WHERE ValidTo IS NULL;
GO

-- Bills. A saved version never changes.
CREATE TABLE bill.Bill (
  BillId int IDENTITY(1000,1) NOT NULL CONSTRAINT PK_Bill PRIMARY KEY,
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_Bill_Project REFERENCES sap.Project (ProjectId),
  Status nvarchar(20) NOT NULL CONSTRAINT CK_Bill_Status CHECK (Status IN (N'Draft', N'Submitted', N'Approved', N'Returned', N'Rejected', N'Posted', N'Refused')),
  CurrentVersion int NOT NULL CONSTRAINT DF_Bill_Version DEFAULT 0,
  CreatedBy int NOT NULL CONSTRAINT FK_Bill_User REFERENCES sec.AppUser (UserId),
  CreatedAt datetime2(3) NOT NULL CONSTRAINT DF_Bill_Created DEFAULT SYSUTCDATETIME(),
  SapDocument nvarchar(20) NULL
);

CREATE TABLE bill.BillVersion (
  BillId int NOT NULL CONSTRAINT FK_BillVersion_Bill REFERENCES bill.Bill (BillId),
  VersionNo int NOT NULL,
  ContentHash binary(32) NOT NULL,
  BillAmount decimal(19,2) NOT NULL,
  PostponeAmount decimal(19,2) NOT NULL,
  WriteOffAmount decimal(19,2) NOT NULL,
  SavedBy int NOT NULL CONSTRAINT FK_BillVersion_User REFERENCES sec.AppUser (UserId),
  SavedAt datetime2(3) NOT NULL CONSTRAINT DF_BillVersion_Saved DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_BillVersion PRIMARY KEY (BillId, VersionNo)
);

CREATE TABLE bill.BillLine (
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  EntryId nvarchar(50) NOT NULL CONSTRAINT FK_BillLine_Entry REFERENCES sap.OpenEntry (EntryId),
  OpenAmount decimal(19,2) NOT NULL,
  BillAmount decimal(19,2) NOT NULL,
  PostponeAmount decimal(19,2) NOT NULL,
  WriteOffAmount decimal(19,2) NOT NULL,
  WriteOffReason nvarchar(200) NULL,
  CONSTRAINT PK_BillLine PRIMARY KEY (BillId, VersionNo, EntryId),
  CONSTRAINT FK_BillLine_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo),
  CONSTRAINT CK_BillLine_Total CHECK (BillAmount + PostponeAmount + WriteOffAmount = OpenAmount),
  CONSTRAINT CK_BillLine_Reason CHECK (WriteOffAmount = 0 OR LEN(LTRIM(ISNULL(WriteOffReason, N''))) > 0)
);

CREATE TABLE bill.Decision (
  DecisionId int IDENTITY NOT NULL CONSTRAINT PK_Decision PRIMARY KEY,
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  Decision nvarchar(10) NOT NULL CONSTRAINT CK_Decision_Value CHECK (Decision IN (N'Approve', N'Return', N'Reject')),
  DecidedBy int NOT NULL CONSTRAINT FK_Decision_User REFERENCES sec.AppUser (UserId),
  DecidedAt datetime2(3) NOT NULL CONSTRAINT DF_Decision_At DEFAULT SYSUTCDATETIME(),
  Comment nvarchar(1000) NULL,
  CONSTRAINT UQ_Decision_Version UNIQUE (BillId, VersionNo),
  CONSTRAINT FK_Decision_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo),
  CONSTRAINT CK_Decision_Comment CHECK (Decision = N'Approve' OR LEN(LTRIM(ISNULL(Comment, N''))) > 0)
);
GO

-- Work to post to SAP. One row for each approved version.
CREATE TABLE ops.Posting (
  PostingId int IDENTITY NOT NULL CONSTRAINT PK_Posting PRIMARY KEY,
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  OurReference AS (CONCAT(N'QB-', BillId, N'-', VersionNo)) PERSISTED NOT NULL,
  Status nvarchar(10) NOT NULL CONSTRAINT DF_Posting_Status DEFAULT N'Waiting'
    CONSTRAINT CK_Posting_Status CHECK (Status IN (N'Waiting', N'Working', N'Posted', N'Refused', N'Person')),
  MustLookUp bit NOT NULL CONSTRAINT DF_Posting_LookUp DEFAULT 0,
  Attempts int NOT NULL CONSTRAINT DF_Posting_Attempts DEFAULT 0,
  NextTryAt datetime2(3) NOT NULL CONSTRAINT DF_Posting_Next DEFAULT SYSUTCDATETIME(),
  Worker nvarchar(60) NULL,
  LeaseUntil datetime2(3) NULL,
  SapDocument nvarchar(20) NULL,
  Message nvarchar(500) NULL,
  CONSTRAINT UQ_Posting_Version UNIQUE (BillId, VersionNo),
  CONSTRAINT FK_Posting_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo)
);
CREATE INDEX IX_Posting_Queue ON ops.Posting (Status, NextTryAt);

CREATE TABLE ops.SyncState (
  Source nvarchar(60) NOT NULL CONSTRAINT PK_SyncState PRIMARY KEY,
  ReadUpTo datetime2(3) NULL,
  LastGoodRunAt datetime2(3) NULL,
  LastFullCheckAt datetime2(3) NULL,
  LastError nvarchar(500) NULL
);

CREATE TABLE ops.ProjectLoad (
  LoadId int IDENTITY NOT NULL CONSTRAINT PK_ProjectLoad PRIMARY KEY,
  ProjectId nvarchar(40) NOT NULL,
  RequestedBy int NOT NULL CONSTRAINT FK_ProjectLoad_User REFERENCES sec.AppUser (UserId),
  RequestedAt datetime2(3) NOT NULL CONSTRAINT DF_ProjectLoad_At DEFAULT SYSUTCDATETIME(),
  FinishedAt datetime2(3) NULL,
  Error nvarchar(500) NULL
);
CREATE UNIQUE INDEX UX_ProjectLoad_Open ON ops.ProjectLoad (ProjectId) WHERE FinishedAt IS NULL;

CREATE TABLE ops.AuditLog (
  AuditId bigint IDENTITY NOT NULL CONSTRAINT PK_AuditLog PRIMARY KEY,
  At datetime2(3) NOT NULL CONSTRAINT DF_AuditLog_At DEFAULT SYSUTCDATETIME(),
  UserId int NULL,
  Action nvarchar(40) NOT NULL,
  ObjectType nvarchar(20) NOT NULL,
  ObjectId nvarchar(50) NOT NULL,
  Detail nvarchar(500) NULL
);
CREATE INDEX IX_AuditLog_Object ON ops.AuditLog (ObjectType, ObjectId, At);
GO

CREATE TRIGGER ops.AuditLog_NoChange ON ops.AuditLog INSTEAD OF UPDATE, DELETE AS
THROW 51000, 'The audit log cannot be changed.', 1;
GO
CREATE TRIGGER bill.BillVersion_NoChange ON bill.BillVersion INSTEAD OF UPDATE, DELETE AS
THROW 51000, 'A saved version cannot be changed.', 1;
GO
CREATE TRIGGER bill.BillLine_NoChange ON bill.BillLine INSTEAD OF UPDATE, DELETE AS
THROW 51000, 'A saved version cannot be changed.', 1;
GO
CREATE TRIGGER bill.Decision_NoChange ON bill.Decision INSTEAD OF UPDATE, DELETE AS
THROW 51000, 'A decision cannot be changed.', 1;
GO
