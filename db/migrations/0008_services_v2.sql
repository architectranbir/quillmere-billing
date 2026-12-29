-- Four services and two jobs. The screens, the API and the rules are one service now: billing-app.
-- Live reads moved to the SAP gateway. The scheduled job sap-sync does the rest.
ALTER ROLE svc_billing_api WITH NAME = svc_billing_app;
ALTER ROLE svc_sync_worker WITH NAME = svc_sap_sync;
GO
GRANT UPDATE ON sap.Project TO svc_sap_gateway;
GRANT EXECUTE ON sap.SaveProject TO svc_sap_gateway;
GRANT EXECUTE ON sec.ApplyAssignments TO svc_sap_gateway;
GRANT SELECT ON sec.AppUser TO svc_sap_gateway;
GRANT SELECT, UPDATE ON ops.ProjectLoad TO svc_sap_gateway;
REVOKE SELECT, UPDATE ON ops.ProjectLoad FROM svc_sap_sync;
REVOKE EXECUTE ON sec.ApplyAssignments FROM svc_sap_sync;
REVOKE SELECT ON sec.AppUser FROM svc_sap_sync;
GO
