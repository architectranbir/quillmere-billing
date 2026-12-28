variable "subscription_id" {
  type        = string
  description = "Subscription for this environment."
}

variable "environment" {
  type        = string
  description = "Short name of the environment."
  validation {
    condition     = contains(["dev", "test", "prod"], var.environment)
    error_message = "Use dev, test or prod."
  }
}

variable "location" {
  type        = string
  description = "Region for all resources and data."
  default     = "uksouth"
}

variable "address_space" {
  type        = string
  description = "Address range of the network, at least /22. The network team assigns it."
}

variable "sql_admin_group" {
  type        = object({ name = string, object_id = string })
  description = "Entra ID group that administers the database. There is no SQL password."
}

variable "image_tag" {
  type        = string
  description = "Version of the container images. The same tag moves from test to production."
}

variable "sap_base_url" {
  type        = string
  description = "Address of the SAP interfaces on the integration platform."
}

variable "ai_model" {
  type        = object({ name = string, version = string, capacity = number })
  description = "Chat model. Change it only after the evaluation has passed with it."
}

variable "tags" {
  type        = map(string)
  description = "Tags for cost and ownership."
  default     = {}
}
