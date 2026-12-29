# The only way in. It has no public address. A subscription needs the feature EnableApplicationGatewayNetworkIsolation for this.
locals {
  gateway_ip = cidrhost(azurerm_subnet.gateway.address_prefixes[0], 10)
}

resource "azurerm_user_assigned_identity" "gateway" {
  name                = "id-${local.name}-gateway"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  tags                = local.tags
}

resource "azurerm_role_assignment" "certificate" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.gateway.principal_id
}

resource "azurerm_web_application_firewall_policy" "main" {
  name                = "waf-${local.name}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  tags                = local.tags
  policy_settings {
    mode = "Prevention"
  }
  managed_rules {
    managed_rule_set {
      type    = "Microsoft_DefaultRuleSet"
      version = "2.1"
    }
  }
}

# The apps are found under the default domain of their environment, inside this network only.
resource "azurerm_private_dns_zone" "apps" {
  name                = azurerm_container_app_environment.main.default_domain
  resource_group_name = azurerm_resource_group.main.name
  tags                = local.tags
}

resource "azurerm_private_dns_zone_virtual_network_link" "apps" {
  name                = "link-apps"
  private_dns_zone_id = azurerm_private_dns_zone.apps.id
  virtual_network_id  = azurerm_virtual_network.main.id
}

resource "azurerm_private_dns_a_record" "apps" {
  name                = "*"
  private_dns_zone_id = azurerm_private_dns_zone.apps.id
  ttl                 = 300
  records             = [azurerm_container_app_environment.main.static_ip_address]
}

resource "azurerm_application_gateway" "main" {
  name                = "agw-${local.name}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  zones               = local.is_prod ? ["1", "2", "3"] : null
  firewall_policy_id  = azurerm_web_application_firewall_policy.main.id
  tags                = local.tags

  sku {
    name = "WAF_v2"
    tier = "WAF_v2"
  }
  autoscale_configuration {
    min_capacity = local.is_prod ? 2 : 0
    max_capacity = local.is_prod ? 10 : 2
  }
  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.gateway.id]
  }
  ssl_policy {
    policy_type = "Predefined"
    policy_name = "AppGwSslPolicy20220101S"
  }
  gateway_ip_configuration {
    name      = "gateway"
    subnet_id = azurerm_subnet.gateway.id
  }
  frontend_ip_configuration {
    name                          = "private"
    subnet_id                     = azurerm_subnet.gateway.id
    private_ip_address            = local.gateway_ip
    private_ip_address_allocation = "Static"
  }
  frontend_port {
    name = "https"
    port = 443
  }
  ssl_certificate {
    name                = "web"
    key_vault_secret_id = var.web.certificate_secret_id
  }
  http_listener {
    name                           = "web"
    frontend_ip_configuration_name = "private"
    frontend_port_name             = "https"
    protocol                       = "Https"
    host_name                      = var.web.host_name
    ssl_certificate_name           = "web"
  }
  backend_address_pool {
    name  = "billing-app"
    fqdns = [azurerm_container_app.service["billing-app"].ingress[0].fqdn]
  }
  probe {
    name                                      = "ready"
    protocol                                  = "Https"
    path                                      = "/health/ready"
    interval                                  = 30
    timeout                                   = 10
    unhealthy_threshold                       = 3
    pick_host_name_from_backend_http_settings = true
  }
  backend_http_settings {
    name                                = "billing-app"
    protocol                            = "Https"
    port                                = 443
    cookie_based_affinity               = "Disabled"
    pick_host_name_from_backend_address = true
    probe_name                          = "ready"
    request_timeout                     = 160 # an answer of the assistant can take its time
  }
  request_routing_rule {
    name                       = "web"
    priority                   = 100
    rule_type                  = "Basic"
    http_listener_name         = "web"
    backend_address_pool_name  = "billing-app"
    backend_http_settings_name = "billing-app"
  }
  depends_on = [azurerm_role_assignment.certificate, azurerm_private_endpoint.main, azurerm_subnet_network_security_group_association.gateway]
}

resource "azurerm_monitor_diagnostic_setting" "firewall" {
  name                       = "logs"
  target_resource_id         = azurerm_application_gateway.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
  enabled_log {
    category_group = "allLogs"
  }
}
