output "firewall_address" {
  description = "Private address of the firewall. The company DNS points the host name to it."
  value       = local.gateway_ip
}

output "service_identities" {
  description = "Object IDs for the identity team. Only billing-api needs the role Service of the API."
  value       = { for k, v in azurerm_user_assigned_identity.service : k => v.principal_id }
}

output "database_users" {
  description = "Create one database user for each identity and add it to the role from the migrations."
  value       = { for k, s in local.services : azurerm_user_assigned_identity.service[k].name => "svc_${replace(k, "-", "_")}" if s.database }
}
