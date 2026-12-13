// Fictional example: an audit evidence vault, as a Structurizr DSL workspace.
// Import a view with:
//   diagram-kit import-structurizr examples/structurizr/evidence-vault.dsl --view Containers --render
workspace "Evidence Vault" "Fictional audit evidence service for a SOC 2 program." {

    !identifiers hierarchical

    properties {
        "classification" "internal"
        "owner" "GRC Engineering"
        "audit.type" "data-flow"
    }

    model {
        auditor = person "External Auditor" "Reviews evidence during the SOC 2 fieldwork window." "External"
        engineer = person "Control Owner" "Uploads evidence for the controls they own."

        group "Identity" {
            idp = softwareSystem "Identity Provider" "SSO and MFA for every user." "External"
        }

        vault = softwareSystem "Evidence Vault" "Stores, classifies, and shares audit evidence." {
            web = container "Web App" "Upload, review, and share evidence." "TypeScript, React"
            api = container "Evidence API" "Classifies uploads and enforces access." "Go" {
                tags "Control"
                properties {
                    "controlIds" "AM-006"
                }
                authz = component "Access Policy" "Checks the requester's role and the evidence's classification." "Go"
                scanner = component "Redaction Scanner" "Finds secrets and personal data before an upload is stored." "Go"
                store = component "Evidence Repository" "Reads and writes evidence objects and their metadata." "Go"
                authz -> store "Authorizes reads through"
                scanner -> store "Saves redacted uploads to"
            }
            db = container "Metadata Store" "Evidence records, owners, and review dates." "PostgreSQL" "Database"
            bucket = container "Object Store" "Encrypted evidence files." "S3, SSE-KMS" "Database"
        }

        ticketing = softwareSystem "Ticketing" "Tracks evidence requests from the auditor." "External"

        engineer -> vault.web "Uploads evidence" "HTTPS"
        auditor -> vault.web "Reviews shared evidence" "HTTPS"
        vault.web -> vault.api.scanner "Sends uploads to" "HTTPS/JSON" {
            properties {
                "dataClass" "customer-content"
                "protection" "TLS 1.2+"
            }
        }
        vault.web -> vault.api.authz "Requests evidence through" "HTTPS/JSON"
        vault.api.store -> vault.db "Reads and writes records" "SQL/TLS"
        vault.api.store -> vault.bucket "Stores files" "HTTPS" {
            properties {
                "dataClass" "customer-content"
                "protection" "SSE-KMS at rest"
            }
        }
        vault.web -> idp "Signs users in with" "OIDC" {
            properties {
                "dataClass" "credentials"
            }
        }
        vault.api -> ticketing "Closes evidence requests in" "HTTPS"
        auditor -> ticketing "Files evidence requests in"
    }

    views {
        systemLandscape Landscape {
            include *
            autoLayout lr
        }

        systemContext vault Context {
            include *
            autoLayout lr
        }

        container vault Containers {
            include *
            autoLayout lr
        }

        component vault.api Components {
            include *
            autoLayout lr
        }

        styles {
            element "Person" {
                shape Person
            }
            element "Software System" {
                background #1168bd
                color #ffffff
            }
            element "Container" {
                background #2b6cb0
                color #ffffff
            }
            element "Component" {
                background #85bbf0
                color #000000
            }
            element "Database" {
                shape Cylinder
            }
            element "External" {
                background #666666
                color #ffffff
            }
        }

        theme default
    }
}
