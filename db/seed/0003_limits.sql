INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES
 (N'AssistantEnabled', '2026-01-01', 1, N'Product'),
 (N'AssistantRerank', '2026-01-01', 0, N'Product'),
 (N'OldEntryDays', '2026-01-01', 180, N'Finance'),
 (N'OftenPostponed', '2026-01-01', 2, N'Finance');
INSERT ref.WriteOffLimit (BusinessUnit, ValidFrom, Amount) VALUES
 (N'Assurance', '2026-01-01', 10000), (N'Tax', '2026-01-01', 10000), (N'Advisory', '2026-01-01', 20000);
INSERT ref.RateCap (Grade, ValidFrom, HourlyRate) VALUES
 (N'Partner', '2026-01-01', 600), (N'Manager', '2026-01-01', 350), (N'Associate', '2026-01-01', 180);
