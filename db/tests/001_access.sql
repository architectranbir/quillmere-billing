SET NOCOUNT ON;
DECLARE @R nvarchar(12), @N int, @V int, @V2 int;

EXEC sec.CheckProjectAccess 1, N'ALDER-01', @R OUTPUT;
EXEC test.Same N'001.1 Vikram may open Alder', N'Allowed', @R;

EXEC sec.CheckProjectAccess 1, N'CEDAR-01', @R OUTPUT;
EXEC test.Same N'001.2 Vikram may not open Cedar', N'Denied', @R;
SELECT @N = COUNT(*) FROM ops.AuditLog WHERE UserId = 1 AND Action = N'AccessDenied' AND ObjectId = N'CEDAR-01';
EXEC test.Same N'001.2 The refusal is in the audit log', N'1', @N;

EXEC sec.CheckProjectAccess 1, N'NOT-THERE', @R OUTPUT;
EXEC test.Same N'001 An unknown project gets the same answer', N'Denied', @R;

SELECT @V = AccessVersion FROM sec.AppUser WHERE UserId = 1;
EXEC sec.ApplyAssignments 1, N'[{"projectId":"ALDER-01","role":"Manager"}]';
SELECT @V2 = AccessVersion - @V FROM sec.AppUser WHERE UserId = 1;
EXEC test.Same N'002.5 Removing a project raises the access version', N'1', @V2;
EXEC sec.CheckProjectAccess 1, N'BIRCH-01', @R OUTPUT;
EXEC test.Same N'002.5 Birch is refused after removal', N'Denied', @R;
SELECT @N = COUNT(*) FROM sec.ProjectAssignment WHERE UserId = 1 AND ProjectId = N'BIRCH-01' AND ValidTo IS NOT NULL;
EXEC test.Same N'002.5 The old assignment is kept with an end time', N'1', @N;

SELECT @V = AccessVersion FROM sec.AppUser WHERE UserId = 1;
EXEC sec.ApplyAssignments 1, N'[{"projectId":"ALDER-01","role":"Manager"}]';
SELECT @V2 = AccessVersion - @V FROM sec.AppUser WHERE UserId = 1;
EXEC test.Same N'002 The same list changes nothing', N'0', @V2;

UPDATE sec.AppUser SET AssignmentsCheckedAt = DATEADD(MINUTE, -6, SYSUTCDATETIME()) WHERE UserId = 1;
EXEC sec.CheckProjectAccess 1, N'ALDER-01', @R OUTPUT;
EXEC test.Same N'001.4 A check older than 5 minutes must be refreshed', N'CheckNeeded', @R;

EXEC sec.ApplyAssignments 1, N'[{"projectId":"ALDER-01","role":"Manager"},{"projectId":"BIRCH-01","role":"Manager"},{"projectId":"DOGWOOD-01","role":"Manager"}]';
EXEC ops.OpenProject 1, N'BIRCH-01', @R OUTPUT;
EXEC test.Same N'002.2 A new assignment with data opens at once', N'Ready', @R;
EXEC ops.OpenProject 1, N'DOGWOOD-01', @R OUTPUT;
EXEC test.Same N'002.3 A new project without data starts to sync', N'Syncing', @R;
EXEC ops.OpenProject 1, N'DOGWOOD-01', @R OUTPUT;
SELECT @N = COUNT(*) FROM ops.ProjectLoad WHERE ProjectId = N'DOGWOOD-01';
EXEC test.Same N'002.3 A second click starts no second load', N'1', @N;
EXEC ops.OpenProject 2, N'DOGWOOD-01', @R OUTPUT;
EXEC test.Same N'002.4 Arjun may not load a project that is not his', N'Denied', @R;

EXEC test.Fails N'Security: the audit log cannot be changed', 37359, N'DELETE ops.AuditLog;';
EXEC test.Fails N'Security: a broken assignment list is refused', 51001, N'EXEC sec.ApplyAssignments 1, N''oops'';';
SELECT @N = COUNT(*) FROM sec.ProjectAssignment WHERE UserId = 1 AND ValidTo IS NULL;
EXEC test.Same N'Security: a broken list removes nothing', N'3', @N;
GO
