-- Two more people for the demonstration. SAP decides which projects they see.
INSERT sec.AppUser (SignInName, DisplayName, SapPartnerId, IsApprover) VALUES
 (N'anita@example.test', N'Anita Thomas', N'9100000005', 1),
 (N'neha@example.test', N'Neha Kapoor', N'9100000006', 0);
