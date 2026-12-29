resource "azurerm_monitor_action_group" "on_call" {
  name                = "ag-${local.name}"
  resource_group_name = azurerm_resource_group.main.name
  short_name          = "billing"
  tags                = local.tags
  email_receiver {
    name                    = "on-call"
    email_address           = var.alert_email
    use_common_alert_schema = true
  }
}

locals {
  alerts = {
    stuck-work = {
      severity = 1
      text     = "Work is stuck. The support screen of the application shows what and what to do."
      query    = "AppMetrics | where Name == 'quillmere.alerts.open' and Max > 0"
      limit    = 0
    }
    monitor-is-silent = {
      severity = 1
      text     = "The job monitor sends nothing, so nobody would notice stuck work."
      query    = "AppMetrics | where Name == 'quillmere.alerts.open' | summarize Seen = count() | where Seen == 0"
      limit    = 0
    }
    errors = {
      severity = 2
      text     = "People see errors."
      query    = "AppRequests | where AppRoleName == 'billing-app' and toint(ResultCode) >= 500"
      limit    = 10
    }
  }
}

resource "azurerm_monitor_scheduled_query_rules_alert_v2" "main" {
  for_each                = local.alerts
  name                    = "alert-${local.name}-${each.key}"
  resource_group_name     = azurerm_resource_group.main.name
  location                = var.location
  description             = each.value.text
  severity                = each.value.severity
  scopes                  = [azurerm_log_analytics_workspace.main.id]
  evaluation_frequency    = "PT5M"
  window_duration         = "PT15M"
  auto_mitigation_enabled = true
  tags                    = local.tags
  criteria {
    query                   = each.value.query
    time_aggregation_method = "Count"
    operator                = "GreaterThan"
    threshold               = each.value.limit
  }
  action {
    action_groups = [azurerm_monitor_action_group.on_call.id]
  }
}

resource "azurerm_consumption_budget_resource_group" "main" {
  name              = "budget-${local.name}"
  resource_group_id = azurerm_resource_group.main.id
  amount            = var.monthly_budget.amount
  time_grain        = "Monthly"
  time_period {
    start_date = var.monthly_budget.start
  }
  dynamic "notification" {
    for_each = { half = { at = 50, type = "Actual" }, most = { at = 90, type = "Actual" }, forecast = { at = 100, type = "Forecasted" } }
    content {
      operator       = "GreaterThan"
      threshold      = notification.value.at
      threshold_type = notification.value.type
      contact_groups = [azurerm_monitor_action_group.on_call.id]
    }
  }
}
