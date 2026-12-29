-- Our copy of SAP keeps no more than billing needs. Some time after an entry is gone in SAP, the person, the grade and the text are removed here.
-- The amounts, the hours and the totals of the bill stay, so every bill can still be explained. SAP keeps the full record.
CREATE PROCEDURE sap.RemoveOldDetail AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @Days int = ISNULL(ref.CurrentSetting(N'KeepEntryDetailDays'), 90);
  UPDATE e SET SapPartnerId = NULL, Grade = NULL, EntryText = NULL
  FROM sap.OpenEntry e
  WHERE e.IsDeleted = 1 AND e.SyncedAt < DATEADD(DAY, -@Days, SYSUTCDATETIME()) AND (e.SapPartnerId IS NOT NULL OR e.Grade IS NOT NULL OR e.EntryText IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM bill.BillLine l JOIN bill.Bill b ON b.BillId = l.BillId AND b.CurrentVersion = l.VersionNo WHERE l.EntryId = e.EntryId AND b.Status NOT IN (N'Posted', N'Rejected'));
END;
GO
GRANT EXECUTE ON sap.RemoveOldDetail TO svc_sap_sync;
GO
