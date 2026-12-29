-- The audit log and the decisions become append-only ledger tables. Nobody can change or delete a row, not even an administrator,
-- and SQL can prove that nothing was changed behind its back. An existing table cannot become one, so both are made again with their rows.
CREATE TABLE ops.AuditLogNew (
  AuditId bigint IDENTITY NOT NULL CONSTRAINT PK_AuditLedger PRIMARY KEY,
  At datetime2(3) NOT NULL CONSTRAINT DF_AuditLedger_At DEFAULT SYSUTCDATETIME(),
  UserId int NULL,
  Action nvarchar(40) NOT NULL,
  ObjectType nvarchar(20) NOT NULL,
  ObjectId nvarchar(50) NOT NULL,
  Detail nvarchar(500) NULL
) WITH (LEDGER = ON (APPEND_ONLY = ON));
SET IDENTITY_INSERT ops.AuditLogNew ON;
INSERT ops.AuditLogNew (AuditId, At, UserId, Action, ObjectType, ObjectId, Detail) SELECT AuditId, At, UserId, Action, ObjectType, ObjectId, Detail FROM ops.AuditLog;
SET IDENTITY_INSERT ops.AuditLogNew OFF;
DROP TABLE ops.AuditLog;
EXEC sp_rename N'ops.AuditLogNew', N'AuditLog';
GO
CREATE INDEX IX_AuditLog_Object ON ops.AuditLog (ObjectType, ObjectId, At);
GRANT SELECT ON ops.AuditLog TO svc_billing_app;
GO

CREATE TABLE bill.DecisionNew (
  DecisionId int IDENTITY NOT NULL CONSTRAINT PK_DecisionLedger PRIMARY KEY,
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  Decision nvarchar(10) NOT NULL CONSTRAINT CK_DecisionLedger_Value CHECK (Decision IN (N'Approve', N'Return', N'Reject')),
  DecidedBy int NOT NULL CONSTRAINT FK_DecisionLedger_User REFERENCES sec.AppUser (UserId),
  DecidedAt datetime2(3) NOT NULL CONSTRAINT DF_DecisionLedger_At DEFAULT SYSUTCDATETIME(),
  Comment nvarchar(1000) NULL,
  CONSTRAINT UQ_DecisionLedger_Version UNIQUE (BillId, VersionNo),
  CONSTRAINT FK_DecisionLedger_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo),
  CONSTRAINT CK_DecisionLedger_Comment CHECK (Decision = N'Approve' OR LEN(LTRIM(ISNULL(Comment, N''))) > 0)
) WITH (LEDGER = ON (APPEND_ONLY = ON));
SET IDENTITY_INSERT bill.DecisionNew ON;
INSERT bill.DecisionNew (DecisionId, BillId, VersionNo, Decision, DecidedBy, DecidedAt, Comment) SELECT DecisionId, BillId, VersionNo, Decision, DecidedBy, DecidedAt, Comment FROM bill.Decision;
SET IDENTITY_INSERT bill.DecisionNew OFF;
DROP TABLE bill.Decision;
EXEC sp_rename N'bill.DecisionNew', N'Decision';
GO
