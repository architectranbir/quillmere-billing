INSERT ref.TaxCode (Code, ValidFrom, Description, Percentage, NeedsConfirmation) VALUES
 (N'S20', '2026-01-01', N'Standard rate', 20, 0),
 (N'RC0', '2026-01-01', N'Reverse charge, the customer pays the tax', 0, 1),
 (N'EX0', '2026-01-01', N'Exempt', 0, 1);
INSERT ref.Setting (Code, ValidFrom, Value, Owner) VALUES (N'PendingItemLimit', '2026-01-01', 1000, N'Finance');
INSERT sec.AppUser (SignInName, DisplayName, SapPartnerId, IsSupport) VALUES (N'rohit@example.test', N'Rohit Sinha', N'9100000004', 1);
