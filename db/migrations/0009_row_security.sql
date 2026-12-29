-- A second check behind the one in the application. For billing-app the database shows only the projects of the person who asks.
-- The person comes from the session. Without one, billing-app sees no project at all. The other services work for all projects.
-- An approver may need any project. Whether a bill is ready for approval stays with sec.CheckBillAccess.
CREATE FUNCTION sec.VisibleProject (@ProjectId nvarchar(40)) RETURNS TABLE WITH SCHEMABINDING AS
RETURN SELECT 1 AS Visible
  WHERE IS_MEMBER(N'svc_billing_app') = 0
  OR EXISTS (SELECT 1 FROM sec.ProjectAssignment a WHERE a.UserId = CAST(SESSION_CONTEXT(N'UserId') AS int) AND a.ProjectId = @ProjectId AND a.ValidTo IS NULL)
  OR EXISTS (SELECT 1 FROM sec.AppUser u WHERE u.UserId = CAST(SESSION_CONTEXT(N'UserId') AS int) AND u.IsApprover = 1 AND u.IsActive = 1);
GO
CREATE SECURITY POLICY sec.ProjectFilter
  ADD FILTER PREDICATE sec.VisibleProject(ProjectId) ON sap.Project,
  ADD FILTER PREDICATE sec.VisibleProject(ProjectId) ON sap.BillingElement,
  ADD FILTER PREDICATE sec.VisibleProject(ProjectId) ON sap.BillingDetail,
  ADD FILTER PREDICATE sec.VisibleProject(ProjectId) ON sap.PendingItem,
  ADD FILTER PREDICATE sec.VisibleProject(ProjectId) ON bill.Bill,
  ADD BLOCK PREDICATE sec.VisibleProject(ProjectId) ON bill.Bill AFTER INSERT
  WITH (STATE = ON);
GO
