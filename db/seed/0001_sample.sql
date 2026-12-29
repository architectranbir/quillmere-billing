-- Made-up data for development.
INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES
 (N'AccessCheckMinutes', '2026-01-01', 5, N'Security'),
 (N'SyncMinutes', '2026-01-01', 15, N'Architecture'),
 (N'WriteOffApprovalLimit', '2026-01-01', 10000, N'Finance');

INSERT sec.AppUser (SignInName, DisplayName, SapPartnerId, IsApprover) VALUES
 (N'vikram@example.test', N'Vikram Malhotra', N'9100000001', 0),
 (N'arjun@example.test', N'Arjun Mehta', N'9100000002', 0),
 (N'kavita@example.test', N'Kavita Rao', N'9100000003', 1);

DECLARE @Now datetime2(3) = SYSUTCDATETIME();
INSERT sap.Project (ProjectId, ProjectName, Stage, Category, Currency, StartDate, EndDate, CustomerId, CustomerName, ProfitCentre, UsesProjectBilling, PurchaseOrder, SapChangedOn, SyncedAt) VALUES
 (N'ALDER-01', N'Alder annual review', N'P003', N'C', 'GBP', '2026-07-01', '2027-06-30', N'71000001', N'Alder Foods Ltd', N'PC-10', 1, N'PO-5501', '2026-12-20', @Now),
 (N'BIRCH-01', N'Birch controls advice', N'P003', N'C', 'GBP', '2026-09-01', '2027-03-31', N'71000002', N'Birch Transport Ltd', N'PC-10', 1, NULL, '2026-12-21', @Now),
 (N'CEDAR-01', N'Cedar system change', N'P003', N'C', 'GBP', '2026-08-01', '2027-08-31', N'71000003', N'Cedar Energy Ltd', N'PC-20', 1, N'PO-7710', '2026-12-22', @Now);

INSERT sap.WorkPackage (ProjectId, WorkPackageId, WorkPackageName, StartDate, EndDate, SyncedAt) VALUES
 (N'ALDER-01', N'ALDER-01.1', N'Planning', '2026-07-01', '2026-09-30', @Now),
 (N'BIRCH-01', N'BIRCH-01.1', N'Fieldwork', '2026-09-01', '2027-01-31', @Now),
 (N'CEDAR-01', N'CEDAR-01.1', N'Design', '2026-08-01', '2026-12-31', @Now);

INSERT sap.PlannedHours (ProjectId, WorkPackageId, DemandId, PlanVersion, SupplyId, CalendarYear, CalendarMonth, SapPartnerId, Hours, SyncedAt) VALUES
 (N'ALDER-01', N'ALDER-01.1', N'0010', N'1', N'0010', 2026, 12, N'9200000001', 40, @Now),
 (N'BIRCH-01', N'BIRCH-01.1', N'0010', N'1', N'', 2026, 12, NULL, 60, @Now);

INSERT sap.BillingElement (BillingElementId, ProjectId, Description, NextBillingDate, BlockReason, SyncedAt) VALUES
 (N'ALDER-01.B1', N'ALDER-01', N'Annual review fee', '2026-12-31', NULL, @Now),
 (N'BIRCH-01.B1', N'BIRCH-01', N'Controls advice', '2026-12-31', NULL, @Now),
 (N'CEDAR-01.B1', N'CEDAR-01', N'System change', '2026-12-31', N'Risk review is open', @Now);

INSERT sap.AgreedRate (ProjectId, Grade, HourlyRate, SyncedAt) VALUES
 (N'ALDER-01', N'Manager', 230, @Now), (N'ALDER-01', N'Associate', 120, @Now), (N'BIRCH-01', N'Manager', 230, @Now);

INSERT sap.OpenEntry (EntryId, BillingElementId, EntryType, PostingDate, SapPartnerId, Grade, EntryText, Quantity, AppliedRate, OpenAmount, SyncedAt) VALUES
 (N'E-1001', N'ALDER-01.B1', N'Time', '2026-12-02', N'9200000001', N'Manager', N'Planning meeting', 8, 230, 1840, @Now),
 (N'E-1002', N'ALDER-01.B1', N'Time', '2026-12-03', N'9200000002', N'Associate', N'Document review', 55, 120, 6600, @Now),
 (N'E-1003', N'ALDER-01.B1', N'Expense', '2026-12-04', N'9200000001', NULL, N'Train to site', 1, NULL, 146.50, @Now),
 (N'E-2001', N'BIRCH-01.B1', N'Time', '2026-12-05', N'9200000003', N'Manager', N'Walkthrough', 200, 230, 46000, @Now),
 (N'E-3001', N'CEDAR-01.B1', N'Time', '2026-12-08', N'9200000004', N'Manager', N'Design work', 10, 240, 2400, @Now);

EXEC sec.ApplyAssignments 1, N'[{"projectId":"ALDER-01","role":"Manager"},{"projectId":"BIRCH-01","role":"Manager"}]';
EXEC sec.ApplyAssignments 2, N'[{"projectId":"CEDAR-01","role":"Manager"}]';
