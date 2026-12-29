-- What the manager wants Finance to know about a write-off. One note for one version, written with the request. It never goes to SAP.
CREATE TABLE bill.RequestNote (
  BillId int NOT NULL,
  VersionNo int NOT NULL,
  Note nvarchar(500) NOT NULL CONSTRAINT CK_RequestNote_Text CHECK (LEN(LTRIM(Note)) > 0),
  WrittenBy int NOT NULL CONSTRAINT FK_RequestNote_User REFERENCES sec.AppUser (UserId),
  WrittenAt datetime2(3) NOT NULL CONSTRAINT DF_RequestNote_At DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_RequestNote PRIMARY KEY (BillId, VersionNo),
  CONSTRAINT FK_RequestNote_Version FOREIGN KEY (BillId, VersionNo) REFERENCES bill.BillVersion (BillId, VersionNo)
);
GO
CREATE TRIGGER bill.RequestNote_NoChange ON bill.RequestNote INSTEAD OF UPDATE, DELETE AS
THROW 51000, 'A saved version cannot be changed.', 1;
GO
GRANT INSERT ON bill.RequestNote TO svc_billing_api;
GO
