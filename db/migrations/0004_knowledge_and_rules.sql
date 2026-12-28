CREATE SCHEMA know;
GO

-- Policy documents the assistant may quote. A new text is a new version. Only the current version is searched.
CREATE TABLE know.Document (
  DocumentId int IDENTITY NOT NULL CONSTRAINT PK_Document PRIMARY KEY,
  Code nvarchar(60) NOT NULL,
  VersionNo int NOT NULL,
  Title nvarchar(120) NOT NULL,
  Owner nvarchar(60) NOT NULL,
  ContentHash char(64) NOT NULL,
  SavedAt datetime2(3) NOT NULL CONSTRAINT DF_Document_Saved DEFAULT SYSUTCDATETIME(),
  IsCurrent bit NOT NULL,
  CONSTRAINT UQ_Document_Version UNIQUE (Code, VersionNo)
);
CREATE UNIQUE INDEX UX_Document_Current ON know.Document (Code) WHERE IsCurrent = 1;

CREATE TABLE know.Section (
  SectionId int IDENTITY NOT NULL CONSTRAINT PK_Section PRIMARY KEY,
  DocumentId int NOT NULL CONSTRAINT FK_Section_Document REFERENCES know.Document (DocumentId),
  Position int NOT NULL,
  Heading nvarchar(200) NOT NULL,
  Body nvarchar(max) NOT NULL,
  WordCount int NOT NULL,
  CONSTRAINT UQ_Section_Position UNIQUE (DocumentId, Position)
);

-- For keyword search. Our own table, because full-text search does not exist in the ARM build of the local database.
CREATE TABLE know.Word (
  Word nvarchar(60) NOT NULL,
  SectionId int NOT NULL CONSTRAINT FK_Word_Section REFERENCES know.Section (SectionId),
  Times int NOT NULL,
  CONSTRAINT PK_Word PRIMARY KEY (Word, SectionId)
);

-- Vectors of different models cannot be compared, so the model is part of the key.
CREATE TABLE know.SectionVector (
  SectionId int NOT NULL CONSTRAINT FK_SectionVector_Section REFERENCES know.Section (SectionId),
  Model nvarchar(80) NOT NULL,
  Vector vector(1024) NOT NULL,
  CONSTRAINT PK_SectionVector PRIMARY KEY (SectionId, Model)
);
GO

-- @Sections: [{"heading":"","body":"","wordCount":10,"words":[{"word":"","times":1}]}]
CREATE PROCEDURE know.SaveDocument @Code nvarchar(60), @Title nvarchar(120), @Owner nvarchar(60), @ContentHash char(64), @Sections nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @Id int, @Version int;
  BEGIN TRANSACTION;
  IF EXISTS (SELECT 1 FROM know.Document WITH (UPDLOCK, HOLDLOCK) WHERE Code = @Code AND IsCurrent = 1 AND ContentHash = @ContentHash)
  BEGIN
    COMMIT;
    RETURN;
  END;
  SELECT @Version = ISNULL(MAX(VersionNo), 0) + 1 FROM know.Document WHERE Code = @Code;
  UPDATE know.Document SET IsCurrent = 0 WHERE Code = @Code AND IsCurrent = 1;
  INSERT know.Document (Code, VersionNo, Title, Owner, ContentHash, IsCurrent) VALUES (@Code, @Version, @Title, @Owner, @ContentHash, 1);
  SET @Id = SCOPE_IDENTITY();
  INSERT know.Section (DocumentId, Position, Heading, Body, WordCount)
  SELECT @Id, CAST(s.[key] AS int), JSON_VALUE(s.value, '$.heading'), b.body, JSON_VALUE(s.value, '$.wordCount')
  FROM OPENJSON(@Sections) s CROSS APPLY OPENJSON(s.value) WITH (body nvarchar(max)) b;
  INSERT know.Word (Word, SectionId, Times)
  SELECT w.word, t.SectionId, w.times
  FROM OPENJSON(@Sections) s JOIN know.Section t ON t.DocumentId = @Id AND t.Position = CAST(s.[key] AS int)
  CROSS APPLY OPENJSON(s.value, '$.words') WITH (word nvarchar(60), times int) w;
  COMMIT;
END;
GO

-- Documents that are no longer in the approved set are not searched any more. Their text stays for the record.
CREATE PROCEDURE know.RetireOthers @Codes nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM OPENJSON(@Codes)) THROW 51030, 'The list of documents is empty.', 1;
  UPDATE know.Document SET IsCurrent = 0 WHERE IsCurrent = 1 AND Code NOT IN (SELECT value COLLATE DATABASE_DEFAULT FROM OPENJSON(@Codes));
END;
GO

CREATE PROCEDURE know.WithoutVector @Model nvarchar(80) AS
BEGIN
  SET NOCOUNT ON;
  SELECT TOP (50) s.SectionId, d.Title, s.Heading, s.Body
  FROM know.Section s JOIN know.Document d ON d.DocumentId = s.DocumentId AND d.IsCurrent = 1
  WHERE NOT EXISTS (SELECT 1 FROM know.SectionVector v WHERE v.SectionId = s.SectionId AND v.Model = @Model)
  ORDER BY s.SectionId;
END;
GO

CREATE PROCEDURE know.SaveVector @SectionId int, @Model nvarchar(80), @Vector nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  INSERT know.SectionVector (SectionId, Model, Vector)
  SELECT @SectionId, @Model, CAST(@Vector AS vector(1024))
  WHERE NOT EXISTS (SELECT 1 FROM know.SectionVector WHERE SectionId = @SectionId AND Model = @Model);
END;
GO

-- Keyword search (BM25) and vector search, joined by rank (reciprocal rank fusion).
-- The set is small, so the vector distance is exact. Above some ten thousand sections, add a vector index.
CREATE PROCEDURE know.Search @Model nvarchar(80), @Vector nvarchar(max), @Words nvarchar(max), @Top int AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @Q vector(1024) = CASE WHEN @Vector IS NULL THEN NULL ELSE CAST(@Vector AS vector(1024)) END;
  DECLARE @S TABLE (SectionId int NOT NULL PRIMARY KEY, WordCount int NOT NULL);
  DECLARE @W TABLE (Word nvarchar(60) NOT NULL PRIMARY KEY, Weight float NOT NULL);
  DECLARE @N float, @Average float;
  INSERT @S SELECT s.SectionId, s.WordCount FROM know.Section s JOIN know.Document d ON d.DocumentId = s.DocumentId WHERE d.IsCurrent = 1;
  SELECT @N = COUNT(*), @Average = ISNULL(NULLIF(AVG(CAST(WordCount AS float)), 0), 1) FROM @S;
  INSERT @W
  SELECT w.Word, LOG(1 + (@N - COUNT(*) + 0.5) / (COUNT(*) + 0.5))
  FROM know.Word w JOIN @S s ON s.SectionId = w.SectionId
  WHERE w.Word IN (SELECT value COLLATE DATABASE_DEFAULT FROM OPENJSON(@Words)) GROUP BY w.Word;

  WITH K AS (
    SELECT TOP (20) w.SectionId, ROW_NUMBER() OVER (ORDER BY SUM(q.Weight * w.Times * 2.2 / (w.Times + 1.2 * (0.25 + 0.75 * s.WordCount / @Average))) DESC, w.SectionId) AS Place
    FROM know.Word w JOIN @W q ON q.Word = w.Word JOIN @S s ON s.SectionId = w.SectionId GROUP BY w.SectionId ORDER BY Place
  ), D AS (
    SELECT v.SectionId, VECTOR_DISTANCE('cosine', v.Vector, @Q) AS Distance
    FROM know.SectionVector v JOIN @S s ON s.SectionId = v.SectionId WHERE v.Model = @Model AND @Q IS NOT NULL
  ), V AS (
    SELECT TOP (20) SectionId, Distance, ROW_NUMBER() OVER (ORDER BY Distance, SectionId) AS Place FROM D ORDER BY Place
  )
  SELECT TOP (@Top) s.SectionId, d.Code, d.VersionNo, d.Title, s.Heading, s.Body, CAST(K.Place AS int) AS WordPlace, CAST(V.Place AS int) AS VectorPlace, V.Distance
  FROM K FULL OUTER JOIN V ON V.SectionId = K.SectionId
  JOIN know.Section s ON s.SectionId = ISNULL(K.SectionId, V.SectionId) JOIN know.Document d ON d.DocumentId = s.DocumentId
  ORDER BY ISNULL(1.0 / (60 + K.Place), 0) + ISNULL(1.0 / (60 + V.Place), 0) DESC, s.SectionId;
END;
GO

-- One row for each question. Without the text, which may hold client data.
CREATE TABLE ops.AssistantLog (
  LogId bigint IDENTITY NOT NULL CONSTRAINT PK_AssistantLog PRIMARY KEY,
  At datetime2(3) NOT NULL CONSTRAINT DF_AssistantLog_At DEFAULT SYSUTCDATETIME(),
  UserId int NULL,
  BillId int NULL,
  Outcome nvarchar(20) NOT NULL,
  Model nvarchar(80) NULL,
  PromptVersion nvarchar(20) NOT NULL,
  Sources nvarchar(400) NULL,
  InputTokens int NOT NULL,
  OutputTokens int NOT NULL,
  Milliseconds int NOT NULL
);
CREATE INDEX IX_AssistantLog_At ON ops.AssistantLog (At);
GO

CREATE PROCEDURE ops.LogAssistant @SignInName nvarchar(120), @BillId int, @Outcome nvarchar(20), @Model nvarchar(80), @PromptVersion nvarchar(20), @Sources nvarchar(400), @InputTokens int, @OutputTokens int, @Milliseconds int AS
BEGIN
  SET NOCOUNT ON;
  INSERT ops.AssistantLog (UserId, BillId, Outcome, Model, PromptVersion, Sources, InputTokens, OutputTokens, Milliseconds)
  SELECT (SELECT UserId FROM sec.AppUser WHERE SignInName = @SignInName), @BillId, @Outcome, @Model, @PromptVersion, @Sources, @InputTokens, @OutputTokens, @Milliseconds;
END;
GO

-- Limits that Finance owns. A new limit is a new row, never a code change.
CREATE TABLE ref.WriteOffLimit (
  BusinessUnit nvarchar(40) NOT NULL,
  ValidFrom date NOT NULL,
  Amount decimal(19,2) NOT NULL,
  CONSTRAINT PK_WriteOffLimit PRIMARY KEY (BusinessUnit, ValidFrom)
);
CREATE TABLE ref.RateCap (
  Grade nvarchar(30) NOT NULL,
  ValidFrom date NOT NULL,
  HourlyRate decimal(19,2) NOT NULL,
  CONSTRAINT PK_RateCap PRIMARY KEY (Grade, ValidFrom)
);

CREATE TABLE sap.BillingDetail (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT PK_BillingDetail PRIMARY KEY CONSTRAINT FK_BillingDetail_Project REFERENCES sap.Project (ProjectId),
  BusinessUnit nvarchar(40) NULL,
  BillingEmail nvarchar(200) NULL,
  BillingCurrency char(3) NULL,
  IsMemberFirm bit NOT NULL,
  EndClient nvarchar(120) NULL,
  ReceivingCode nvarchar(40) NULL
);
CREATE TABLE sap.PlannedPerson (
  ProjectId nvarchar(40) NOT NULL CONSTRAINT FK_PlannedPerson_Project REFERENCES sap.Project (ProjectId),
  SapPartnerId nvarchar(20) NOT NULL,
  IsChargeable bit NOT NULL,
  CONSTRAINT PK_PlannedPerson PRIMARY KEY (ProjectId, SapPartnerId)
);
ALTER TABLE sap.OpenEntry ADD TimesPostponed int NOT NULL CONSTRAINT DF_OpenEntry_Postponed DEFAULT 0;
GO

-- Saves the project and its billing details together, or not at all.
CREATE PROCEDURE sap.SaveProject @Project nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  BEGIN TRANSACTION;
  EXEC sap.ApplyProject @Project;
  DECLARE @Id nvarchar(40) = JSON_VALUE(@Project, '$.projectId');
  DELETE sap.BillingDetail WHERE ProjectId = @Id;
  INSERT sap.BillingDetail (ProjectId, BusinessUnit, BillingEmail, BillingCurrency, IsMemberFirm, EndClient, ReceivingCode)
  SELECT @Id, businessUnit, billingEmail, billingCurrency, ISNULL(memberFirm, 0), endClient, receivingCode FROM OPENJSON(@Project)
    WITH (businessUnit nvarchar(40), billingEmail nvarchar(200), billingCurrency char(3), memberFirm bit, endClient nvarchar(120), receivingCode nvarchar(40));
  DELETE sap.PlannedPerson WHERE ProjectId = @Id;
  INSERT sap.PlannedPerson (ProjectId, SapPartnerId, IsChargeable)
  SELECT @Id, partnerId, MIN(CAST(ISNULL(chargeable, 1) AS int)) FROM OPENJSON(@Project, '$.plannedHours') WITH (partnerId nvarchar(20), chargeable bit) WHERE partnerId IS NOT NULL GROUP BY partnerId;
  UPDATE t SET TimesPostponed = ISNULL(s.timesPostponed, 0) FROM sap.OpenEntry t JOIN OPENJSON(@Project, '$.openEntries') WITH (entryId nvarchar(50), timesPostponed int) s ON s.entryId = t.EntryId
  WHERE t.TimesPostponed <> ISNULL(s.timesPostponed, 0);
  COMMIT;
END;
GO

CREATE ROLE svc_agent_host;
GO
GRANT EXECUTE ON SCHEMA::know TO svc_agent_host;
GRANT EXECUTE ON ops.LogAssistant TO svc_agent_host;
GRANT EXECUTE ON ref.CurrentSetting TO svc_agent_host;
GRANT EXECUTE ON sap.SaveProject TO svc_sync_worker;
REVOKE EXECUTE ON sap.ApplyProject TO svc_sync_worker;
GO

-- The billing details above are new, so the next sync reads everything again.
DELETE ops.SyncState;
GO
