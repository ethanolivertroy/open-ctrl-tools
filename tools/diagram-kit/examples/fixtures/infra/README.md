# Fictional infrastructure fixtures

These files describe a made-up system, Northwind Payments, in account `123456789012`. Nothing here is a real account, VPC, or hostname. Addresses `10.42.0.0/16` and `203.0.113.10/32` are documentation ranges.

| File | Shape |
| --- | --- |
| `payments.terraform.json` | `terraform show -json`, including one child module |
| `payments.aws-config.json` | `aws configservice select-resource-config` (`Results` is a list of JSON strings) |
| `payments.cartography.json` | Cartography-style `{ nodes, relationships }` |

How to fetch a real file, and how to turn it into a diagram, is in the diagram-kit README under **Infrastructure inventory**. diagram-kit reads the file you already saved. It does not take credentials and it does not call AWS, Terraform, or Neo4j.
