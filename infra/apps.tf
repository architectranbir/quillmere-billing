resource "azurerm_container_app_environment" "main" {
  name                           = "cae-${local.name}"
  resource_group_name            = azurerm_resource_group.main.name
  location                       = var.location
  logs_destination               = "log-analytics"
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.main.id
  infrastructure_subnet_id       = azurerm_subnet.apps.id
  internal_load_balancer_enabled = true
  zone_redundancy_enabled        = local.is_prod
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
  tags = local.tags
}

resource "azurerm_container_app" "service" {
  for_each                     = local.services
  name                         = each.key
  resource_group_name          = azurerm_resource_group.main.name
  container_app_environment_id = azurerm_container_app_environment.main.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  tags                         = local.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.service[each.key].id]
  }
  registry {
    server   = azurerm_container_registry.main.login_server
    identity = azurerm_user_assigned_identity.service[each.key].id
  }

  # Only web-bff can be reached from the company network. The others are reachable for each other.
  ingress {
    external_enabled = each.value.public
    target_port      = 8080
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = local.is_prod ? each.value.min : min(each.value.min, 1)
    max_replicas = each.value.max
    container {
      name   = each.key
      image  = "${azurerm_container_registry.main.login_server}/${each.key}:${var.image_tag}"
      args   = ["${each.value.dll}.dll"]
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "ASPNETCORE_ENVIRONMENT"
        value = "Production"
      }
      env {
        name  = "Auth__Mode"
        value = "EntraId"
      }
      env {
        name  = "Auth__Authority"
        value = "https://login.microsoftonline.com/${data.azurerm_client_config.current.tenant_id}/v2.0"
      }
      env {
        name  = "Auth__Audience"
        value = var.sign_in.api_client_id
      }
      env {
        name  = "Auth__Api"
        value = var.sign_in.api_address
      }
      dynamic "env" {
        for_each = each.key == "web-bff" ? {
          Auth__ClientId       = var.sign_in.web_client_id
          Auth__PublicAddress  = "https://${var.web.host_name}"
          CookieKeys__Blob     = "${azurerm_storage_account.keys.primary_blob_endpoint}${azurerm_storage_container.keys.name}/keys.xml"
          CookieKeys__VaultKey = "${azurerm_key_vault.main.vault_uri}keys/${azapi_resource.cookie_key.name}"
        } : {}
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = each.key == "workflow-worker" ? ["on"] : []
        content {
          name  = "Workflow__ConnectionString"
          value = "Endpoint=${azapi_resource.scheduler.output.properties.endpoint};TaskHub=${azapi_resource.task_hub.name};Authentication=ManagedIdentity;ClientID=${azurerm_user_assigned_identity.service[each.key].client_id}"
        }
      }
      env {
        name  = "AZURE_CLIENT_ID"
        value = azurerm_user_assigned_identity.service[each.key].client_id
      }
      env {
        name  = "APPLICATIONINSIGHTS_CONNECTION_STRING"
        value = azurerm_application_insights.main.connection_string
      }
      dynamic "env" {
        for_each = each.value.database ? ["on"] : []
        content {
          name  = "ConnectionStrings__Billing"
          value = "Server=${azurerm_mssql_server.main.fully_qualified_domain_name};Database=billing;Authentication=Active Directory Managed Identity;User Id=${azurerm_user_assigned_identity.service[each.key].client_id};Encrypt=Strict"
        }
      }
      dynamic "env" {
        for_each = contains(["sync-worker", "sap-gateway-worker"], each.key) ? ["on"] : []
        content {
          name  = "Sap__BaseUrl"
          value = var.sap_base_url
        }
      }
      dynamic "env" {
        for_each = each.key == "agent-host" ? { BaseUrl = "${azurerm_cognitive_account.ai.endpoint}openai/v1/", Model = "chat", EmbeddingModel = "embedding", UseManagedIdentity = "true" } : {}
        content {
          name  = "Ai__${env.key}"
          value = env.value
        }
      }
      dynamic "env" {
        for_each = lookup({
          web-bff     = ["billing-api", "agent-host"]
          billing-api = ["sync-worker", "rules-service"]
          agent-host  = ["billing-api"]
        }, each.key, [])
        content {
          name  = "Services__${env.value}"
          value = "http://${env.value}/"
        }
      }

      liveness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/health/live"
      }
      readiness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/health/ready"
      }
    }
  }
  depends_on = [azurerm_role_assignment.pull, azurerm_private_endpoint.main]
}
