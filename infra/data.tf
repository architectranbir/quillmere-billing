resource "azurerm_mssql_server" "main" {
  name                          = "sql-${local.name}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = var.location
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = false
  azuread_administrator {
    login_username              = var.sql_admin_group.name
    object_id                   = var.sql_admin_group.object_id
    azuread_authentication_only = true
  }
  tags = local.tags
}

resource "azurerm_mssql_database" "billing" {
  name                        = "billing"
  server_id                   = azurerm_mssql_server.main.id
  sku_name                    = local.is_prod ? "GP_Gen5_2" : "GP_S_Gen5_2"
  min_capacity                = local.is_prod ? null : 0.5
  auto_pause_delay_in_minutes = local.is_prod ? null : 60
  zone_redundant              = local.is_prod
  storage_account_type        = "Zone"
  short_term_retention_policy {
    retention_days = local.is_prod ? 35 : 7
  }
  tags = local.tags
  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_mssql_server_extended_auditing_policy" "main" {
  server_id              = azurerm_mssql_server.main.id
  log_monitoring_enabled = true
}

resource "azurerm_cognitive_account" "ai" {
  name                          = "ai-${local.name}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = var.location
  kind                          = "OpenAI"
  sku_name                      = "S0"
  custom_subdomain_name         = "ai-${local.name}"
  local_auth_enabled            = false
  public_network_access_enabled = false
  network_acls {
    default_action = "Deny"
  }
  tags = local.tags
}

# Regional SKUs keep the processing in the region.
resource "azurerm_cognitive_deployment" "chat" {
  name                 = "chat"
  cognitive_account_id = azurerm_cognitive_account.ai.id
  model {
    format  = "OpenAI"
    name    = var.ai_model.name
    version = var.ai_model.version
  }
  sku {
    name     = "ProvisionedManaged"
    capacity = var.ai_model.capacity
  }
  version_upgrade_option = "NoAutoUpgrade"
}

resource "azurerm_cognitive_deployment" "embedding" {
  name                 = "embedding"
  cognitive_account_id = azurerm_cognitive_account.ai.id
  model {
    format  = "OpenAI"
    name    = "text-embedding-3-large"
    version = "1"
  }
  sku {
    name     = "Standard"
    capacity = 50
  }
  version_upgrade_option = "NoAutoUpgrade"
}

resource "azurerm_role_assignment" "ai" {
  scope                = azurerm_cognitive_account.ai.id
  role_definition_name = "Cognitive Services OpenAI User"
  principal_id         = azurerm_user_assigned_identity.service["agent-host"].principal_id
}
