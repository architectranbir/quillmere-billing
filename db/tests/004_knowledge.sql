SET NOCOUNT ON;
DECLARE @N int, @R nvarchar(60), @A nvarchar(max), @B nvarchar(max);
-- Two vectors that point in different directions.
SET @A = CONCAT(N'[1', REPLICATE(CAST(N',0' AS nvarchar(max)), 1023), N']');
SET @B = CONCAT(N'[0,1', REPLICATE(CAST(N',0' AS nvarchar(max)), 1022), N']');

EXEC know.SaveDocument N'write-offs', N'Write-offs', N'Finance', 'h1', N'[{"heading":"Reason","body":"A write-off needs a reason.","wordCount":5,"words":[{"word":"reason","times":1}]},{"heading":"Limit","body":"Above the limit Finance looks again.","wordCount":6,"words":[{"word":"limit","times":1},{"word":"finance","times":1}]}]';
EXEC know.SaveDocument N'write-offs', N'Write-offs', N'Finance', 'h1', N'[]';
SELECT @N = COUNT(*) FROM know.Document;
EXEC test.Same N'006 The same text is not saved again', N'1', @N;

DECLARE @Limit int = (SELECT SectionId FROM know.Section WHERE Heading = N'Limit'), @Reason int = (SELECT SectionId FROM know.Section WHERE Heading = N'Reason');
EXEC know.SaveVector @Reason, N'm1', @A;
EXEC know.SaveVector @Limit, N'm1', @B;

DECLARE @T TABLE (SectionId int, Code nvarchar(60), VersionNo int, Title nvarchar(120), Heading nvarchar(200), Body nvarchar(max), WordPlace int, VectorPlace int, Distance float);
INSERT @T EXEC know.Search N'm1', @B, N'["limit"]', 1;
SELECT @R = Heading FROM @T;
EXEC test.Same N'006 Keyword and vector search agree on the right section', N'Limit', @R;
DELETE @T;
INSERT @T EXEC know.Search N'm1', NULL, N'["reason"]', 5;
SELECT @R = Heading, @N = COUNT(*) OVER () FROM @T;
EXEC test.Same N'006 Keyword search works without vectors', N'Reason', @R;
DELETE @T;
INSERT @T EXEC know.Search N'other-model', @B, N'[]', 5;
SELECT @N = COUNT(*) FROM @T;
EXEC test.Same N'006 Vectors of another model are never used', N'0', @N;

EXEC know.SaveDocument N'write-offs', N'Write-offs', N'Finance', 'h2', N'[{"heading":"Reason, new","body":"New text.","wordCount":2,"words":[{"word":"reason","times":1}]}]';
DELETE @T;
INSERT @T EXEC know.Search N'm1', @B, N'["limit","reason"]', 5;
SELECT @R = MAX(Heading) FROM @T;
SELECT @N = COUNT(*) FROM @T;
EXEC test.Same N'006 Only the current version is found', N'Reason, new', @R;
EXEC test.Same N'006 Nothing of the old version is found', N'1', @N;

DECLARE @P nvarchar(max) = N'{"projectId":"CEDAR-01","projectName":"Cedar","currency":"GBP","usesProjectBilling":true,"businessUnit":"Advisory","billingEmail":"bills@example.test","billingCurrency":"EUR","memberFirm":true,
 "plannedHours":[{"workPackageId":"CEDAR-01.1","demandId":"1","planVersion":"1","year":2026,"month":12,"partnerId":"9","hours":5,"chargeable":false}],"workPackages":[{"workPackageId":"CEDAR-01.1","name":"Design"}],
 "billingElements":[{"billingElementId":"CEDAR-01.B1","description":"x"}],"rates":[],"openEntries":[{"entryId":"E-3002","billingElementId":"CEDAR-01.B1","type":"Time","postingDate":"2026-12-09","quantity":1,"appliedRate":230,"openAmount":230,"timesPostponed":3}]}';
EXEC sap.SaveProject @P;
SELECT @N = COUNT(*) FROM sap.BillingDetail WHERE ProjectId = N'CEDAR-01' AND BillingCurrency = 'EUR' AND IsMemberFirm = 1 AND EndClient IS NULL;
EXEC test.Same N'002 Billing details are saved with the project', N'1', @N;
SELECT @N = TimesPostponed FROM sap.OpenEntry WHERE EntryId = N'E-3002';
EXEC test.Same N'002 How often an entry was postponed is saved', N'3', @N;
GO
CREATE USER t_agent WITHOUT LOGIN;
ALTER ROLE svc_agent_host ADD MEMBER t_agent;
GO
EXEC test.Fails N'Security: the assistant cannot read bills from the database', 229, N'EXECUTE AS USER = ''t_agent''; SELECT TOP (1) BillId FROM bill.Bill;';
GO
EXEC test.Fails N'Security: the assistant cannot submit', 229, N'EXECUTE AS USER = ''t_agent''; EXEC bill.Submit 1, 1, 1, NULL;';
GO
