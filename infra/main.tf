data "azurerm_client_config" "current" {}

locals {
  name    = "quillmere-${var.environment}"
  short   = "quillmere${var.environment}"
  is_prod = var.environment == "prod"
  tags    = merge(var.tags, { application = "quillmere-billing", environment = var.environment })

  # One entry for each service: what it may reach decides its settings and rights.
  services = {
    web-bff            = { dll = "WebBff", database = false, public = true, min = 2, max = 6 }
    billing-api        = { dll = "BillingApi", database = true, public = false, min = 2, max = 10 }
    rules-service      = { dll = "RulesService", database = false, public = false, min = 2, max = 6 }
    agent-host         = { dll = "AgentHost", database = true, public = false, min = 1, max = 6 }
    sync-worker        = { dll = "SyncWorker", database = true, public = false, min = 1, max = 3 }
    workflow-worker    = { dll = "WorkflowWorker", database = true, public = false, min = 1, max = 2 }
    sap-gateway-worker = { dll = "SapGatewayWorker", database = true, public = false, min = 1, max = 2 } # few on purpose: SAP limits parallel calls
    monitor-scheduler  = { dll = "MonitorScheduler", database = true, public = false, min = 1, max = 1 }
  }
}

resource "azurerm_resource_group" "main" {
  name     = "rg-${local.name}"
  location = var.location
  tags     = local.tags
}

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-${local.name}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  sku                 = "PerGB2018"
  retention_in_days   = local.is_prod ? 90 : 30
  tags                = local.tags
}

resource "azurerm_application_insights" "main" {
  name                         = "appi-${local.name}"
  resource_group_name          = azurerm_resource_group.main.name
  location                     = var.location
  workspace_id                 = azurerm_log_analytics_workspace.main.id
  application_type             = "web"
  local_authentication_enabled = false
  tags                         = local.tags
}

# One identity for each service, so each gets only its own rights.
resource "azurerm_user_assigned_identity" "service" {
  for_each            = local.services
  name                = "id-${local.name}-${each.key}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  tags                = local.tags
}

resource "azurerm_role_assignment" "telemetry" {
  for_each             = local.services
  scope                = azurerm_application_insights.main.id
  role_definition_name = "Monitoring Metrics Publisher"
  principal_id         = azurerm_user_assigned_identity.service[each.key].principal_id
}

resource "azurerm_container_registry" "main" {
  name                          = "cr${local.short}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = var.location
  sku                           = "Premium"
  admin_enabled                 = false
  public_network_access_enabled = false
  zone_redundancy_enabled       = local.is_prod
  tags                          = local.tags
}

resource "azurerm_role_assignment" "pull" {
  for_each             = local.services
  scope                = azurerm_container_registry.main.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_user_assigned_identity.service[each.key].principal_id
}

resource "azurerm_key_vault" "main" {
  name                          = "kv-${local.name}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = var.location
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = "standard"
  rbac_authorization_enabled    = true
  purge_protection_enabled      = true
  soft_delete_retention_days    = 90
  public_network_access_enabled = false
  network_acls {
    bypass         = "AzureServices"
    default_action = "Deny"
  }
  tags = local.tags
}

# All copies of web-bff read each other's session cookies: one key ring in storage, protected by a key in the vault.
resource "azapi_resource" "cookie_key" {
  type      = "Microsoft.KeyVault/vaults/keys@2023-07-01"
  name      = "session-cookie"
  parent_id = azurerm_key_vault.main.id
  body      = { properties = { kty = "RSA", keySize = 3072, keyOps = ["wrapKey", "unwrapKey"] } }
}

resource "azurerm_storage_account" "keys" {
  name                            = "st${local.short}keys"
  resource_group_name             = azurerm_resource_group.main.name
  location                        = var.location
  account_tier                    = "Standard"
  account_replication_type        = "ZRS"
  min_tls_version                 = "TLS1_2"
  shared_access_key_enabled       = false
  allow_nested_items_to_be_public = false
  public_network_access           = "Disabled"
  network_rules {
    bypass         = ["AzureServices"]
    default_action = "Deny"
  }
  tags = local.tags
}

resource "azurerm_storage_container" "keys" {
  name               = "web-bff"
  storage_account_id = azurerm_storage_account.keys.id
}

resource "azurerm_role_assignment" "key_ring" {
  scope                = azurerm_storage_container.keys.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_user_assigned_identity.service["web-bff"].principal_id
}

resource "azurerm_role_assignment" "cookie_key" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Crypto User"
  principal_id         = azurerm_user_assigned_identity.service["web-bff"].principal_id
}
