# Keeps the state of the approval workflow.
resource "azapi_resource" "scheduler" {
  type      = "Microsoft.DurableTask/schedulers@2026-02-01"
  name      = "dts-${local.name}"
  parent_id = azurerm_resource_group.main.id
  location  = var.location
  tags      = local.tags
  body = {
    properties = {
      publicNetworkAccess = "Disabled"
      ipAllowlist         = []
      sku                 = local.is_prod ? { name = "Dedicated", capacity = 3 } : { name = "Consumption", capacity = null }
    }
  }
  response_export_values = ["properties.endpoint"]
}

resource "azapi_resource" "task_hub" {
  type      = "Microsoft.DurableTask/schedulers/taskHubs@2026-02-01"
  name      = "billing"
  parent_id = azapi_resource.scheduler.id
  body      = { properties = {} }
}

resource "azurerm_role_assignment" "workflow" {
  scope                = azapi_resource.task_hub.id
  role_definition_name = "Durable Task Data Contributor"
  principal_id         = azurerm_user_assigned_identity.service["workflow-worker"].principal_id
}
