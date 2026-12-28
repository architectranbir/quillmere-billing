terraform {
  required_version = "~> 1.17"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.16"
    }
    # Only for what azurerm does not have yet: the Durable Task Scheduler, and a key that is made without access to the vault itself.
    azapi = {
      source  = "Azure/azapi"
      version = "~> 2.0"
    }
  }
  # The state holds names and IDs, so it lives in a storage account of the platform team. Set it with: terraform init -backend-config=<environment>.backend
  backend "azurerm" {
    use_azuread_auth = true
  }
}

provider "azapi" {
  subscription_id = var.subscription_id
}

provider "azurerm" {
  features {}
  subscription_id     = var.subscription_id
  storage_use_azuread = true
}
