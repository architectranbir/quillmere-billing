output "web_address" {
  description = "Internal address of the application. The web application firewall points to it."
  value       = azurerm_container_app.service["web-bff"].ingress[0].fqdn
}

output "database_users" {
  description = "Create one database user for each identity and add it to the role from the migrations."
  value       = { for k, s in local.services : azurerm_user_assigned_identity.service[k].name => "svc_${replace(k, "-", "_")}" if s.database }
}
