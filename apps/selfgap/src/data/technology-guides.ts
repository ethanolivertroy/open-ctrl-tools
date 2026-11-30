/**
 * Technology Guidance Data
 *
 * This module contains technology-specific guidance that aggregates authoritative sources
 * (NIST, CIS, vendor docs) with practical verification commands. It provides bidirectional
 * linking between security controls and technologies.
 */

import type {
  TechnologyGuide,
  TechnologyGuideSection,
  TechnologyCategory,
  TechnologyCategoryMeta,
  AuthoritativeSource,
  TechCommand,
  TechResponsibilitySection,
  ControlMapping,
} from './types';
import { AWS_RSC_DATA } from './aws-rsc-data';
import {
  GITHUB_ACTIONS_COMMANDS,
  GITHUB_ACTIONS_CONTROL_MAPPINGS,
  GITHUB_ACTIONS_PLAYBOOK,
  GITHUB_ACTIONS_SOURCES,
  GITHUB_ACTIONS_TOOLS,
} from './github-actions-playbook';

// Category metadata for display
export const TECHNOLOGY_CATEGORIES: TechnologyCategoryMeta[] = [
  {
    id: 'identity',
    name: 'Identity & Access Management',
    description: 'Identity providers, SSO, MFA, and access management platforms',
    icon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z',
    path: '/guidance/identity-access-management',
  },
  {
    id: 'containerized',
    name: 'Containerized & Serverless',
    description: 'Kubernetes, containers, service meshes, and serverless runtimes',
    icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4',
    path: '/guidance/containerized',
  },
  {
    id: 'security-tools',
    name: 'Security Technology Guidance',
    description: 'SIEM, EDR, vulnerability management, and security platforms',
    icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
    path: '/guidance/security-tools',
  },
  {
    id: 'cloud',
    name: 'Cloud Platforms',
    description: 'AWS, Azure, GCP infrastructure and cloud services',
    icon: 'M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z',
    path: '/guidance/cloud',
    detailPathPrefix: '/guidance/cloud',
  },
  {
    id: 'devsecops',
    name: 'DevSecOps',
    description: 'CI/CD security, code scanning, and secure development tools',
    icon: 'M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4',
    path: '/guidance/devsecops',
  },
  {
    id: 'ai',
    name: 'AI Platforms',
    description: 'Foundation model platforms, safety tooling, and AI services',
    icon: 'M9.75 3.75h4.5M9.75 20.25h4.5M3.75 9.75v4.5M20.25 9.75v4.5M7.5 7.5h9v9h-9v-9z',
    path: '/guidance/ai',
    detailPathPrefix: '/guidance/ai',
  },
];

// Technology guidance data
export const TECHNOLOGY_GUIDES: TechnologyGuide[] = [
  // ============================================
  // Identity & Access Management
  // ============================================
  {
    id: 'okta',
    name: 'Okta',
    category: 'identity',
    vendor: 'Okta, Inc.',
    description: 'Enterprise identity and access management platform',
    officialUrl: 'https://developer.okta.com/docs/',
    githubRepos: ['ethanolivertroy/okta-inspector', 'okta/okta-cli-client'],

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-63B: Digital Identity Guidelines - Authentication',
        url: 'https://pages.nist.gov/800-63-3/sp800-63b.html',
        summary: 'NIST SP 800-63B §4.2: "AAL2 provides high confidence that the claimant controls authenticator(s) bound to the subscriber\'s account. Proof of possession and control of two distinct authentication factors is required through secure authentication protocol(s). Approved cryptographic techniques are required at AAL2 and above." §4.3: "AAL3 provides very high confidence that the claimant controls authenticator(s). AAL3 authentication SHALL use a hardware-based authenticator and an authenticator that provides verifier impersonation resistance." §5.2.5: "Verifier impersonation resistance... requires that the communication channel between the claimant and the verifier be authenticated." Okta supports AAL2+ with MFA and AAL3 with FIDO2/WebAuthn security keys.',
        configExamples: [
          {
            title: 'Sign-On Policy - AAL2 MFA Requirement',
            language: 'json',
            code: `// NIST SP 800-63B §4.2: "AAL2 provides high confidence that the claimant
// controls authenticator(s) bound to the subscriber's account. Proof of
// possession and control of two different authentication factors is required."
{
  "name": "AAL2 MFA Policy Rule",
  "status": "ACTIVE",
  "conditions": {
    "network": { "connection": "ANYWHERE" }
  },
  "actions": {
    "signon": {
      "requireFactor": true,
      "factorPromptMode": "ALWAYS",
      "factorLifetime": 15,
      "access": "ALLOW",
      "primaryFactor": "PASSWORD_IDP_ANY_FACTOR"
    }
  }
}`,
            source: 'NIST SP 800-63B §4.2 - AAL2 Requirements',
          },
          {
            title: 'Sign-On Policy - AAL3 Phishing-Resistant MFA',
            language: 'json',
            code: `// NIST SP 800-63B §4.3: "AAL3 authentication requires a hardware-based
// authenticator and an authenticator that provides verifier impersonation
// resistance." FIDO2/WebAuthn meets both requirements.
{
  "name": "AAL3 Phishing-Resistant Policy",
  "status": "ACTIVE",
  "conditions": {
    "network": { "connection": "ANYWHERE" }
  },
  "actions": {
    "signon": {
      "requireFactor": true,
      "factorPromptMode": "ALWAYS",
      "access": "ALLOW",
      "primaryFactor": "PASSWORD_IDP",
      "constraints": {
        "knowledge": { "required": true },
        "possession": {
          "required": true,
          "hardwareProtection": "REQUIRED",
          "phishingResistant": "REQUIRED"
        }
      }
    }
  }
}`,
            source: 'NIST SP 800-63B §4.3 - AAL3 Requirements',
          },
          {
            title: 'Session Management per AAL2 Requirements',
            language: 'json',
            code: `// NIST SP 800-63B §7.1: "Session secrets SHALL be non-persistent."
// §7.2: "Session timeouts SHALL be limited based on the sensitivity of the data."
{
  "actions": {
    "signon": {
      "session": {
        "maxSessionIdleMinutes": 720,
        "maxSessionLifetimeMinutes": 1440,
        "usePersistentCookie": false
      }
    }
  }
}`,
            source: 'NIST SP 800-63B §7.1, §7.2 - Session Management',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Okta Benchmark',
        url: 'https://www.cisecurity.org/benchmark/okta',
        summary: 'Security configuration baseline for Okta tenants. Covers MFA policies, session management, admin access controls, and API token security.',
        configExamples: [
          {
            title: 'Password Policy - CIS Compliant Settings',
            language: 'json',
            code: `{
  "type": "PASSWORD",
  "name": "CIS Compliant Password Policy",
  "settings": {
    "password": {
      "complexity": {
        "minLength": 14,
        "minLowerCase": 1,
        "minUpperCase": 1,
        "minNumber": 1,
        "minSymbol": 1,
        "excludeUsername": true,
        "dictionary": { "common": { "exclude": true } }
      },
      "age": {
        "maxAgeDays": 90,
        "historyCount": 24
      },
      "lockout": {
        "maxAttempts": 5,
        "autoUnlockMinutes": 30,
        "showLockoutFailures": true
      }
    }
  }
}`,
            source: 'CIS Okta Benchmark - Password Requirements',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Okta Security Best Practices',
        url: 'https://help.okta.com/en-us/content/topics/security/security-best-practices.htm',
        summary: 'Official hardening guide covering admin security, MFA enforcement, API token management, audit logging, and network zones.',
        configExamples: [
          {
            title: 'ThreatInsight - Enable Proactive Security',
            language: 'json',
            code: `// GOOD: ThreatInsight enabled to detect and block credential-stuffing attacks
// Okta Best Practice: "ThreatInsight detects suspicious IP addresses and blocks them."
{
  "action": "AUDIT",           // Log suspicious activity
  "excludeZones": [],           // Apply to all zones
  "excludeIPs": []              // No IP exclusions
}

// BETTER: Block malicious IPs automatically
{
  "action": "BLOCK",            // Automatically block bad actors
  "excludeZones": [],
  "excludeIPs": []
}

// BAD: ThreatInsight disabled (default in some tenants)
{
  "action": "NONE"              // No protection - vulnerable to attacks
}`,
            source: 'Okta Security Best Practices - ThreatInsight',
          },
          {
            title: 'Admin Session ASN Binding - Prevent Session Hijacking',
            language: 'json',
            code: `// GOOD: Bind admin sessions to ASN to prevent session hijacking
// Okta Best Practice: "ASN binding invalidates sessions if network changes."
{
  "type": "admin",
  "settings": {
    "session": {
      "bindToNetwork": true,    // Bind session to ASN
      "maxSessionLifetimeMinutes": 480
    }
  }
}

// BAD: No network binding - sessions can be hijacked
{
  "type": "admin",
  "settings": {
    "session": {
      "bindToNetwork": false,   // Session not bound to network
      "maxSessionLifetimeMinutes": 10080  // 7 days - too long
    }
  }
}`,
            source: 'Okta Security Best Practices - Admin Security',
          },
          {
            title: 'Behavior Detection Rules',
            language: 'json',
            code: `// GOOD: Enable behavior-based security rules
{
  "name": "Suspicious Location Policy",
  "type": "SIGN_ON",
  "conditions": {
    "riskScore": { "level": "HIGH" }
  },
  "actions": {
    "signon": {
      "requireFactor": true,
      "factorPromptMode": "ALWAYS",
      "session": { "maxSessionIdleMinutes": 15 }
    }
  }
}

// BAD: No behavior detection - ignores risk signals
{
  "name": "Weak Policy",
  "conditions": {},
  "actions": {
    "signon": {
      "requireFactor": false,
      "session": { "maxSessionIdleMinutes": 10080 }
    }
  }
}`,
            source: 'Okta Security Best Practices - Behavior Detection',
          },
          {
            title: 'BAD: Weak Password Policy (AVOID)',
            comparisonTitle: 'Password Policy Strength',
            language: 'json',
            code: `// BAD: Password policy too weak for enterprise use
// Per NIST SP 800-63B §5.1.1.2: "Verifiers SHALL require passwords
// to be a minimum of 8 characters in length" (14+ recommended)
{
  "type": "PASSWORD",
  "settings": {
    "password": {
      "complexity": {
        "minLength": 8,              // TOO SHORT for enterprise
        "minLowerCase": 0,           // No lowercase requirement
        "minUpperCase": 0,           // No uppercase requirement
        "minNumber": 0,              // No number requirement
        "minSymbol": 0,              // No symbol requirement
        "excludeUsername": false,    // INSECURE - allows username in password
        "dictionary": { "common": { "exclude": false } }  // INSECURE
      },
      "lockout": {
        "maxAttempts": 100,          // TOO HIGH - enables brute force
        "autoUnlockMinutes": 1       // TOO SHORT - rapid retry
      }
    }
  }
}`,
            source: 'NIST SP 800-63B - Password Policy Anti-patterns',
          },
          {
            title: 'BAD: Phishing-Vulnerable MFA Only (AVOID)',
            comparisonTitle: 'MFA Method Strength',
            language: 'json',
            code: `// BAD: Only SMS/Voice MFA enrolled - vulnerable to SIM swapping
// Per NIST SP 800-63B §5.1.3.3: "Due to the risk that SMS messages
// may be intercepted or redirected, implementers of new systems SHOULD
// carefully consider alternative authenticators."
{
  "name": "Weak MFA Factor Enrollment",
  "settings": {
    "factors": {
      "okta_sms": { "enroll": "REQUIRED" },     // PHISHABLE
      "okta_call": { "enroll": "OPTIONAL" },    // PHISHABLE
      "okta_email": { "enroll": "OPTIONAL" },   // PHISHABLE
      "webauthn": { "enroll": "NOT_ALLOWED" },  // DISABLED - BAD!
      "okta_verify": { "enroll": "NOT_ALLOWED" }
    }
  }
}

// GOOD: Require phishing-resistant factors
// "webauthn": { "enroll": "REQUIRED" }
// "okta_verify": { "enroll": "REQUIRED", "deviceBound": true }`,
            source: 'NIST SP 800-63B §5.1.3 - Phishing-Resistant MFA',
          },
          {
            title: 'BAD: Super Admin Without MFA (AVOID)',
            comparisonTitle: 'Admin MFA Enforcement',
            language: 'json',
            code: `// BAD: Administrative accounts without enforced MFA
// Okta Best Practice: "All admin accounts should require MFA"
// Risk: Single compromised password grants full tenant access
{
  "type": "ACCESS_POLICY",
  "name": "Admin Access Policy",
  "rules": [{
    "name": "Admin Rule",
    "conditions": {
      "userType": { "include": ["Admin"] }
    },
    "actions": {
      "signon": {
        "access": "ALLOW",
        "requireFactor": false,      // CRITICAL RISK - no MFA!
        "primaryFactor": "PASSWORD_IDP"
      }
    }
  }]
}

// Risk: Scattered Spider and similar groups specifically target
// help desk and admin accounts without MFA enforcement`,
            source: 'Okta Security Best Practices - Admin MFA Enforcement',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Controls',
        url: 'https://www.aicpa-cima.com/resources/download/mapping-2017-trust-services-criteria-to-nist-csf',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets." CC6.2: "Prior to issuing system credentials and granting system access, the entity registers and authorizes new internal and external users." CC6.3: "The entity authorizes, modifies, or removes access to data, software, functions, and other protected information assets based on roles." NIST CSF PR.AC-1 maps to CC6.1/CC6.2 - Okta implements identity lifecycle management aligned with SOC 2 TSC requirements.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 - Access Control (Annex A.9)',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.5.15: "Rules to control physical and logical access to information shall be established and implemented." A.5.16: "Identities shall be managed through its lifecycle." A.5.17: "Authentication information shall be controlled through a management process." A.5.18: "Access rights shall be defined and implemented according to business and security requirements." Okta supports ISO 27001 access control requirements through centralized identity governance.',
      },
    ],

    commands: [
      {
        description: 'List all active users',
        command: 'GET /api/v1/users?filter=status eq "ACTIVE"&limit=200',
        type: 'api',
      },
      {
        description: 'Check MFA enrollment for user',
        command: 'GET /api/v1/users/{userId}/factors',
        type: 'api',
      },
      {
        description: 'List super admin role assignments',
        command: 'GET /api/v1/users?filter=status eq "ACTIVE"',
        type: 'api',
      },
      {
        description: 'Query authentication events (last 24h)',
        command: 'GET /api/v1/logs?since={ISO8601}&filter=eventType eq "user.authentication.sso"',
        type: 'api',
      },
      {
        description: 'List all integrated applications',
        command: 'GET /api/v1/apps?limit=200',
        type: 'api',
      },
      {
        description: 'Get ThreatInsight configuration',
        command: 'GET /api/v1/threats/configuration',
        type: 'api',
      },
      {
        description: 'List sign-on policies',
        command: 'GET /api/v1/policies?type=OKTA_SIGN_ON',
        type: 'api',
      },
      {
        description: 'Get policy rules',
        command: 'GET /api/v1/policies/{policyId}/rules',
        type: 'api',
      },
      {
        description: 'List API tokens',
        command: 'GET /api/v1/api-tokens',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-2', 'AC-3', 'AC-7', 'IA-2', 'IA-5', 'IA-8', 'AU-2', 'AU-3'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-2', 'AC-3', 'AC-7', 'IA-2', 'IA-5'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['8.2', '8.3', '8.4', '8.5', '8.6'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['5.1', '5.2', '5.3', '5.4', '6.1', '6.2', '6.3', '6.4', '6.5'] },
    ],

    relatedTechnologies: ['duo', 'entra-id', 'auth0'],
  },

  {
    id: 'duo',
    name: 'Duo Security',
    category: 'identity',
    vendor: 'Cisco',
    description: 'Multi-factor authentication and zero trust access platform',
    officialUrl: 'https://duo.com/docs',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-63B: Digital Identity Guidelines - Authentication',
        url: 'https://pages.nist.gov/800-63-3/sp800-63b.html',
        summary: 'NIST SP 800-63B §4.2: "AAL2 provides high confidence that the claimant controls authenticator(s) bound to the subscriber\'s account. At least one authenticator used at AAL2 SHALL be replay resistant." §5.1.3: "Multi-factor OTP devices generate OTPs for use in authentication after activation through an additional authentication factor." §4.2.2: "Authentication at AAL2 SHOULD demonstrate authentication intent from at least one authenticator." Duo Push meets AAL2 requirements with user interaction providing authentication intent. §4.3: "AAL3 authentication SHALL use a hardware-based authenticator and an authenticator that provides verifier impersonation resistance." Duo hardware tokens and WebAuthn meet AAL3 requirements.',
        configExamples: [
          {
            title: 'Global Policy - Require MFA for AAL2',
            language: 'json',
            code: `// NIST SP 800-63B §4.2: "Proof of possession and control of two
// different authentication factors is required."
{
  "policy": {
    "name": "AAL2 MFA Required",
    "sections": {
      "authentication_methods": {
        "allowed_auth_list": [
          "duo_push",
          "phone_callback",
          "hardware_tokens"
        ],
        "blocked_auth_list": ["sms", "bypass_code"]
      },
      "users": {
        "result": "allow",
        "allow_access_without_2fa": false
      }
    }
  }
}`,
            source: 'NIST SP 800-63B §4.2 - AAL2 Requirements',
          },
          {
            title: 'Application Policy - AAL3 Hardware Token',
            language: 'json',
            code: `// NIST SP 800-63B §4.3: "AAL3 authentication requires a
// hardware-based authenticator and an authenticator that provides
// verifier impersonation resistance."
{
  "policy": {
    "name": "AAL3 High Security",
    "sections": {
      "authentication_methods": {
        "allowed_auth_list": ["hardware_tokens", "webauthn"],
        "blocked_auth_list": ["duo_push", "sms", "phone_callback"]
      },
      "remembered_devices": {
        "enabled": false
      }
    }
  }
}`,
            source: 'NIST SP 800-63B §4.3 - AAL3 Requirements',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Multi-Factor Authentication',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 6.3: "Require MFA for externally-exposed applications." CIS Control 6.4: "Require MFA for remote network access." CIS Control 6.5: "Require MFA for administrative access." Duo provides centralized MFA enforcement.',
        section: 'Control 6',
        configExamples: [
          {
            title: 'Trusted Endpoints Policy',
            language: 'json',
            code: `// CIS Control 6.4: "Require MFA for remote network access."
// Block access from untrusted devices.
{
  "policy": {
    "sections": {
      "devices": {
        "trusted_endpoints_action": "require_trust",
        "allowed_os_list": ["Windows 10+", "macOS 12+", "iOS 15+"],
        "require_encryption": true,
        "require_firewall": true
      }
    }
  }
}`,
            source: 'CIS Controls v8 - 6.4 Remote Access',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Duo Administration Guide',
        url: 'https://duo.com/docs/administration',
        summary: 'Covers policy configuration, authentication methods, trusted endpoints, and integration with various applications.',
        configExamples: [
          {
            title: 'BAD: SMS as MFA Method (AVOID)',
            comparisonTitle: 'MFA Method Selection',
            language: 'json',
            code: `// BAD: SMS is vulnerable to SIM swapping and interception
// NIST SP 800-63B §5.1.3.3: "Due to the risk that SMS messages
// may be intercepted or redirected, implementers of new systems
// SHOULD carefully consider alternative authenticators."
{
  "policy": {
    "name": "Weak MFA Policy",
    "sections": {
      "authentication_methods": {
        "allowed_auth_list": [
          "sms",              // WRONG: SIM swap vulnerable
          "phone_callback"    // WRONG: VoIP can be intercepted
        ]
        // Missing: hardware_tokens, webauthn, duo_push
      }
    }
  }
}

// Risks:
// - SIM swapping attacks (social engineering carrier)
// - SS7 protocol vulnerabilities
// - Voicemail interception
// - Does NOT meet AAL3 requirements`,
            source: 'NIST SP 800-63B - SMS Deprecation Guidance',
          },
          {
            title: 'BAD: Bypass Codes Without Expiration (AVOID)',
            comparisonTitle: 'Bypass Code Lifetime',
            language: 'json',
            code: `// BAD: Long-lived bypass codes bypass MFA security entirely
{
  "bypass_code_settings": {
    "expiration": "never",      // WRONG: No expiration
    "remaining_uses": 999,      // WRONG: Unlimited uses
    "reusable": true            // WRONG: Can be shared
  }
}

// This pattern:
// - Creates permanent backdoors to accounts
// - Bypasses MFA for extended periods
// - No audit trail of who used codes
// - Violates SOC 2 CC6.1 (logical access controls)`,
            source: 'Duo Security - Bypass Code Best Practices',
          },
          {
            title: 'BAD: Overly Long Device Trust (AVOID)',
            comparisonTitle: 'Device Trust Duration',
            language: 'json',
            code: `// BAD: Remember device for too long reduces security
{
  "policy": {
    "sections": {
      "remembered_devices": {
        "enabled": true,
        "expiration_days": 365    // WRONG: A year without re-auth!
      },
      "authentication_methods": {
        "allowed_auth_list": ["duo_push"],
        "allow_access_without_2fa": true  // WRONG: Optional MFA
      }
    }
  }
}

// This allows:
// - Stolen devices to access systems for a year
// - No verification of continued device security posture
// - Violates CIS Control 6.3 requirement for MFA`,
            source: 'Duo Security - Device Trust Duration',
          },
          {
            title: 'GOOD: Zero Trust MFA Policy',
            comparisonTitle: 'Zero Trust MFA Policy',
            language: 'json',
            code: `// GOOD: Comprehensive zero trust MFA configuration
{
  "policy": {
    "name": "Zero Trust MFA",
    "sections": {
      "authentication_methods": {
        // Phishing-resistant methods only
        "allowed_auth_list": ["webauthn", "hardware_tokens", "duo_push"],
        "blocked_auth_list": ["sms", "phone_callback", "bypass_code"]
      },
      "remembered_devices": {
        "enabled": true,
        "expiration_days": 7,   // Re-verify weekly
        "require_health_check": true
      },
      "devices": {
        "trusted_endpoints_action": "require_trust",
        "require_encryption": true,
        "require_screen_lock": true,
        "block_jailbroken": true
      },
      "anomaly": {
        "new_device_action": "require_2fa",
        "impossible_travel_action": "deny"
      }
    }
  }
}`,
            source: 'Duo Security - Zero Trust Configuration',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Controls',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets to protect them from security events." CC6.2: "Prior to issuing system credentials and granting system access, the entity registers and authorizes new internal and external users." CC6.3: "The entity authorizes, modifies, or removes access to data, software, functions, and other protected information assets based on roles." Duo MFA implements access controls aligned with SOC 2 requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A - Identity & Access Management',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.5.16: "The full lifecycle of identities shall be managed." A.5.17: "Authentication information shall be controlled through a management process including advising users to keep authentication information confidential." A.8.5: "Secure authentication procedures shall be implemented in accordance with the information access restriction policy." Duo supports ISO 27001 identity management and secure authentication requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
    ],

    commands: [
      {
        description: 'List all users via Admin API',
        command: 'GET /admin/v1/users',
        type: 'api',
      },
      {
        description: 'Get authentication logs',
        command: 'GET /admin/v2/logs/authentication',
        type: 'api',
      },
      {
        description: 'List bypass codes for a user',
        command: 'GET /admin/v1/users/{user_id}/bypass_codes',
        type: 'api',
      },
      {
        description: 'Check user device registration',
        command: 'GET /admin/v1/users/{user_id}/phones',
        type: 'api',
      },
      {
        description: 'List all integrations/applications',
        command: 'GET /admin/v1/integrations',
        type: 'api',
      },
      {
        description: 'Get admin activity logs',
        command: 'GET /admin/v1/logs/administrator',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['IA-2', 'IA-2(1)', 'IA-2(2)', 'IA-5', 'AC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['6.3', '6.4', '6.5'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['8.3', '8.4', '8.5'] },
    ],

    relatedTechnologies: ['okta', 'entra-id', 'auth0'],
  },

  {
    id: 'google-workspace',
    name: 'Google Workspace',
    category: 'identity',
    vendor: 'Google',
    description: 'Cloud-based productivity and collaboration suite with built-in identity and security controls',
    officialUrl: 'https://workspace.google.com/',

    authoritativeSources: [
      {
        type: 'cisa',
        title: 'CISA SCuBA Secure Configuration Baselines for Google Workspace',
        url: 'https://github.com/cisagov/ScubaGoggles',
        summary: 'CISA SCuBA provides security baselines for Google Workspace with specific policy IDs and MITRE ATT&CK mappings. GWS.COMMONCONTROLS.1.1v0.6: "Phishing-Resistant MFA SHALL be required for all users." Maps to T1110 (Brute Force), T1566 (Phishing). GWS.COMMONCONTROLS.1.3v0.6: "SMS or Voice as the MFA method SHALL NOT be used." GWS.COMMONCONTROLS.2.1v0.6: "Policies restricting access to GWS based on signals about enterprise devices SHOULD be implemented." GWS.COMMONCONTROLS.6.1v0.6: "Super admins SHOULD be in a separate OU and have policies specific to their roles." Required for BOD 25-01 compliance. Source: CISA SCuBA Project.',
        configExamples: [
          {
            title: 'GOOD: Enforce Phishing-Resistant MFA (GWS.COMMONCONTROLS.1.1v0.6)',
            comparisonTitle: 'Enforce Phishing-Resistant MFA',
            language: 'json',
            code: `// CISA SCuBA GWS.COMMONCONTROLS.1.1v0.6:
// "Phishing-Resistant MFA SHALL be required for all users."
// MITRE ATT&CK: T1110 (Brute Force), T1566 (Phishing)
// NIST: IA-2(1), IA-2(2), IA-5c, IA-5g, IA-2(8)
{
  "2sv_enforcement": "ON",
  "2sv_methods": "ONLY_SECURITY_KEY",
  "security_codes": "DONT_ALLOW",
  "allow_user_trust_device": false,
  "new_user_enrollment_period": "1_WEEK"
}

// BAD: Default configuration allows weak MFA
{
  "2sv_enforcement": "OFF",
  "2sv_methods": "ANY",
  "allow_user_trust_device": true
}`,
            source: 'CISA SCuBA GWS.COMMONCONTROLS.1.1v0.6',
          },
          {
            title: 'GOOD: Block SMS/Voice MFA (GWS.COMMONCONTROLS.1.3v0.6)',
            language: 'json',
            code: `// CISA SCuBA GWS.COMMONCONTROLS.1.3v0.6:
// "SMS or Voice as the MFA method SHALL NOT be used."
// MITRE ATT&CK: T1111 (Two-Factor Authentication Interception)
// NIST: CM-7b, IA-5c
{
  "2sv_methods": "ANY_EXCEPT_SMS_VOICE",
  "allowed_methods": [
    "security_key",
    "phone_as_security_key",
    "google_prompt",
    "google_authenticator"
  ],
  "blocked_methods": ["sms", "voice_call"]
}`,
            source: 'CISA SCuBA GWS.COMMONCONTROLS.1.3v0.6',
          },
          {
            title: 'GOOD: Gmail SPF Configuration (GWS.GMAIL.4.1v0.6)',
            comparisonTitle: 'Gmail SPF Configuration',
            language: 'bash',
            code: `# CISA SCuBA GWS.GMAIL.4.1v0.6:
# "An SPF policy SHALL be published for each domain."
# MITRE ATT&CK: T1566.001 (Spearphishing Attachment)

# GOOD: Strict SPF record with hard fail
dig +short TXT example.com | grep "v=spf1"
# Expected: "v=spf1 include:_spf.google.com ~all" or "-all"

# BETTER: Use hard fail (-all) instead of soft fail (~all)
# "v=spf1 include:_spf.google.com -all"

# BAD: No SPF record or permissive "+all"
# "v=spf1 +all"  # INSECURE - allows any sender`,
            source: 'CISA SCuBA GWS.GMAIL.4.1v0.6',
          },
          {
            title: 'GOOD: Gmail DMARC Policy (GWS.GMAIL.6.1v0.6)',
            comparisonTitle: 'Gmail DMARC Policy',
            language: 'bash',
            code: `# CISA SCuBA GWS.GMAIL.6.1v0.6:
# "A DMARC policy of p=reject SHALL be published for all domains."
# MITRE ATT&CK: T1566.001, T1566.002 (Phishing)

# Check DMARC record
dig +short TXT _dmarc.example.com

# GOOD: Strict DMARC with reject policy
# "v=DMARC1; p=reject; rua=mailto:dmarc@example.com; pct=100"

# BAD: DMARC with none policy (monitoring only)
# "v=DMARC1; p=none; rua=mailto:dmarc@example.com"

# Verify with ScubaGoggles:
scubagoggles gws --baselines gmail --outputpath ./results`,
            source: 'CISA SCuBA GWS.GMAIL.6.1v0.6',
          },
          {
            title: 'Context-Aware Access Policy (GWS.COMMONCONTROLS.2.1v0.6)',
            language: 'json',
            code: `// CISA SCuBA GWS.COMMONCONTROLS.2.1v0.6:
// "Policies restricting access based on signals about
// enterprise devices SHOULD be implemented."
// NIST: AC-3, AC-6

// GOOD: Require managed devices for sensitive apps
{
  "access_level": {
    "name": "Require Corporate Device",
    "conditions": [
      {
        "device_policy": {
          "require_corp_owned": true,
          "require_admin_approval": true,
          "require_screenlock": true,
          "require_encryption": true
        }
      }
    ]
  },
  "assigned_applications": [
    "Drive", "Gmail", "Calendar", "Admin Console"
  ]
}`,
            source: 'CISA SCuBA GWS.COMMONCONTROLS.2.1v0.6',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Google Workspace Foundations Benchmark v2.0',
        url: 'https://www.cisecurity.org/benchmark/google_workspace',
        summary: 'CIS provides security configuration benchmarks for Google Workspace. 1.1.2: "Ensure Enforce 2-Step Verification is set to ON." 1.1.3: "Ensure only Security Keys are allowed for 2-Step Verification." 2.1.1: "Ensure Mail Delegation is disabled." 3.1.1: "Ensure Link Sharing is restricted." 5.1.1: "Ensure only authorized Marketplace apps are allowed."',
        section: 'All Sections',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-63B: Digital Identity Guidelines - Authentication',
        url: 'https://pages.nist.gov/800-63-3/sp800-63b.html',
        summary: 'NIST SP 800-63B §4.2: "AAL2 provides high confidence that the claimant controls authenticator(s) bound to the subscriber\'s account. Proof of possession and control of two different authentication factors is required." §4.3: "AAL3 authentication SHALL use a hardware-based authenticator and an authenticator that provides verifier impersonation resistance." Google security keys and Titan Security Keys meet AAL3.',
      },
      {
        type: 'vendor',
        title: 'Google Workspace Security Best Practices',
        url: 'https://support.google.com/a/answer/7587183',
        summary: 'Google\'s official security checklist covering 2-Step Verification enforcement, admin account security, password policies, OAuth app controls, mobile device management, and audit logging.',
      },
    ],

    commands: [
      {
        description: 'Run CISA ScubaGoggles assessment for all GWS baselines',
        command: 'scubagoggles gws --baselines commoncontrols gmail drive groups',
        type: 'cli',
      },
      {
        description: 'Run ScubaGoggles for phishing-resistant MFA compliance',
        command: 'scubagoggles gws --baselines commoncontrols --outputpath ./audit',
        type: 'cli',
      },
      {
        description: 'Check Gmail SPF/DKIM/DMARC configuration',
        command: 'scubagoggles gws --baselines gmail --outputpath ./email-audit',
        type: 'cli',
      },
      {
        description: 'List all users with 2SV status via GAM',
        command: 'gam print users 2sv',
        type: 'cli',
      },
      {
        description: 'Get MFA status for all users via Admin SDK',
        command: 'GET /admin/directory/v1/users?domain={domain}&projection=full',
        type: 'api',
      },
      {
        description: 'List OAuth apps with access to user data',
        command: 'GET /admin/directory/v1/users/{userKey}/tokens',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['IA-2', 'IA-2(1)', 'IA-2(2)', 'IA-5', 'AC-2', 'AC-3', 'AU-2'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['IA-2', 'IA-2(1)', 'IA-2(2)', 'AC-2', 'AC-3'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['6.3', '6.4', '6.5', '5.1', '5.2'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['8.3', '8.4', '8.5'] },
    ],

    relatedTechnologies: ['okta', 'entra-id', 'duo'],
  },

  // ============================================
  // Containerized & Serverless
  // ============================================
  {
    id: 'kubernetes',
    name: 'Kubernetes',
    category: 'containerized',
    vendor: 'CNCF',
    description: 'Container orchestration platform for deploying and managing containerized applications',
    officialUrl: 'https://kubernetes.io/docs/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-190: Application Container Security Guide',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-190/final',
        summary: 'NIST SP 800-190 Executive Summary: "Use container-specific host OSs instead of general-purpose ones to reduce attack surfaces. A container-specific host OS is a minimalist OS explicitly designed to only run containers, with all other services and functionality disabled, and with read-only file systems and other hardening practices employed." §4.1.1: "Adopt container-specific vulnerability management tools and processes for images to prevent compromises. Traditional vulnerability management tools make many assumptions about host durability and app update mechanisms that are fundamentally misaligned with a containerized model." §4.3.4: "Only group containers with the same purpose, sensitivity, and threat posture on a single host OS kernel to allow for additional defense in depth." §4.4.3: "Containers should be run with their root filesystems in read-only mode. This approach isolates writes to specifically defined directories." §4.3.1: "Use separate namespaces for production and non-production workloads."',
        configExamples: [
          {
            title: 'Pod Security Standards - Restricted Profile (§4.4)',
            language: 'yaml',
            code: `# NIST SP 800-190 §4.4: "Use container-aware runtime defense tools...
# capable of preventing, detecting, and responding to threats."
apiVersion: v1
kind: Namespace
metadata:
  name: production
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/warn: restricted
    pod-security.kubernetes.io/audit: restricted`,
            source: 'NIST SP 800-190 §4.4 - Container Runtime Configurations',
          },
          {
            title: 'Security Context - Non-Root Container (§4.4.3)',
            language: 'yaml',
            code: `# NIST SP 800-190 §4.4.3: "Containers should be run with their root
# filesystems in read-only mode... run as a non-root user."
apiVersion: v1
kind: Pod
metadata:
  name: secure-pod
spec:
  securityContext:
    runAsNonRoot: true
    runAsUser: 1000
    fsGroup: 2000
    seccompProfile:
      type: RuntimeDefault
  containers:
  - name: app
    image: myapp:latest
    securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true
      capabilities:
        drop:
          - ALL`,
            source: 'NIST SP 800-190 §4.4.3 - Insecure Runtime Configurations',
          },
          {
            title: 'Container Image Scanning Policy (§4.1)',
            language: 'yaml',
            code: `# NIST SP 800-190 §4.1: "Adopt container-specific vulnerability management
# tools and processes for images to prevent compromises."
apiVersion: v1
kind: ConfigMap
metadata:
  name: admission-policy
data:
  policy.yaml: |
    apiVersion: admissionregistration.k8s.io/v1
    kind: ValidatingAdmissionPolicy
    spec:
      failurePolicy: Fail
      matchConstraints:
        resourceRules:
        - apiGroups: [""]
          resources: ["pods"]
          operations: ["CREATE"]
      validations:
      - expression: "object.spec.containers.all(c, !c.image.contains(':latest'))"
        message: "Images must use specific version tags, not :latest"`,
            source: 'NIST SP 800-190 §4.1 - Image Countermeasures',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Kubernetes Benchmark',
        url: 'https://www.cisecurity.org/benchmark/kubernetes',
        summary: 'Security configuration baseline for Kubernetes clusters. Covers API server, etcd, kubelet, scheduler, controller manager, and pod security.',
        configExamples: [
          {
            title: 'Network Policy - Default Deny All Ingress',
            language: 'yaml',
            code: `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: production
spec:
  podSelector: {}
  policyTypes:
  - Ingress`,
            source: 'CIS Kubernetes Benchmark v1.8 - 5.3.2',
          },
          {
            title: 'RBAC - Least Privilege ClusterRole',
            language: 'yaml',
            code: `apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: pod-reader
rules:
- apiGroups: [""]
  resources: ["pods"]
  verbs: ["get", "list", "watch"]
- apiGroups: [""]
  resources: ["pods/log"]
  verbs: ["get"]`,
            source: 'CIS Kubernetes Benchmark v1.8 - 5.1.1',
          },
          {
            title: 'Resource Quotas - Namespace Limits',
            language: 'yaml',
            code: `apiVersion: v1
kind: ResourceQuota
metadata:
  name: resource-limits
  namespace: production
spec:
  hard:
    requests.cpu: "4"
    requests.memory: 8Gi
    limits.cpu: "8"
    limits.memory: 16Gi
    pods: "20"
    secrets: "10"`,
            source: 'CIS Kubernetes Benchmark v1.8 - 5.2.1',
          },
        ],
      },
      {
        type: 'disa-stig',
        title: 'Kubernetes STIG',
        url: 'https://public.cyber.mil/stigs/',
        summary: 'DoD security requirements for Kubernetes. CAT I/II/III findings for API server authentication, network policies, RBAC, secrets management, and audit logging.',
        configExamples: [
          {
            title: 'API Server Audit Policy',
            language: 'yaml',
            code: `apiVersion: audit.k8s.io/v1
kind: Policy
rules:
  # Log all requests at the Metadata level
  - level: Metadata
    resources:
    - group: ""
      resources: ["secrets", "configmaps"]
  # Log pod changes at RequestResponse level
  - level: RequestResponse
    resources:
    - group: ""
      resources: ["pods"]
    verbs: ["create", "update", "patch", "delete"]
  # Don't log read-only requests
  - level: None
    verbs: ["get", "list", "watch"]`,
            source: 'Kubernetes STIG V1R11 - V-242381',
          },
          {
            title: 'BAD: Insecure Pod Configuration (AVOID)',
            comparisonTitle: 'Pod Security Context',
            language: 'yaml',
            code: `# BAD: Common security misconfigurations to avoid
# STIG Finding: V-242400, V-242434, V-242435
apiVersion: v1
kind: Pod
metadata:
  name: insecure-pod  # INSECURE - DO NOT USE IN PRODUCTION
spec:
  # BAD: Running as root
  containers:
  - name: app
    image: myapp:latest  # BAD: Using :latest tag
    securityContext:
      privileged: true           # CAT I: V-242400 - Never use privileged
      runAsRoot: true            # BAD: Running as root user
      allowPrivilegeEscalation: true  # BAD: Allows container escape
      readOnlyRootFilesystem: false   # BAD: Writable filesystem
    # BAD: No resource limits - enables resource exhaustion
    # resources: {}`,
            source: 'Kubernetes STIG V1R11 - Common Violations',
          },
          {
            title: 'GOOD vs BAD: ServiceAccount Configuration',
            comparisonTitle: 'ServiceAccount Configuration',
            language: 'yaml',
            code: `# GOOD: Secure ServiceAccount configuration
apiVersion: v1
kind: ServiceAccount
metadata:
  name: app-service-account
automountServiceAccountToken: false  # STIG V-242381: Disable auto-mount
---
# BAD: Default ServiceAccount with auto-mounted token
# Every pod gets cluster access via mounted token at:
# /var/run/secrets/kubernetes.io/serviceaccount/token
# This is a common attack vector for lateral movement`,
            source: 'Kubernetes STIG V1R11 - V-242381',
          },
          {
            title: 'BAD: hostPath Volume Mount (AVOID)',
            comparisonTitle: 'Volume Mount Isolation',
            language: 'yaml',
            code: `# BAD: hostPath volumes expose host filesystem to containers
# Per K8s Pod Security Standards: "HostPath volumes must be forbidden"
apiVersion: v1
kind: Pod
metadata:
  name: dangerous-host-mount
spec:
  containers:
  - name: app
    image: myapp:latest
    volumeMounts:
    - mountPath: /host-data
      name: host-volume
  volumes:
  - name: host-volume
    hostPath:
      path: /var/run/docker.sock  # CRITICAL: Container escape vector!
      type: Socket

# Why this is dangerous:
# - Access to docker.sock allows creating privileged containers
# - Can read/write any file on the host
# - Common attack path: mount /, read /etc/shadow, write SSH keys
# - Fails both Baseline and Restricted Pod Security Standards

# Instead use: persistentVolumeClaim, configMap, secret, emptyDir`,
            source: 'K8s Pod Security Standards - Baseline Policy',
          },
          {
            title: 'BAD: Host Namespace Sharing (AVOID)',
            comparisonTitle: 'Host Namespace Isolation',
            language: 'yaml',
            code: `# BAD: Sharing host namespaces breaks container isolation
# Per K8s Pod Security Standards: "Sharing the host namespaces must be disallowed"
apiVersion: v1
kind: Pod
metadata:
  name: dangerous-host-namespaces
spec:
  hostNetwork: true  # BAD: Can sniff all host network traffic
  hostPID: true      # BAD: Can see/signal all host processes
  hostIPC: true      # BAD: Can access host shared memory
  containers:
  - name: app
    image: myapp:latest
    ports:
    - containerPort: 80
      hostPort: 80   # BAD: Binds directly to host port

# Risks:
# - hostNetwork: Container can impersonate host services, MITM attacks
# - hostPID: Can kill/trace other processes, read /proc secrets
# - hostIPC: Can read shared memory from other processes
# - hostPort: Port conflicts, bypasses service abstractions

# These all fail the Baseline Pod Security Standard`,
            source: 'K8s Pod Security Standards - Host Namespaces',
          },
          {
            title: 'GOOD: Restricted Pod Security Context',
            comparisonTitle: 'Restricted Pod Security Context',
            language: 'yaml',
            code: `# GOOD: Pod meeting Restricted security standard
# Per K8s docs: "Following current Pod hardening best practices"
apiVersion: v1
kind: Pod
metadata:
  name: secure-restricted-pod
spec:
  securityContext:
    runAsNonRoot: true
    runAsUser: 65534  # nobody user
    fsGroup: 65534
    seccompProfile:
      type: RuntimeDefault  # Required for Restricted
  containers:
  - name: app
    image: myapp@sha256:abc123...  # Use digest, not tag
    securityContext:
      allowPrivilegeEscalation: false  # Required for Restricted
      readOnlyRootFilesystem: true
      capabilities:
        drop:
          - ALL               # Required: Drop all capabilities
        add:
          - NET_BIND_SERVICE  # Only allowed capability to add back
    resources:
      limits:
        cpu: 500m
        memory: 128Mi
      requests:
        cpu: 100m
        memory: 64Mi
    volumeMounts:
    - name: tmp
      mountPath: /tmp
  volumes:
  - name: tmp
    emptyDir: {}  # Allowed volume type in Restricted`,
            source: 'K8s Pod Security Standards - Restricted Profile',
          },
          {
            title: 'CLI: Find Privileged Containers (CIS 5.2.1)',
            language: 'bash',
            code: `# Find pods with privileged containers
kubectl get pods -A -o json | jq -r '.items[] |
  select(.spec.containers[].securityContext.privileged==true) |
  "\\(.metadata.namespace)/\\(.metadata.name)"'`,
            source: 'CIS Kubernetes Benchmark v1.8 - Control 5.2.1',
          },
          {
            title: 'CLI: Run CIS Benchmark with kube-bench',
            language: 'bash',
            code: `# Run kube-bench as a Kubernetes Job
kubectl apply -f https://raw.githubusercontent.com/aquasecurity/kube-bench/main/job.yaml
kubectl logs -l app=kube-bench | grep -E "(FAIL|WARN)"`,
            source: 'Aqua Security kube-bench',
          },
          {
            title: 'SC-16: Enforce Security Labels with Kyverno',
            language: 'yaml',
            code: `# SC-16: Mandate security attributes via Admission Control
apiVersion: kyverno.io/v1
kind: ClusterPolicy
metadata:
  name: require-data-classification
spec:
  validationFailureAction: Enforce
  background: true
  rules:
  - name: check-labels
    match:
      any:
      - resources:
          kinds:
          - Pod
    validate:
      message: "The label 'data-classification' is required for SC-16 compliance."
      pattern:
        metadata:
          labels:
            data-classification: "?*"`,
            source: 'SC-16: Security Attribute Enforcement (Kyverno)',
          },
          {
            title: 'SC-16: Security Attribute Labels for Workloads',
            language: 'yaml',
            code: `# SC-16: Associate security attributes with workloads
# Protect label setting with admission policies to prevent spoofing
apiVersion: v1
kind: Pod
metadata:
  name: cui-workload
  namespace: protected-workloads
  labels:
    data-classification: cui
    impact-level: il5
    compliance-scope: dod-srg
  annotations:
    security.example.com/classification-authority: "ISSM-2024-001"
spec:
  # Pod spec...`,
            source: 'SC-16: Security Attribute Association',
          },
          {
            title: 'SC-16: Application-Layer Attribute Propagation',
            language: 'yaml',
            code: `# SC-16: App attaches attributes to outbound requests (headers/claims)
apiVersion: v1
kind: ConfigMap
metadata:
  name: security-attributes
  namespace: protected-workloads
data:
  data_classification: "cui"
  handling: "no-foreign"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-service
  namespace: protected-workloads
spec:
  template:
    spec:
      containers:
      - name: api
        image: api:1.0.0
        env:
        - name: DATA_CLASSIFICATION
          valueFrom:
            configMapKeyRef:
              name: security-attributes
              key: data_classification
        - name: DATA_HANDLING
          valueFrom:
            configMapKeyRef:
              name: security-attributes
              key: handling`,
            source: 'SC-16: Application-layer attribute association',
          },
          {
            title: 'SC-16: Cilium L7 Attribute Enforcement',
            language: 'yaml',
            code: `# SC-16: Require classification attributes on HTTP requests
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: require-classification-header
  namespace: protected-workloads
spec:
  endpointSelector:
    matchLabels:
      app: api
  ingress:
  - fromEndpoints:
    - matchLabels:
        app: frontend
    toPorts:
    - ports:
      - port: "8080"
        protocol: TCP
      rules:
        http:
        - method: "GET"
          path: "/"
          headers:
          - "x-data-classification: cui"`,
            source: 'SC-16: Cilium L7 attribute enforcement',
          },
          {
            title: 'SC-16(2): Admission Policy for Label Anti-Spoofing',
            language: 'yaml',
            code: `# SC-16(2): Prevent spoofing of classification labels
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicy
metadata:
  name: protect-classification-labels
spec:
  matchConstraints:
    resourceRules:
    - apiGroups: [""]
      apiVersions: ["v1"]
      operations: ["CREATE", "UPDATE"]
      resources: ["pods"]
  validations:
  - expression: "!has(object.metadata.labels['data-classification']) || request.userInfo.username == 'system:serviceaccount:policy:labeler'"
    message: "Only the labeler service account can set data-classification."
---
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicyBinding
metadata:
  name: protect-classification-labels
spec:
  policyName: protect-classification-labels
  validationActions: ["Deny"]`,
            source: 'SC-16(2): Admission Control for Attribute Anti-Spoofing',
          },
          {
            title: 'SC-16(1): JWT Claim Integrity Verification (Istio)',
            language: 'yaml',
            code: `# SC-16(1): Verify integrity of transmitted attributes via JWT
apiVersion: security.istio.io/v1
kind: RequestAuthentication
metadata:
  name: require-attribute-jwt
  namespace: protected-workloads
spec:
  selector:
    matchLabels:
      app: api
  jwtRules:
  - issuer: "https://issuer.example.com"
    jwksUri: "https://issuer.example.com/.well-known/jwks.json"`,
            source: 'SC-16(1): JWT Integrity Verification',
          },
          {
            title: 'SC-16(3): SPIFFE Identity Binding (Istio)',
            language: 'yaml',
            code: `# SC-16(3): Bind service identity cryptographically via SPIFFE (mTLS)
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: require-spiffe-identity
  namespace: protected-workloads
spec:
  rules:
  - from:
    - source:
        principals:
        - "cluster.local/ns/protected-workloads/sa/*"`,
            source: 'SC-16(3): SPIFFE-based Cryptographic Binding',
          },
          {
            title: 'SC-16(3): Linkerd meshTLS Identity Binding',
            language: 'yaml',
            code: `# SC-16(3): Bind service identity cryptographically via Linkerd meshTLS
apiVersion: policy.linkerd.io/v1beta1
kind: Server
metadata:
  name: api-server
  namespace: protected-workloads
spec:
  podSelector:
    matchLabels:
      app: api
  port: http
  proxyProtocol: HTTP/1
---
apiVersion: policy.linkerd.io/v1beta1
kind: ServerAuthorization
metadata:
  name: allow-frontend
  namespace: protected-workloads
spec:
  server:
    name: api-server
  client:
    meshTLS:
      serviceAccounts:
      - name: frontend
        namespace: protected-workloads`,
            source: 'SC-16(3): Linkerd meshTLS identity binding',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'NSA/CISA Kubernetes Hardening Guide',
        url: 'https://media.defense.gov/2022/Aug/29/2003066362/-1/-1/0/CTR_KUBERNETES_HARDENING_GUIDANCE_1.2_20220829.PDF',
        summary: 'NSA/CISA joint guidance on Kubernetes hardening. Covers pod security, network separation, authentication, audit logging, and supply chain security.',
        configExamples: [
          {
            title: 'ImagePolicyWebhook - Admission Controller',
            language: 'yaml',
            code: `apiVersion: apiserver.config.k8s.io/v1
kind: AdmissionConfiguration
plugins:
- name: ImagePolicyWebhook
  configuration:
    imagePolicy:
      kubeConfigFile: /etc/kubernetes/admission/config.yaml
      allowTTL: 50
      denyTTL: 50
      retryBackoff: 500
      defaultAllow: false`,
            source: 'NSA/CISA Kubernetes Hardening Guide v1.2 - Supply Chain',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Boundary Defense (CC6.6)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.6: "The entity implements logical access security measures to protect against threats from sources outside its system boundaries." Boundary Defense unifies digital controls by securing network perimeters with encryption, firewalls, and segmentation. Kubernetes Network Policies and service mesh implementations directly support CC6.6 requirements for restricting and monitoring traffic between trusted and untrusted connections. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.22 - Segregation of Networks',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.22: "Groups of information services, users and information systems shall be segregated in networks." Control 8.22 enables organisations to segregate their computing networks into sub-networks based on the level of sensitivity and criticality and restrict the flow of traffic between these different sub-networks. Kubernetes namespaces and NetworkPolicies implement network segregation aligned with ISO 27001 requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Infrastructure & Virtualization Security (IVS)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IVS-06: "Network environments and virtual instances shall be designed and configured to restrict and monitor traffic between trusted and untrusted connections." CCM IVS-08: "Production and non-production environments shall be separated to prevent unauthorized access or changes to information assets." CCM IVS-09: "Multi-tenant applications and infrastructure shall be designed such that provider and customer user access is appropriately segmented from other tenant users." Kubernetes implements these CCM controls through namespaces, NetworkPolicies, and RBAC. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Check pod security context settings',
        command: "kubectl get pods -A -o jsonpath='{range .items[*]}{.metadata.namespace}/{.metadata.name}: {.spec.securityContext}\\n{end}'",
        type: 'cli',
      },
      {
        description: 'List all cluster role bindings',
        command: 'kubectl get clusterrolebindings -o wide',
        type: 'cli',
      },
      {
        description: 'Find privileged containers',
        command: "kubectl get pods -A -o json | jq '.items[] | select(.spec.containers[].securityContext.privileged==true) | .metadata.name'",
        type: 'cli',
      },
      {
        description: 'Audit API server configuration flags',
        command: 'kubectl get pods -n kube-system kube-apiserver-* -o yaml | grep -A 50 "command:"',
        type: 'cli',
      },
      {
        description: 'Check network policies in all namespaces',
        command: 'kubectl get networkpolicies -A',
        type: 'cli',
      },
      {
        description: 'List secrets (names only) in all namespaces',
        command: 'kubectl get secrets -A --no-headers | awk \'{print $1, $2}\'',
        type: 'cli',
      },
      {
        description: 'Check for pods without resource limits',
        command: "kubectl get pods -A -o json | jq '.items[] | select(.spec.containers[].resources.limits == null) | {namespace: .metadata.namespace, name: .metadata.name}'",
        type: 'cli',
      },
      {
        description: 'Verify RBAC is enabled on API server',
        command: 'kubectl api-versions | grep rbac',
        type: 'cli',
      },
      {
        description: 'Find pods running as root',
        command: "kubectl get pods -A -o json | jq -r '.items[] | select(.spec.securityContext.runAsNonRoot != true) | \"\\(.metadata.namespace)/\\(.metadata.name)\"'",
        type: 'cli',
      },
      {
        description: 'Check for hostNetwork/hostPID pods',
        command: "kubectl get pods -A -o json | jq '.items[] | select(.spec.hostNetwork==true or .spec.hostPID==true) | {ns:.metadata.namespace, name:.metadata.name}'",
        type: 'cli',
      },
      {
        description: 'List service accounts with secrets',
        command: "kubectl get serviceaccounts -A -o json | jq '.items[] | select(.secrets != null) | {ns:.metadata.namespace, name:.metadata.name}'",
        type: 'cli',
      },
      {
        description: 'Audit cluster-admin bindings',
        command: 'kubectl get clusterrolebindings -o json | jq \'.items[] | select(.roleRef.name=="cluster-admin") | {name:.metadata.name, subjects:.subjects}\'',
        type: 'cli',
      },
      {
        description: 'Check pod security admission labels',
        command: "kubectl get namespaces -o json | jq '.items[] | {name:.metadata.name, pss:.metadata.labels | with_entries(select(.key | startswith(\"pod-security\")))}'",
        type: 'cli',
      },
      {
        description: 'Run CIS Kubernetes Benchmark with kube-bench',
        command: 'kube-bench run --targets=master,node,etcd,policies',
        type: 'cli',
      },
      {
        description: 'Run kube-bench as a Kubernetes Job',
        command: 'kubectl apply -f https://raw.githubusercontent.com/aquasecurity/kube-bench/main/job.yaml && kubectl logs -l app=kube-bench -n default',
        type: 'cli',
      },
      {
        description: 'Scan cluster with Kubescape for NSA/CISA hardening',
        command: 'kubescape scan framework nsa --enable-host-scan',
        type: 'cli',
      },
      {
        description: 'Run Trivy cluster scan for vulnerabilities',
        command: 'trivy k8s --report summary cluster',
        type: 'cli',
      },
      {
        description: 'Check for pods with hostPath mounts',
        command: "kubectl get pods -A -o json | jq '.items[] | select(.spec.volumes[]?.hostPath != null) | {ns:.metadata.namespace, name:.metadata.name, paths:[.spec.volumes[].hostPath.path]}'",
        type: 'cli',
      },
      {
        description: 'Find containers without security context',
        command: "kubectl get pods -A -o json | jq '.items[] | select(.spec.containers[].securityContext == null) | {ns:.metadata.namespace, name:.metadata.name}'",
        type: 'cli',
      },
      {
        description: 'Verify Kyverno policies are ready (SC-16 enforcement)',
        command: "kubectl get clusterpolicies -o custom-columns=NAME:.metadata.name,BACKGROUND:.spec.background,ACTION:.spec.validationFailureAction,READY:.status.ready",
        type: 'cli',
      },
      // SC-16 Verification Commands
      {
        description: 'List pods with data-classification labels (SC-16)',
        command: "kubectl get pods -A -o json | jq '.items[] | select(.metadata.labels[\"data-classification\"] != null) | {namespace:.metadata.namespace, name:.metadata.name, classification:.metadata.labels[\"data-classification\"]}'",
        type: 'cli',
      },
      {
        description: 'List network policies that reference classification labels (SC-16 usage)',
        command: "kubectl get networkpolicies -A -o json | jq '.items[] | select(.spec.podSelector.matchLabels[\"data-classification\"] != null) | {namespace:.metadata.namespace, name:.metadata.name, podSelector:.spec.podSelector}'",
        type: 'cli',
      },
      {
        description: 'List admission policies protecting classification labels (SC-16(2))',
        command: 'kubectl get validatingadmissionpolicies.admissionregistration.k8s.io,validatingadmissionpolicybindings.admissionregistration.k8s.io -A',
        type: 'cli',
      },
      {
        description: 'Verify JWT attribute integrity policies (SC-16(1))',
        command: "kubectl get requestauthentication -A -o yaml | grep -A6 'jwtRules'",
        type: 'cli',
      },
      {
        description: 'Check service mesh certificate bindings (SC-16(3))',
        command: "istioctl proxy-config secret -n {namespace} {pod-name} -o json | jq '.dynamicActiveSecrets[] | .name'",
        type: 'cli',
      },
      {
        description: 'Verify AuthorizationPolicy requires classification claims (SC-16)',
        command: "kubectl get authorizationpolicy -A -o yaml | grep -E 'request.auth.claims|data_classification'",
        type: 'cli',
      },
      {
        description: 'List Cilium L7 policies enforcing classification headers (SC-16)',
        command: 'kubectl get ciliumnetworkpolicy -A',
        type: 'cli',
      },
      {
        description: 'Verify Linkerd meshTLS-secured edges (SC-16(3))',
        command: 'linkerd viz edges deployment -n {namespace}',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['CM-2', 'CM-6', 'CM-7', 'SC-7', 'AC-3', 'AC-6', 'AU-2', 'AU-3', 'AU-12', 'SC-16', 'SC-16(1)', 'SC-16(2)', 'SC-16(3)', 'AC-16'] },
      { frameworkId: 'dod-srg', controlIds: ['SC-16', 'SC-16(1)', 'SC-16(2)', 'SC-16(3)', 'AC-16'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '4.2', '4.6', '4.7', '4.8', '5.4', '16.1', '16.7'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '2.2', '6.4', '10.2'] },
    ],

    relatedTechnologies: ['docker', 'istio', 'aws', 'azure', 'gcp'],
  },

  {
    id: 'docker',
    name: 'Docker',
    category: 'containerized',
    vendor: 'Docker Inc.',
    description: 'Container runtime platform using Linux namespaces, cgroups, and kernel capabilities for application isolation',
    officialUrl: 'https://docs.docker.com/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-190: Application Container Security Guide',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-190/final',
        summary: 'NIST SP 800-190 §4.4.3: "Containers should be run with their root filesystems in read-only mode... and run as a non-root user." §4.4.1: "Organizations should use security tools that can detect when images are run in production that do not meet the organization\'s standards." §3.3: "Container runtimes are susceptible to software vulnerabilities like any other software... an attacker exploiting a runtime vulnerability would potentially be able to access or modify data and workloads on any container on the host."',
        configExamples: [
          {
            title: 'GOOD: Security-Hardened Container (§4.4.3)',
            language: 'bash',
            code: `# NIST SP 800-190 §4.4.3: "Containers should be run with their root
# filesystems in read-only mode... and run as a non-root user."
docker run -d \\
  --name secure-app \\
  --read-only \\
  --user 1000:1000 \\
  --security-opt no-new-privileges:true \\
  --cap-drop ALL \\
  --cap-add NET_BIND_SERVICE \\
  --tmpfs /tmp:rw,noexec,nosuid \\
  myapp:v1.2.3`,
            source: 'NIST SP 800-190 §4.4.3 - Insecure Runtime Configurations',
          },
          {
            title: 'BAD: Privileged Container (AVOID)',
            comparisonTitle: 'Container Privilege Level',
            language: 'bash',
            code: `# BAD: Privileged container - grants full host access
# NIST SP 800-190 §3.3: "An attacker exploiting a runtime vulnerability
# would potentially be able to access or modify data on any container."
docker run -d \\
  --name insecure-app \\
  --privileged \\                     # INSECURE: Full host access
  --user root \\                      # INSECURE: Running as root
  --cap-add SYS_ADMIN \\              # INSECURE: Excessive capabilities
  myapp:latest                        # INSECURE: Mutable tag

# NEVER use --privileged in production. Use specific capabilities instead.`,
            source: 'NIST SP 800-190 §4.4 - Container Runtime Configuration',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Docker Benchmark',
        url: 'https://www.cisecurity.org/benchmark/docker',
        summary: 'Security configuration baseline for Docker deployments. Covers host configuration, daemon settings, container runtime, images, and Docker Swarm.',
        configExamples: [
          {
            title: 'GOOD: Docker Daemon Secure Configuration',
            language: 'json',
            code: `// /etc/docker/daemon.json - CIS Docker Benchmark recommended settings
{
  "icc": false,                           // CIS 2.1: Disable inter-container communication
  "userns-remap": "default",              // CIS 2.8: Enable user namespace remapping
  "no-new-privileges": true,              // CIS 2.17: Prevent privilege escalation
  "live-restore": true,                   // CIS 2.14: Keep containers on daemon downtime
  "userland-proxy": false,                // CIS 2.15: Use iptables directly
  "log-driver": "json-file",              // CIS 2.12: Configure logging
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  },
  "storage-driver": "overlay2",           // CIS 2.5: Use secure storage driver
  "default-ulimits": {
    "nofile": { "Hard": 64000, "Soft": 64000 }
  }
}`,
            source: 'CIS Docker Benchmark v1.6.0 - Section 2',
          },
          {
            title: 'BAD: Insecure Daemon Configuration (AVOID)',
            comparisonTitle: 'Daemon Security Settings',
            language: 'json',
            code: `// BAD: Insecure Docker daemon settings - DO NOT USE
{
  "icc": true,                           // BAD: Allows container-to-container attacks
  "userns-remap": "",                    // BAD: No user namespace isolation
  "iptables": false,                     // BAD: Disables network isolation
  "tls": false,                          // BAD: No TLS for remote API
  "hosts": ["tcp://0.0.0.0:2375"]        // CRITICAL: Unauthenticated remote access
}
// WARNING: tcp://0.0.0.0:2375 exposes Docker API without authentication
// This is a common attack vector for cryptomining malware`,
            source: 'CIS Docker Benchmark v1.6.0 - Section 2 Violations',
          },
          {
            title: 'GOOD: Seccomp Profile for Container',
            language: 'json',
            code: `// Custom seccomp profile restricting syscalls
// CIS 5.21: "Apply a seccomp profile to containers"
{
  "defaultAction": "SCMP_ACT_ERRNO",
  "architectures": ["SCMP_ARCH_X86_64"],
  "syscalls": [
    {
      "names": ["read", "write", "open", "close", "stat", "fstat",
                "lstat", "poll", "lseek", "mmap", "mprotect", "munmap",
                "brk", "rt_sigaction", "rt_sigprocmask", "ioctl", "access",
                "pipe", "select", "sched_yield", "dup", "dup2", "nanosleep",
                "getpid", "socket", "connect", "accept", "sendto", "recvfrom",
                "bind", "listen", "getsockname", "getpeername", "socketpair",
                "clone", "fork", "vfork", "execve", "exit", "wait4", "kill",
                "getcwd", "chdir", "rename", "mkdir", "rmdir", "link", "unlink"],
      "action": "SCMP_ACT_ALLOW"
    }
  ]
}
// Usage: docker run --security-opt seccomp=profile.json myapp`,
            source: 'CIS Docker Benchmark v1.6.0 - 5.21',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Docker Security Documentation',
        url: 'https://docs.docker.com/engine/security/',
        summary: 'Official Docker security guidance covering kernel namespaces, control groups, daemon attack surface, Linux capabilities, and content trust.',
        configExamples: [
          {
            title: 'GOOD: Rootless Docker Configuration',
            language: 'bash',
            code: `# Docker Rootless Mode - eliminates root privilege requirement
# "Rootless mode executes the Docker daemon and containers inside
# a user namespace. This is very useful to mitigate potential
# container-breakout vulnerabilities."

# Install rootless Docker
dockerd-rootless-setuptool.sh install

# Set environment variables
export PATH=/home/\$USER/bin:\$PATH
export DOCKER_HOST=unix:///run/user/\$(id -u)/docker.sock

# Verify rootless mode is active
docker info | grep -i rootless
# Output: rootless: true

# Run container (automatically uses user namespaces)
docker run -d --name app myapp:v1`,
            source: 'Docker Rootless Mode Documentation',
          },
          {
            title: 'GOOD: Docker Content Trust (Image Signing)',
            language: 'bash',
            code: `# Enable Docker Content Trust for image verification
# "When DCT is enabled, images must be signed by a trusted
# publisher before they can be pulled or run."
export DOCKER_CONTENT_TRUST=1

# Sign and push an image
docker trust sign myregistry/myapp:v1.0.0

# View image signatures
docker trust inspect --pretty myregistry/myapp:v1.0.0

# Verify only signed images can be pulled
docker pull myregistry/myapp:latest
# Error: remote trust data does not exist (unsigned image blocked)`,
            source: 'Docker Content Trust Documentation',
          },
          {
            title: 'GOOD: Capability Dropping Best Practice',
            language: 'bash',
            code: `# Linux Capabilities - principle of least privilege
# "By default, Docker drops all capabilities except those needed"
# but you should explicitly drop ALL and add only what's required.

# View default container capabilities
docker run --rm alpine sh -c 'cat /proc/1/status | grep Cap'

# Run with minimal capabilities (recommended)
docker run -d \\
  --cap-drop ALL \\
  --cap-add CHOWN \\
  --cap-add SETGID \\
  --cap-add SETUID \\
  --cap-add NET_BIND_SERVICE \\
  nginx:alpine

# Common capabilities and their uses:
# NET_BIND_SERVICE - Bind to ports below 1024
# CHOWN            - Change file ownership
# SETGID/SETUID    - Change process GID/UID
# DAC_OVERRIDE     - Bypass file permission checks (AVOID)
# SYS_ADMIN        - Many admin operations (AVOID - too broad)`,
            source: 'Docker Linux Capabilities Documentation',
          },
          {
            title: 'BAD vs GOOD: Network Isolation',
            comparisonTitle: 'Network Isolation',
            language: 'bash',
            code: `# BAD: Container with host network (no isolation)
docker run -d \\
  --network host \\      # INSECURE: Shares host network namespace
  --name exposed-app \\
  myapp:latest

# GOOD: Container with isolated bridge network
docker network create --driver bridge \\
  --subnet=172.18.0.0/16 \\
  --opt com.docker.network.bridge.enable_icc=false \\
  isolated-net

docker run -d \\
  --network isolated-net \\
  --publish 8080:80 \\   # Only expose required ports
  --name secure-app \\
  myapp:latest

# GOOD: Disable inter-container communication
# In daemon.json: "icc": false`,
            source: 'Docker Network Security Best Practices',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Container Security (CC6.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets." Docker security configurations including user namespaces, capabilities, and seccomp profiles implement logical access controls required for SOC 2 compliance. Source: AICPA Trust Services Criteria.',
      },
    ],

    commands: [
      {
        description: 'List all containers with their security options',
        command: "docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'",
        type: 'cli',
      },
      {
        description: 'Inspect container security settings',
        command: "docker inspect --format '{{json .HostConfig.SecurityOpt}}' <container>",
        type: 'cli',
      },
      {
        description: 'Check if containers running as root',
        command: "docker ps -q | xargs -I {} docker exec {} id",
        type: 'cli',
      },
      {
        description: 'List container capabilities',
        command: "docker inspect --format '{{.HostConfig.CapAdd}} {{.HostConfig.CapDrop}}' <container>",
        type: 'cli',
      },
      {
        description: 'Check for privileged containers',
        command: "docker ps -q | xargs docker inspect --format '{{.Name}}: Privileged={{.HostConfig.Privileged}}'",
        type: 'cli',
      },
      {
        description: 'Scan image for vulnerabilities with Trivy',
        command: 'trivy image --severity HIGH,CRITICAL myimage:tag',
        type: 'cli',
      },
      {
        description: 'Run Docker Bench Security audit',
        command: 'docker run --rm --net host --pid host --userns host --cap-add audit_control -v /var/lib:/var/lib -v /var/run/docker.sock:/var/run/docker.sock -v /etc:/etc:ro docker/docker-bench-security',
        type: 'cli',
      },
      {
        description: 'Check Docker daemon configuration',
        command: 'docker system info --format "{{json .SecurityOptions}}"',
        type: 'cli',
      },
      {
        description: 'Verify content trust is enabled',
        command: 'echo $DOCKER_CONTENT_TRUST',
        type: 'cli',
      },
      {
        description: 'List images with their digests for verification',
        command: 'docker images --digests --format "{{.Repository}}:{{.Tag}} {{.Digest}}"',
        type: 'cli',
      },
      {
        description: 'Check for containers with host mounts',
        command: "docker ps -q | xargs docker inspect --format '{{.Name}}: {{range .Mounts}}{{if eq .Type \"bind\"}}{{.Source}}->{{.Destination}} {{end}}{{end}}'",
        type: 'cli',
      },
      {
        description: 'Audit container resource limits',
        command: "docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}'",
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['CM-2', 'CM-6', 'CM-7', 'SC-7', 'AC-3', 'AC-6', 'SI-3'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '4.2', '4.6', '4.7', '16.1', '16.7'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['2.2', '6.4', '6.5', '11.5'] },
    ],

    relatedTechnologies: ['kubernetes', 'istio', 'aws', 'azure', 'gcp'],
  },

  {
    id: 'aws-lambda',
    name: 'AWS Lambda',
    category: 'containerized',
    vendor: 'Amazon Web Services, Inc.',
    description: 'Serverless event-driven compute service for running code without managing servers',
    officialUrl: 'https://docs.aws.amazon.com/lambda/latest/dg/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'AWS Lambda Best Practices',
        url: 'https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html',
        summary: 'AWS recommends least-privilege IAM permissions for Lambda execution roles and provides operational guidance for secure deployments, monitoring, and concurrency controls.',
      },
      {
        type: 'vendor',
        title: 'Managing Permissions in AWS Lambda',
        url: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-permissions.html',
        summary: 'Explains the Lambda execution role, resource-based policies, and how to control which services and principals can invoke functions.',
      },
    ],

    commands: [
      {
        description: 'List Lambda functions',
        command: 'aws lambda list-functions',
        type: 'cli',
      },
      {
        description: 'Get function configuration (timeouts, memory, tracing)',
        command: 'aws lambda get-function-configuration --function-name FUNCTION_NAME',
        type: 'cli',
      },
      {
        description: 'Inspect function resource-based policy',
        command: 'aws lambda get-policy --function-name FUNCTION_NAME',
        type: 'cli',
      },
      {
        description: 'List event source mappings for a function',
        command: 'aws lambda list-event-source-mappings --function-name FUNCTION_NAME',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-3', 'AC-6', 'AU-2', 'AU-6', 'CM-2', 'SC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '4.2', '6.1', '8.2', '12.1'] },
    ],

    relatedTechnologies: ['aws', 'kubernetes', 'docker'],
  },

  {
    id: 'azure-functions',
    name: 'Azure Functions',
    category: 'containerized',
    vendor: 'Microsoft Corporation',
    description: 'Serverless compute platform for event-driven functions built on Azure App Service',
    officialUrl: 'https://learn.microsoft.com/en-us/azure/azure-functions/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Securing Azure Functions',
        url: 'https://learn.microsoft.com/en-us/azure/azure-functions/security-concepts',
        summary: 'Microsoft guidance on securing Azure Functions through App Service hardening, HTTPS enforcement, access keys, authentication, and network isolation. Includes recommendations for logging, monitoring, and layered protection for HTTP endpoints.',
      },
    ],

    commands: [
      {
        description: 'List Function Apps',
        command: 'az functionapp list --query \"[].{name:name,resourceGroup:resourceGroup,location:location}\" -o table',
        type: 'cli',
      },
      {
        description: 'Show Function App configuration (HTTPS, TLS, identity)',
        command: 'az functionapp show --name FUNCTION_APP --resource-group RG --output json',
        type: 'cli',
      },
      {
        description: 'List Function App settings',
        command: 'az functionapp config appsettings list --name FUNCTION_APP --resource-group RG',
        type: 'cli',
      },
      {
        description: 'Check managed identity configuration',
        command: 'az functionapp identity show --name FUNCTION_APP --resource-group RG',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-3', 'AC-6', 'AU-2', 'AU-6', 'SC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '6.1', '8.2', '12.1'] },
    ],

    relatedTechnologies: ['azure', 'kubernetes'],
  },

  {
    id: 'cloud-run',
    name: 'Google Cloud Run',
    category: 'containerized',
    vendor: 'Google Cloud',
    description: 'Serverless container platform for deploying stateless HTTP services',
    officialUrl: 'https://cloud.google.com/run/docs',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Cloud Run Security Design Overview',
        url: 'https://docs.cloud.google.com/run/docs/securing/security',
        summary: 'Cloud Run security guidance covers TLS termination, request handling through Google Front End, sandbox isolation, and infrastructure components that protect workloads and data in transit.',
      },
    ],

    commands: [
      {
        description: 'List Cloud Run services',
        command: 'gcloud run services list --platform managed',
        type: 'cli',
      },
      {
        description: 'Describe Cloud Run service configuration',
        command: 'gcloud run services describe SERVICE --region REGION --format=json',
        type: 'cli',
      },
      {
        description: 'Review IAM policy bindings for a service',
        command: 'gcloud run services get-iam-policy SERVICE --region REGION',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-3', 'AC-6', 'AU-2', 'SC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '6.1', '8.2', '12.1'] },
    ],

    relatedTechnologies: ['gcp', 'kubernetes', 'docker'],
  },

  {
    id: 'istio',
    name: 'Istio',
    category: 'containerized',
    vendor: 'CNCF',
    description: 'Service mesh providing traffic management, security, and observability for Kubernetes',
    officialUrl: 'https://istio.io/latest/docs/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-204: Security Strategies for Microservices-based Application Systems',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204/final',
        summary: 'NIST SP 800-204 §1: "A service mesh is a dedicated infrastructure layer that facilitates service-to-service communication through service discovery, routing and internal load balancing, traffic configuration, encryption, authentication and authorization, metrics, and monitoring." MS-SS-4: "Client to API gateway as well as Service to Service communication should take place after mutual authentication and be encrypted (e.g., using mutual TLS (mTLS) protocol). Frequently interacting services should create keep-alive TLS connections." MS-SS-1: "Authentication to microservices APIs that have access to sensitive data should not be done simply by using API keys. Access to such APIs should require authentication tokens that have either been digitally signed or is verified with an authoritative source."',
        configExamples: [
          {
            title: 'Istio mTLS - Per NIST SP 800-204 MS-SS-4',
            language: 'yaml',
            code: `# NIST SP 800-204 MS-SS-4: "Service to Service communication should
# take place after mutual authentication and be encrypted
# (e.g., using mutual TLS (mTLS) protocol)."
apiVersion: security.istio.io/v1beta1
kind: PeerAuthentication
metadata:
  name: default
  namespace: istio-system
spec:
  mtls:
    mode: STRICT`,
            source: 'NIST SP 800-204 MS-SS-4 - Secure Communication',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-204A: Building Secure Microservices-based Applications',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204a/final',
        summary: 'SM-DR1: "All service-to-service communications within the cluster should be authenticated." SM-DR4: "The credentials used for authentication should be short-lived and frequently rotated." SM-DR6: "All traffic between services should be encrypted using mutual TLS." Istio implements these requirements through PeerAuthentication and AuthorizationPolicy resources.',
        configExamples: [
          {
            title: 'PeerAuthentication - Strict mTLS (SM-DR1, SM-DR6)',
            language: 'yaml',
            code: `# NIST SP 800-204A SM-DR1: "All service-to-service communications
# within the cluster should be authenticated."
# SM-DR6: "All traffic between services should be encrypted using mutual TLS."
apiVersion: security.istio.io/v1beta1
kind: PeerAuthentication
metadata:
  name: default
  namespace: istio-system
spec:
  mtls:
    mode: STRICT`,
            source: 'NIST SP 800-204A SM-DR1, SM-DR6',
          },
          {
            title: 'AuthorizationPolicy - Deny by Default (SM-DR8)',
            language: 'yaml',
            code: `# NIST SP 800-204A SM-DR8: "All traffic should be denied by default
# and explicitly allowed to required services (allowlisting)."
apiVersion: security.istio.io/v1beta1
kind: AuthorizationPolicy
metadata:
  name: deny-all
  namespace: production
spec:
  {}  # Empty spec denies all traffic`,
            source: 'NIST SP 800-204A SM-DR8',
          },
          {
            title: 'MeshConfig - Outbound Traffic Control (SM-DR9)',
            language: 'yaml',
            code: `# NIST SP 800-204A SM-DR9: "The service mesh should be capable of
# disabling communication to any service outside the cluster."
apiVersion: install.istio.io/v1alpha1
kind: IstioOperator
spec:
  meshConfig:
    outboundTrafficPolicy:
      mode: REGISTRY_ONLY  # Only allow registered services`,
            source: 'NIST SP 800-204A SM-DR9',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-204B: Attribute-based Access Control for Microservices',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204b/final',
        summary: 'NIST SP 800-204B §1: "With the disappearance of a network perimeter because of the need to provide ubiquitous access to applications from multiple remote locations using different types of devices, it is necessary to build the concept of zero trust into the application environment." §4.6.6 APE-SR-3: "A default policy should be authored in the system that rejects all requests that are unauthenticated, mandates that service and end-user credentials be present on every request, restricts all communication to services within the application\'s own namespace." ISMC-SR-1: "The signing certificate used by the service mesh\'s CA module should be rooted in the organization\'s existing Public Key Infrastructure (PKI)."',
        configExamples: [
          {
            title: 'RequestAuthentication - End-User JWT (EAUN-SR-1)',
            language: 'yaml',
            code: `# NIST SP 800-204B §4.4.3 EAUN-SR-1: "A request authentication policy
# must, at the minimum, provide instructions for extracting the credential
# from the request and instructions for validating the credential."
apiVersion: security.istio.io/v1beta1
kind: RequestAuthentication
metadata:
  name: jwt-auth
  namespace: production
spec:
  selector:
    matchLabels:
      app: api
  jwtRules:
  - issuer: "https://auth.example.com"
    jwksUri: "https://auth.example.com/.well-known/jwks.json"
    forwardOriginalToken: true`,
            source: 'NIST SP 800-204B §4.4.3 EAUN-SR-1',
          },
          {
            title: 'AuthorizationPolicy - ABAC with Claims (EUAZ-SR-3)',
            language: 'yaml',
            code: `# NIST SP 800-204B §4.5.2 EUAZ-SR-3: "All application traffic should
# carry end user credentials, and there should be a policy in the mesh
# enforcing that credentials are present."
apiVersion: security.istio.io/v1beta1
kind: AuthorizationPolicy
metadata:
  name: require-jwt-claims
  namespace: production
spec:
  selector:
    matchLabels:
      app: backend
  action: ALLOW
  rules:
  - from:
    - source:
        requestPrincipals: ["https://auth.example.com/*"]
    when:
    - key: request.auth.claims[groups]
      values: ["admin", "developers"]`,
            source: 'NIST SP 800-204B §4.5.2 EUAZ-SR-3',
          },
          {
            title: 'AuthorizationPolicy - Service-Level (SAUZ-SR-1)',
            language: 'yaml',
            code: `# NIST SP 800-204B §4.5.1 SAUZ-SR-1: "A policy object describing
# service-to-service access should be in place for all services in the mesh.
# Policies should describe the minimum access required for application
# functionality."
apiVersion: security.istio.io/v1beta1
kind: AuthorizationPolicy
metadata:
  name: backend-authz
  namespace: production
spec:
  selector:
    matchLabels:
      app: backend
  action: ALLOW
  rules:
  - from:
    - source:
        principals: ["cluster.local/ns/production/sa/frontend"]
    to:
    - operation:
        methods: ["GET"]
        paths: ["/info*"]
    - operation:
        methods: ["POST"]
        paths: ["/data"]`,
            source: 'NIST SP 800-204B §4.5.1 SAUZ-SR-1',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Kubernetes Benchmark - Network Policies',
        url: 'https://www.cisecurity.org/benchmark/kubernetes',
        summary: 'While focused on K8s, CIS benchmarks network segmentation that Istio enhances through service mesh policies and mTLS.',
        section: 'Section 5.3',
        configExamples: [
          {
            title: 'AuthorizationPolicy - Allow Specific Service',
            language: 'yaml',
            code: `apiVersion: security.istio.io/v1beta1
kind: AuthorizationPolicy
metadata:
  name: allow-frontend
  namespace: production
spec:
  selector:
    matchLabels:
      app: backend
  action: ALLOW
  rules:
  - from:
    - source:
        principals: ["cluster.local/ns/production/sa/frontend"]
    to:
    - operation:
        methods: ["GET", "POST"]
        paths: ["/api/*"]`,
            source: 'CIS Kubernetes Benchmark - Network Segmentation',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Istio Security Best Practices',
        url: 'https://istio.io/latest/docs/ops/best-practices/security/',
        summary: 'Official security hardening guide covering mTLS configuration, authorization policies, certificate management, and secure gateways.',
        configExamples: [
          {
            title: 'BAD: Permissive mTLS Mode (AVOID)',
            comparisonTitle: 'mTLS Enforcement Mode',
            language: 'yaml',
            code: `# BAD: Permissive mode accepts both mTLS and plaintext traffic
# Per Istio docs: "it also weakens the security stance"
apiVersion: security.istio.io/v1beta1
kind: PeerAuthentication
metadata:
  name: default
  namespace: istio-system
spec:
  mtls:
    mode: PERMISSIVE  # INSECURE - accepts plaintext

# GOOD: Strict mode enforces mTLS for all traffic
# "It is recommended to migrate to strict mode when possible"
apiVersion: security.istio.io/v1beta1
kind: PeerAuthentication
metadata:
  name: default
  namespace: istio-system
spec:
  mtls:
    mode: STRICT  # SECURE - requires mTLS`,
            source: 'Istio Security Best Practices - Mutual TLS',
          },
          {
            title: 'GOOD: Default-Deny Authorization Pattern',
            language: 'yaml',
            code: `# Per Istio docs: "We recommend you define your Istio authorization
# policies following the default-deny pattern to enhance your
# cluster's security posture."
---
# Step 1: Deny all traffic by default
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: allow-nothing
  namespace: production
spec:
  {}  # Empty spec denies all

---
# Step 2: Explicitly allow required traffic
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: allow-frontend-to-backend
  namespace: production
spec:
  selector:
    matchLabels:
      app: backend
  action: ALLOW
  rules:
  - from:
    - source:
        principals: ["cluster.local/ns/production/sa/frontend"]
    to:
    - operation:
        paths: ["/api/*"]`,
            source: 'Istio Security Best Practices - Default-Deny Pattern',
          },
          {
            title: 'BAD: Overly Broad Gateway Hosts (AVOID)',
            comparisonTitle: 'Gateway Host Scope',
            language: 'yaml',
            code: `# BAD: Allows any VirtualService to bind, exposing unexpected domains
# "Avoid overly broad hosts settings in Gateway"
apiVersion: networking.istio.io/v1beta1
kind: Gateway
metadata:
  name: insecure-gateway
spec:
  selector:
    istio: ingressgateway
  servers:
  - port:
      number: 443
      name: https
      protocol: HTTPS
    hosts:
    - "*"  # INSECURE - any domain can bind

# GOOD: Lock down to specific domains/namespaces
apiVersion: networking.istio.io/v1beta1
kind: Gateway
metadata:
  name: secure-gateway
spec:
  selector:
    istio: ingressgateway
  servers:
  - port:
      number: 443
      name: https
      protocol: HTTPS
    tls:
      mode: SIMPLE
      credentialName: tls-secret
    hosts:
    - "api.example.com"           # Specific domain only
    - "default/app.example.com"   # Only default namespace`,
            source: 'Istio Security Best Practices - Gateway Security',
          },
          {
            title: 'GOOD: Path Normalization for Security',
            language: 'yaml',
            code: `# Enable strict path normalization to prevent bypass attacks
# "The safest choice is the strictest normalization option"
apiVersion: install.istio.io/v1alpha1
kind: IstioOperator
spec:
  meshConfig:
    pathNormalization:
      normalization: DECODE_AND_MERGE_SLASHES
    # Options:
    # - NONE: No normalization (risky)
    # - BASE: RFC 3986 normalization (default)
    # - MERGE_SLASHES: Merge duplicate slashes
    # - DECODE_AND_MERGE_SLASHES: Most secure option

# Apply via istioctl:
# istioctl upgrade --set meshConfig.pathNormalization.normalization=DECODE_AND_MERGE_SLASHES`,
            source: 'Istio Security Best Practices - Path Normalization',
          },
          {
            title: 'GOOD: Limit Downstream Connections',
            language: 'yaml',
            code: `# Prevent resource exhaustion attacks (CVE-2020-007)
# "By default, Istio has no limit on downstream connections"
apiVersion: install.istio.io/v1alpha1
kind: IstioOperator
spec:
  meshConfig:
    defaultConfig:
      runtimeValues:
        "overload.global_downstream_max_connections": "100000"`,
            source: 'Istio Security Best Practices - Connection Limits',
          },
          {
            title: 'BAD: No AuthorizationPolicy (Default Allow-All)',
            comparisonTitle: 'Authorization Policy Enforcement',
            language: 'yaml',
            code: `# BAD: Without AuthorizationPolicy, ALL traffic is allowed by default
# Per Istio docs: "If no authorization policies apply to a workload,
# Istio allows all requests to that workload."
apiVersion: v1
kind: Namespace
metadata:
  name: production
  labels:
    istio-injection: enabled
# MISSING: AuthorizationPolicy resources!
# ANY service can call ANY other service - no access control

# Risk: Lateral movement after initial compromise is unrestricted
# Risk: No enforcement of least-privilege between services`,
            source: 'Istio Security Best Practices - Authorization',
          },
          {
            title: 'BAD: ALLOW_ANY Outbound Traffic (AVOID)',
            comparisonTitle: 'Outbound Traffic Policy',
            language: 'yaml',
            code: `# BAD: ALLOW_ANY permits workloads to call any external service
# Per NIST SP 800-204A SM-DR9: "The service mesh should be capable of
# disabling communication to any service outside the cluster."
apiVersion: install.istio.io/v1alpha1
kind: IstioOperator
spec:
  meshConfig:
    outboundTrafficPolicy:
      mode: ALLOW_ANY  # INSECURE - no egress control!

# Risks:
# - Data exfiltration to arbitrary external endpoints
# - C2 communication from compromised workloads
# - Supply chain attacks via malicious dependencies

# GOOD: Use REGISTRY_ONLY to restrict egress
# mode: REGISTRY_ONLY  # Only allow registered ServiceEntries`,
            source: 'NIST SP 800-204A SM-DR9 - Outbound Traffic Control',
          },
          {
            title: 'BAD: No Path Normalization (AVOID)',
            comparisonTitle: 'Path Normalization',
            language: 'yaml',
            code: `# BAD: Without path normalization, authorization can be bypassed
# Attack: /api/admin%2F../public may bypass "/api/admin/*" rule
# Per Istio docs: "The safest choice is the strictest normalization option"
apiVersion: install.istio.io/v1alpha1
kind: IstioOperator
spec:
  meshConfig:
    pathNormalization:
      normalization: NONE  # INSECURE - path traversal attacks possible!

# Common bypass patterns:
# - /path/../secret -> /secret
# - /path%2F..%2Fsecret -> may bypass
# - //path -> /path (double slash)

# GOOD: Use DECODE_AND_MERGE_SLASHES for maximum protection`,
            source: 'Istio Security Best Practices - Path Normalization',
          },
          {
            title: 'BAD: JWT Without Audience Validation (AVOID)',
            comparisonTitle: 'JWT Audience Validation',
            language: 'yaml',
            code: `# BAD: JWT validation without audience check allows token reuse attacks
# Per RFC 7519: "The audience claim identifies the recipients that
# the JWT is intended for."
apiVersion: security.istio.io/v1beta1
kind: RequestAuthentication
metadata:
  name: weak-jwt-auth
  namespace: production
spec:
  selector:
    matchLabels:
      app: api
  jwtRules:
  - issuer: "https://auth.example.com"
    jwksUri: "https://auth.example.com/.well-known/jwks.json"
    # MISSING: audiences field!
    # Token issued for service-A can be replayed to service-B

# GOOD: Always specify expected audience
# jwtRules:
# - issuer: "https://auth.example.com"
#   jwksUri: "https://auth.example.com/.well-known/jwks.json"
#   audiences: ["api.example.com"]  # Validate intended recipient`,
            source: 'Istio Security Best Practices - JWT Validation',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Encryption in Transit (CC6.7)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.7: "The entity restricts the transmission, movement, and removal of information to authorized internal and external users and processes, and protects it during transmission." Istio implements automatic mTLS encryption for all service-to-service communication, directly supporting CC6.7 requirements for protecting data in transit with AES-256 encryption and strong cipher suites. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.24 - Use of Cryptography',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.24: "Rules for the effective use of cryptography, including cryptographic key management, shall be defined and implemented." Istio provides automatic certificate management and key rotation through its control plane, implementing cryptographic controls that secure the confidentiality, integrity, and authenticity of service communications as required by A.8.24. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Identity & Access Management (IAM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IAM-02: "Identify and authenticate all users with a unique ID and manage authentication credentials in accordance with policies." CCM IAM-14: "Access credentials for service accounts shall be short-lived and frequently rotated." Istio implements workload identity through SPIFFE certificates with automatic rotation, directly supporting CCM IAM controls for service authentication. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Check mTLS mode for a namespace',
        command: "istioctl analyze -n {namespace} | grep -i 'mtls\\|tls'",
        type: 'cli',
      },
      {
        description: 'List all PeerAuthentication policies',
        command: 'kubectl get peerauthentication -A',
        type: 'cli',
      },
      {
        description: 'List all AuthorizationPolicies',
        command: 'kubectl get authorizationpolicy -A',
        type: 'cli',
      },
      {
        description: 'Check proxy configuration for a pod',
        command: 'istioctl proxy-config cluster {pod-name}.{namespace}',
        type: 'cli',
      },
      {
        description: 'Verify mTLS between services',
        command: 'istioctl authn tls-check {pod-name}.{namespace}',
        type: 'cli',
      },
      {
        description: 'View secret details for TLS certs',
        command: 'istioctl proxy-config secret {pod-name}.{namespace}',
        type: 'cli',
      },
      {
        description: 'Check Istio security configuration',
        command: 'istioctl analyze --all-namespaces | grep -E "IST0|Warning|Error"',
        type: 'cli',
      },
      {
        description: 'Debug authorization policy decisions',
        command: 'kubectl logs -n istio-system -l app=istiod | grep -i authz',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['SC-8', 'SC-8(1)', 'SC-12', 'SC-13', 'SC-23', 'AC-4'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['3.10', '12.1', '12.6', '13.4'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '4.2'] },
    ],

    relatedTechnologies: ['kubernetes', 'helm'],
  },

  {
    id: 'linkerd',
    name: 'Linkerd',
    category: 'containerized',
    vendor: 'CNCF / Buoyant',
    description: 'Lightweight, security-focused service mesh for Kubernetes with automatic mTLS and minimal configuration',
    officialUrl: 'https://linkerd.io/2/reference/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-204: Security Strategies for Microservices-based Application Systems',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204/final',
        summary: 'NIST SP 800-204 §2.7: "A service mesh is a dedicated infrastructure layer that facilitates service-to-service communication... It provides the capability to declaratively define network behavior, node identity, and traffic flow through policy in an environment of changing network topology." MS-SS-4: "Client to API gateway as well as Service to Service communication should take place after mutual authentication and be encrypted (e.g., using mutual TLS (mTLS) protocol)." MS-SS-3: "Communication between an application service and a service registry should occur through a secure communication protocol such as HTTPS or Transport Layer Security (TLS)."',
        configExamples: [
          {
            title: 'Linkerd mTLS Verification - Per NIST SP 800-204 MS-SS-4',
            language: 'bash',
            code: `# NIST SP 800-204 MS-SS-4: "Service to Service communication should
# take place after mutual authentication and be encrypted."
# Verify mTLS is active on all meshed pods:
linkerd viz edges deployment -n production
# All edges should show "secured" status`,
            source: 'NIST SP 800-204 MS-SS-4 - Secure Communication',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-204A: Building Secure Microservices-based Applications',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204a/final',
        summary: 'SM-DR1: "All service-to-service communications should be authenticated." SM-DR6: "The application service and its associated proxy should only communicate through a loopback channel." SM-DR8: "All traffic should be denied by default and explicitly allowed (allowlisting)." Linkerd implements these via automatic mTLS and Server/ServerAuthorization policies.',
        configExamples: [
          {
            title: 'Server - Default Deny Policy (SM-DR8)',
            language: 'yaml',
            code: `# NIST SP 800-204A SM-DR8: "All traffic should be denied by default
# and explicitly allowed to required services (allowlisting)."
apiVersion: policy.linkerd.io/v1beta1
kind: Server
metadata:
  name: api-server
  namespace: production
spec:
  podSelector:
    matchLabels:
      app: api
  port: http
  proxyProtocol: HTTP/1`,
            source: 'NIST SP 800-204A SM-DR8',
          },
          {
            title: 'ServerAuthorization - Allow Specific Traffic (SM-DR1)',
            language: 'yaml',
            code: `# NIST SP 800-204A SM-DR1: "All service-to-service communications
# within the cluster should be authenticated."
apiVersion: policy.linkerd.io/v1beta1
kind: ServerAuthorization
metadata:
  name: allow-frontend
  namespace: production
spec:
  server:
    name: api-server
  client:
    meshTLS:
      serviceAccounts:
        - name: frontend
          namespace: production`,
            source: 'NIST SP 800-204A SM-DR1',
          },
          {
            title: 'AuthorizationPolicy - HTTP Route Authorization',
            language: 'yaml',
            code: `# NIST SP 800-204A SM-DR7: "The service mesh should provision the
# credentials to application workloads."
apiVersion: policy.linkerd.io/v1alpha1
kind: AuthorizationPolicy
metadata:
  name: allow-reads-from-frontend
  namespace: production
spec:
  targetRef:
    group: policy.linkerd.io
    kind: Server
    name: api-server
  requiredAuthenticationRefs:
    - name: allow-frontend
      kind: ServerAuthorization
      group: policy.linkerd.io`,
            source: 'NIST SP 800-204A SM-DR7',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-204B: Attribute-based Access Control for Microservices',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204b/final',
        summary: 'NIST SP 800-204B §1.1: "A service mesh provides a framework for building a set of operational assurances for an application through its various features... an authenticatable runtime identity for services, the ability to authenticate credentials of individual users of a service, encryption of communication in transit between services." §5.2.1: "The trusted document that carries the identity of the service is an X.509 certificate issued by one of the control plane components of the service mesh after verifying whether the requested identity is valid." SAUN-SR-2: "The service mesh should provide a secure naming service that maps the server identity to the microservice name."',
        configExamples: [
          {
            title: 'Linkerd Installation - HA with Short-Lived Certs (SM-DR13)',
            language: 'bash',
            code: `# NIST SP 800-204A §4.4 SM-DR13: "The lifetime of a microservice's
# identity certificate should be as short as is manageable within the
# infrastructure—preferably on the order of hours."
linkerd install \\
  --identity-issuance-lifetime=24h \\
  --identity-clockskew-allowance=30s \\
  --ha \\
  | kubectl apply -f -`,
            source: 'NIST SP 800-204A §4.4 SM-DR13',
          },
          {
            title: 'Proxy Configuration - Loopback Binding (SM-DR6)',
            language: 'yaml',
            code: `# NIST SP 800-204A §4.1 SM-DR6: "The application service and its
# associated proxy should only communicate through a loopback channel
# (e.g., localhost IP address, UNIX domain socket, etc.)."
apiVersion: v1
kind: Pod
metadata:
  annotations:
    config.linkerd.io/proxy-inbound-bind: 127.0.0.1:4143
spec:
  containers:
  - name: app
    # App listens on localhost, proxy handles external traffic`,
            source: 'NIST SP 800-204A §4.1 SM-DR6',
          },
          {
            title: 'Pod Security - Non-Privileged Proxies (AHLC-SR-1)',
            language: 'yaml',
            code: `# NIST SP 800-204B §4.3 AHLC-SR-1: "Containers and applications should
# not be run as root (thus becoming privileged containers)."
# AHLC-SR-4: "Explicitly prevent privilege escalation for containers."
apiVersion: v1
kind: Pod
metadata:
  name: secure-app
spec:
  securityContext:
    runAsNonRoot: true
    runAsUser: 1000
  containers:
  - name: app
    securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true`,
            source: 'NIST SP 800-204B §4.3 AHLC-SR-1, AHLC-SR-4',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Linkerd Security Best Practices',
        url: 'https://linkerd.io/2/features/automatic-mtls/',
        summary: 'Official security guide covering automatic mTLS, identity, policy enforcement, and secure proxy configuration.',
        configExamples: [
          {
            title: 'Trust Anchor Rotation',
            language: 'bash',
            code: `# Generate new trust anchor certificate
step certificate create root.linkerd.cluster.local ca.crt ca.key \\
  --profile root-ca --no-password --insecure --not-after 8760h

# Generate issuer credentials
step certificate create identity.linkerd.cluster.local issuer.crt issuer.key \\
  --profile intermediate-ca --not-after 8760h --no-password --insecure \\
  --ca ca.crt --ca-key ca.key

# Upgrade Linkerd with new trust anchor
linkerd upgrade \\
  --identity-trust-anchors-file ca.crt \\
  --identity-issuer-certificate-file issuer.crt \\
  --identity-issuer-key-file issuer.key \\
  | kubectl apply -f -`,
            source: 'Linkerd Docs - Certificate Management',
          },
          {
            title: 'Resource Limits for Proxies',
            language: 'yaml',
            code: `apiVersion: v1
kind: Namespace
metadata:
  name: production
  annotations:
    config.linkerd.io/proxy-cpu-limit: "1"
    config.linkerd.io/proxy-cpu-request: "100m"
    config.linkerd.io/proxy-memory-limit: "250Mi"
    config.linkerd.io/proxy-memory-request: "20Mi"`,
            source: 'NIST SP 800-53 SC-6 - Resource Availability',
          },
          {
            title: 'BAD: Default all-unauthenticated Without Policy (AVOID)',
            comparisonTitle: 'Inbound Authentication Policy',
            language: 'yaml',
            code: `# BAD: Linkerd defaults to "all-unauthenticated" - allows ANY traffic
# Per Linkerd docs: "Linkerd does not _require_ mTLS unless
# authorization policies are configured."

# This namespace has no policy - ALL traffic allowed including unmeshed!
apiVersion: v1
kind: Namespace
metadata:
  name: production
  annotations:
    # MISSING: config.linkerd.io/default-inbound-policy: "deny"
    # Result: Anyone can reach pods without authentication

# Without Server/AuthorizationPolicy CRDs:
# - mTLS is available but NOT enforced
# - Unmeshed clients can still connect
# - No identity verification happens
# - Violates NIST SP 800-204A SM-DR8 (default deny)`,
            source: 'Linkerd Docs - Authorization Policy',
          },
          {
            title: 'BAD: Default Install Trust Anchor (Production Risk)',
            comparisonTitle: 'Trust Anchor Lifecycle',
            language: 'bash',
            code: `# BAD: Default linkerd install creates 365-day trust anchor
# Per Linkerd docs: "The trust anchor generated by the default
# linkerd install CLI command expires after 365 days."

# DANGEROUS: Using default install in production
linkerd install | kubectl apply -f -

# Problems:
# 1. Trust anchor expires in 1 year with NO WARNING
# 2. Manual rotation is "non-trivial task" per Linkerd docs
# 3. Multi-cluster setups CANNOT work with default anchors
# 4. Expiration causes total mesh communication failure

# WARNING: Check your certificate expiration:
linkerd check --proxy
# "If issuer cert is expired: mesh will fail silently"`,
            source: 'Linkerd Docs - Operational Concerns',
          },
          {
            title: 'BAD: Skipped Ports Bypass Security (AVOID)',
            comparisonTitle: 'Skip Port Configuration',
            language: 'yaml',
            code: `# BAD: Skip ports bypass proxy entirely - no mTLS, no policy
apiVersion: v1
kind: Pod
metadata:
  name: database
  annotations:
    # DANGEROUS: These ports have NO mesh protection
    config.linkerd.io/skip-inbound-ports: "5432"
    config.linkerd.io/skip-outbound-ports: "5432"
spec:
  containers:
  - name: postgres
    ports:
    - containerPort: 5432  # Completely unprotected!

# Result:
# - Database traffic is unencrypted
# - No mTLS authentication
# - No authorization policy enforcement
# - Violates NIST SP 800-204 MS-SS-4 (encrypted communication)`,
            source: 'Linkerd Docs - Protocol Detection',
          },
          {
            title: 'GOOD: Production-Ready Secure Installation',
            comparisonTitle: 'Production-Ready Secure Installation',
            language: 'bash',
            code: `# GOOD: Proper production Linkerd installation with long-lived certs

# 1. Generate trust anchor (10 years)
step certificate create root.linkerd.cluster.local ca.crt ca.key \\
  --profile root-ca --no-password --insecure --not-after 87600h

# 2. Generate issuer certificate (1 year, auto-rotate with cert-manager)
step certificate create identity.linkerd.cluster.local issuer.crt issuer.key \\
  --profile intermediate-ca --not-after 8760h --no-password --insecure \\
  --ca ca.crt --ca-key ca.key

# 3. Install with HA mode (required for policy enforcement)
# Per Linkerd docs: "If policy is a strict requirement, you should pair
# the usage of these features with HA mode"
linkerd install \\
  --identity-trust-anchors-file ca.crt \\
  --identity-issuer-certificate-file issuer.crt \\
  --identity-issuer-key-file issuer.key \\
  --identity-issuance-lifetime=24h \\
  --ha \\
  | kubectl apply -f -

# 4. Set cluster-wide default deny
kubectl annotate ns --all \\
  config.linkerd.io/default-inbound-policy=cluster-authenticated`,
            source: 'Linkerd Docs - Production Deployment',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Encryption in Transit (CC6.7)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.7: "The entity restricts the transmission, movement, and removal of information to authorized internal and external users and processes, and protects it during transmission." Linkerd implements automatic mTLS encryption for all service-to-service communication with its lightweight Rust-based proxies, directly supporting CC6.7 requirements for protecting data in transit. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.24 - Use of Cryptography',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.24: "Rules for the effective use of cryptography, including cryptographic key management, shall be defined and implemented." Linkerd provides automatic certificate management and rotation through its identity component with short-lived certificates (24-hour default), implementing cryptographic controls that secure service communications as required by A.8.24. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Identity & Access Management (IAM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IAM-02: "Identify and authenticate all users with a unique ID and manage authentication credentials in accordance with policies." CCM IAM-14: "Access credentials for service accounts shall be short-lived and frequently rotated." Linkerd implements workload identity through SPIFFE-compliant certificates with automatic 24-hour rotation, directly supporting CCM IAM controls for service authentication and credential lifecycle management. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Check Linkerd installation health',
        command: 'linkerd check',
        type: 'cli',
      },
      {
        description: 'Verify mTLS status for pods',
        command: 'linkerd viz edges deployment -n {namespace}',
        type: 'cli',
      },
      {
        description: 'Check proxy diagnostics',
        command: 'linkerd diagnostics proxy-metrics -n {namespace} {pod-name}',
        type: 'cli',
      },
      {
        description: 'View authorization policies',
        command: 'kubectl get serverauthorizations -A',
        type: 'cli',
      },
      {
        description: 'Check traffic statistics',
        command: 'linkerd viz stat deploy -n {namespace}',
        type: 'cli',
      },
      {
        description: 'Inspect identity certificates',
        command: 'linkerd identity -n {namespace} {pod-name}',
        type: 'cli',
      },
      {
        description: 'Check policy enforcement status',
        command: 'kubectl get servers,serverauthorizations -n {namespace}',
        type: 'cli',
      },
      {
        description: 'View proxy configuration',
        command: 'linkerd diagnostics endpoints {service}.{namespace}.svc.cluster.local:port',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['SC-8', 'SC-8(1)', 'SC-12', 'SC-13', 'SC-23', 'AC-3', 'AC-4', 'AC-6', 'IA-2', 'IA-5', 'AU-2', 'AU-3', 'SI-4'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['3.10', '4.1', '12.1', '12.6', '13.4', '16.1'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '4.2', '8.3'] },
    ],

    relatedTechnologies: ['kubernetes', 'istio', 'helm'],
  },

  {
    id: 'consul-connect',
    name: 'Consul Connect',
    category: 'containerized',
    vendor: 'HashiCorp',
    description: 'Service mesh with built-in service discovery, configuration management, and mTLS for multi-platform environments',
    officialUrl: 'https://developer.hashicorp.com/consul/docs/connect',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-204: Security Strategies for Microservices-based Application Systems',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204/final',
        summary: 'NIST SP 800-204 §2.7: "Service meshes create a small proxy server instance for each service within a microservices application. This specialized proxy is sometimes called a \'sidecar proxy\'. The sidecar proxy forms the data plane, while the runtime operations needed for enforcing security are enabled by injecting policies into the sidecar proxy from the control plane." MS-SS-3: "Service registry capabilities should be provided through servers that are either dedicated or part of a service mesh architecture. Service registry should have validation checks to ensure that only legitimate services are performing the registration." MS-SS-4: "Service to Service communication should take place after mutual authentication and be encrypted."',
        configExamples: [
          {
            title: 'Consul Connect Intentions - Per NIST SP 800-204 MS-SS-4',
            language: 'hcl',
            code: `# NIST SP 800-204 MS-SS-4: "Service to Service communication should
# take place after mutual authentication and be encrypted."
Kind = "service-intentions"
Name = "backend"
Sources = [
  {
    Name   = "frontend"
    Action = "allow"
  },
  {
    Name   = "*"
    Action = "deny"  # Default deny all other services
  }
]`,
            source: 'NIST SP 800-204 MS-SS-4 - Secure Communication',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-204A: Building Secure Microservices-based Applications',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204a/final',
        summary: 'SM-DR8: "All traffic should be denied by default and explicitly allowed to required services (allowlisting)." SM-DR1: "All service-to-service communications should be authenticated." Consul implements these via ACL default-deny and Connect mTLS.',
        configExamples: [
          {
            title: 'ACL Configuration - Default Deny (SM-DR8)',
            language: 'hcl',
            code: `# NIST SP 800-204A SM-DR8: "All traffic should be denied by default
# and explicitly allowed to required services (allowlisting)."
acl = {
  enabled        = true
  default_policy = "deny"
  down_policy    = "extend-cache"

  tokens = {
    agent   = "agent-token-here"
    default = "default-token-here"
  }
}`,
            source: 'NIST SP 800-204A SM-DR8',
          },
          {
            title: 'TLS Configuration - Full Verification (SM-DR1, SM-DR6)',
            language: 'hcl',
            code: `# NIST SP 800-204A SM-DR1: "All service-to-service communications
# within the cluster should be authenticated."
# SM-DR6: "All traffic should be encrypted using mutual TLS."
tls = {
  defaults = {
    verify_incoming = true
    verify_outgoing = true
    ca_file         = "/etc/consul.d/ca.pem"
    cert_file       = "/etc/consul.d/server.pem"
    key_file        = "/etc/consul.d/server-key.pem"
  }

  internal_rpc = {
    verify_server_hostname = true
  }
}`,
            source: 'NIST SP 800-204A SM-DR1, SM-DR6',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-204B: Attribute-based Access Control for Microservices',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-204b/final',
        summary: 'NIST SP 800-204B §3: "ABAC is defined as an access control method where subject requests to perform operations on objects are granted or denied based on assigned attributes of the subject, assigned attributes of the object, (optionally) environmental conditions, and a set of policies." §4.2 ISMC-SR-1: "If certificate-based authentication is used for authenticating service calls, the signing certificate used by the service mesh\'s CA module should be rooted in the organization\'s existing Public Key Infrastructure (PKI) to allow for auditability, rotation, and revocation." §4.5.2 EUAZ-SR-2: "The sidecar should generate logs for every service request to ensure that authentication and authorization policies are enforced."',
        configExamples: [
          {
            title: 'Gossip Encryption (ISMC-SR-2)',
            language: 'hcl',
            code: `# NIST SP 800-204B §4.2 ISMC-SR-2: "Communication between the service
# mesh control plane and the application orchestration and resource
# management platform's configuration server must be authenticated
# and authorized."
# Generate key: consul keygen
encrypt = "pUqJrVyVRj5jsiYEkM/tFQYfWyJIv4s3XkvDwy7Cu5s="

encrypt_verify_incoming = true
encrypt_verify_outgoing = true`,
            source: 'NIST SP 800-204B §4.2 ISMC-SR-2',
          },
          {
            title: 'Connect CA Configuration (ISMC-SR-1)',
            language: 'hcl',
            code: `# NIST SP 800-204B §4.2 ISMC-SR-1: "The signing certificate used by
# the service mesh's CA module should be rooted in the organization's
# existing Public Key Infrastructure (PKI) to allow for auditability,
# rotation, and revocation."
connect = {
  enabled = true

  ca_provider = "vault"  # Enterprise PKI integration

  ca_config = {
    address             = "https://vault.example.com:8200"
    token               = "vault-token"
    root_pki_path       = "connect-root"
    intermediate_pki_path = "connect-intermediate"
    leaf_cert_ttl       = "72h"      # Short-lived certificates
    rotation_period     = "2160h"    # Regular rotation
    private_key_type    = "ec"
    private_key_bits    = 256
  }
}`,
            source: 'NIST SP 800-204B §4.2 ISMC-SR-1',
          },
          {
            title: 'Audit Logging (EUAZ-SR-2)',
            language: 'hcl',
            code: `# NIST SP 800-204B §4.5.2 EUAZ-SR-2: "The sidecar should generate logs
# for every service request to ensure that authentication and authorization
# policies are enforced and relay telemetry data for the generation of
# metrics to ensure no degradation of service that will impact availability."
audit = {
  enabled = true
  sink "audit_log" {
    type   = "file"
    format = "json"
    path   = "/var/log/consul/audit.json"
    delivery_guarantee = "best-effort"
    rotate_duration    = "24h"
    rotate_max_files   = 15
    rotate_bytes       = 52428800
  }
}`,
            source: 'NIST SP 800-204B §4.5.2 EUAZ-SR-2',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'HashiCorp Consul Security Model',
        url: 'https://developer.hashicorp.com/consul/docs/secure',
        summary: 'Official security guide covering ACLs, TLS, gossip encryption, and intentions for service-to-service authorization.',
        configExamples: [
          {
            title: 'BAD: Consul Without Security (AVOID)',
            comparisonTitle: 'Consul Security Controls',
            language: 'hcl',
            code: `# BAD: Consul agent without security features
# Per docs: "Consul is not secure by default"
# This exposes: API, catalog, K/V store, service discovery
datacenter = "dc1"
data_dir   = "/opt/consul"

# Missing: ACLs, TLS, Gossip encryption
# Any node can join the cluster
# All data transmitted in plaintext
# No authentication required for API access`,
            source: 'Consul Security Model - Anti-patterns',
          },
          {
            title: 'GOOD: Consul with Full Security Stack',
            comparisonTitle: 'Consul with Full Security Stack',
            language: 'hcl',
            code: `# GOOD: Secure Consul agent configuration
datacenter = "dc1"
data_dir   = "/opt/consul"

# Gossip encryption for cluster membership
encrypt = "pUqJrVyVRj5jsiYEkM/tFQYfWyJIv4s3XkvDwy7Cu5s="
encrypt_verify_incoming = true
encrypt_verify_outgoing = true

# mTLS for RPC and HTTP API
tls {
  defaults {
    ca_file         = "/etc/consul.d/ca.pem"
    cert_file       = "/etc/consul.d/server.pem"
    key_file        = "/etc/consul.d/server-key.pem"
    verify_incoming = true
    verify_outgoing = true
  }
}

# ACL system enabled
acl {
  enabled                  = true
  default_policy           = "deny"
  enable_token_persistence = true
}

# Bind to localhost only (security best practice)
client_addr = "127.0.0.1"`,
            source: 'Consul Security Model - Full Configuration',
          },
          {
            title: 'BAD: Enable Script Checks (Security Risk)',
            comparisonTitle: 'Health Check Execution Mode',
            language: 'hcl',
            code: `# BAD: enable_script_checks introduces RCE vulnerability
# Per Consul docs: "may introduce a remote execution vulnerability
# that is known to be targeted by malware"
enable_script_checks = true  # INSECURE - allows arbitrary code execution

# GOOD: Use local script checks instead (if scripts needed)
enable_local_script_checks = true  # Scripts only from local config files

# BETTER: Use HTTP/TCP/gRPC checks instead of scripts
# They don't execute arbitrary code`,
            source: 'Consul Security Best Practices - Script Checks',
          },
          {
            title: 'Service Intention - Deny by Default',
            language: 'hcl',
            code: `Kind = "service-intentions"
Name = "*"
Sources = [
  {
    Name   = "*"
    Action = "deny"
  }
]`,
            source: 'Consul Security Model - Default Deny',
          },
          {
            title: 'Service Intention - Allow Specific',
            language: 'hcl',
            code: `Kind = "service-intentions"
Name = "backend"
Sources = [
  {
    Name   = "frontend"
    Action = "allow"
  },
  {
    Name   = "monitoring"
    Action = "allow"
    Permissions = [
      {
        Action = "allow"
        HTTP {
          PathPrefix = "/health"
          Methods    = ["GET"]
        }
      }
    ]
  }
]`,
            source: 'Consul Security Model - Service Authorization',
          },
          {
            title: 'Proxy Configuration - Security Settings',
            language: 'hcl',
            code: `service {
  name = "api"
  port = 8080

  connect {
    sidecar_service {
      proxy {
        local_service_address = "127.0.0.1"

        config {
          protocol = "http"
        }

        upstreams = [
          {
            destination_name = "database"
            local_bind_port  = 5432
          }
        ]
      }
    }
  }
}`,
            source: 'Consul Security Model - Proxy Security',
          },
        ],
      },
      {
        type: 'cisa',
        title: 'CISA Zero Trust Maturity Model',
        url: 'https://www.cisa.gov/zero-trust-maturity-model',
        summary: 'Federal guidance on implementing zero trust. Consul intentions and ACLs align with zero trust principles for service-to-service communication.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Encryption in Transit (CC6.7)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.7: "The entity restricts the transmission, movement, and removal of information to authorized internal and external users and processes, and protects it during transmission." Consul Connect implements automatic mTLS encryption through service mesh proxies, directly supporting CC6.7 requirements for protecting data in transit between services. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.24 - Use of Cryptography',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.24: "Rules for the effective use of cryptography, including cryptographic key management, shall be defined and implemented." Consul Connect provides built-in certificate authority with automatic certificate rotation, implementing cryptographic controls that secure the confidentiality, integrity, and authenticity of service communications as required by A.8.24. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Identity & Access Management (IAM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IAM-02: "Identify and authenticate all users with a unique ID and manage authentication credentials in accordance with policies." CCM IAM-14: "Access credentials for service accounts shall be short-lived and frequently rotated." Consul Connect implements service identity through SPIFFE certificates with automatic rotation via its built-in CA, directly supporting CCM IAM controls for service authentication. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Check ACL policies',
        command: 'consul acl policy list',
        type: 'cli',
      },
      {
        description: 'List service intentions',
        command: 'consul intention list',
        type: 'cli',
      },
      {
        description: 'Check Connect CA configuration',
        command: 'consul connect ca get-config',
        type: 'cli',
      },
      {
        description: 'Verify gossip encryption status',
        command: 'consul members -detailed | grep -i encrypt',
        type: 'cli',
      },
      {
        description: 'Inspect service proxy configuration',
        command: 'consul connect proxy -sidecar-for {service-name} -show-config',
        type: 'cli',
      },
      {
        description: 'Check TLS certificate info',
        command: 'consul tls cert info -cert-file /path/to/cert.pem',
        type: 'cli',
      },
      {
        description: 'Verify service mesh health',
        command: 'consul connect expose -service {service-name} -check',
        type: 'cli',
      },
      {
        description: 'List registered services with Connect',
        command: "consul catalog services -tags | grep 'connect'",
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['SC-8', 'SC-8(1)', 'SC-12', 'SC-13', 'SC-23', 'AC-3', 'AC-4', 'AC-17', 'IA-2', 'IA-5', 'AU-2', 'AU-3', 'AU-12', 'CM-6', 'CM-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['3.10', '4.1', '4.2', '12.1', '12.6', '13.4', '16.1', '16.7'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '4.2', '7.2', '8.3'] },
    ],

    relatedTechnologies: ['kubernetes', 'vault', 'terraform'],
  },

  // ============================================
  // Security Tools
  // ============================================
  {
    id: 'splunk',
    name: 'Splunk',
    category: 'security-tools',
    vendor: 'Cisco',
    description: 'Security information and event management (SIEM) platform for log analysis and monitoring',
    officialUrl: 'https://docs.splunk.com/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-92: Guide to Computer Security Log Management',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-92/final',
        summary: 'NIST SP 800-92 Executive Summary: "Log management is essential to ensuring that computer security records are stored in sufficient detail for an appropriate period of time. Routine log analysis is beneficial for identifying security incidents, policy violations, fraudulent activity, and operational problems." §2.2: "Routine log reviews and analysis are beneficial for identifying security incidents, policy violations, fraudulent activity, and operational problems shortly after they have occurred." §3.4: "Security information and event management (SIEM) software is a type of centralized logging software that can perform log collection, log analysis, log aggregation and event correlation, log data storage, event monitoring, and reporting capabilities." §4.2: "Organizations should require logging and analyzing the data that is of greatest importance."',
        configExamples: [
          {
            title: 'props.conf - Timestamp Normalization (§2.3.1)',
            language: 'ini',
            code: `# NIST SP 800-92 §2.3.1: "Inconsistent timestamps can make analysis
# of logs more difficult, particularly when logs from multiple hosts
# are being analyzed."
[source::...security*.log]
TIME_PREFIX = ^
TIME_FORMAT = %Y-%m-%d %H:%M:%S
MAX_TIMESTAMP_LOOKAHEAD = 25
TZ = UTC
SHOULD_LINEMERGE = false`,
            source: 'NIST SP 800-92 §2.3.1 - Inconsistent Timestamps',
          },
          {
            title: 'inputs.conf - Centralized Collection (§3.1)',
            language: 'ini',
            code: `# NIST SP 800-92 §3.1: "Organizations should consider implementing
# log management infrastructures that include centralized log servers
# and log data storage."
[monitor:///var/log/auth.log]
disabled = false
index = security
sourcetype = linux_secure

[monitor:///var/log/audit/audit.log]
disabled = false
index = security
sourcetype = linux_audit`,
            source: 'NIST SP 800-92 §3.1 - Log Management Architecture',
          },
          {
            title: 'indexes.conf - Log Retention (§4.2)',
            language: 'ini',
            code: `# NIST SP 800-92 §4.2: "Requirements and recommendations for
# logging should be created in conjunction with... regulations
# and laws to which the organization is subject."
[security]
homePath = $SPLUNK_DB/security/db
coldPath = $SPLUNK_DB/security/colddb
thawedPath = $SPLUNK_DB/security/thaweddb
frozenTimePeriodInSecs = 31536000  # 1 year retention
maxTotalDataSizeMB = 500000`,
            source: 'NIST SP 800-92 §4.2 - Log Retention Policies',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Audit Log Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 8 requires centralized log collection, standardized time sources, and log retention. Splunk provides enterprise log management capabilities.',
        section: 'Control 8',
        configExamples: [
          {
            title: 'transforms.conf - Field Extraction',
            language: 'ini',
            code: `[extract_failed_logins]
REGEX = Failed password for (\\S+) from (\\S+)
FORMAT = user::$1 src_ip::$2

[extract_sudo_commands]
REGEX = sudo:\\s+(\\S+)\\s+:.+COMMAND=(.+)
FORMAT = user::$1 command::$2`,
            source: 'CIS Control 8.5 - Log Analysis',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Splunk Security Essentials',
        url: 'https://docs.splunk.com/Documentation/SSE',
        summary: 'Use case library with pre-built security detections mapped to MITRE ATT&CK. Covers threat hunting, compliance monitoring, and incident response.',
        configExamples: [
          {
            title: 'BAD: Insufficient Log Retention (AVOID)',
            comparisonTitle: 'Security Log Retention',
            language: 'ini',
            code: `# BAD: Short retention violates compliance requirements
# Per NIST SP 800-92 §4.2: "Requirements and recommendations for
# logging should be created in conjunction with... regulations
# and laws to which the organization is subject."
[security]
homePath = $SPLUNK_DB/security/db
coldPath = $SPLUNK_DB/security/colddb
frozenTimePeriodInSecs = 604800    # ONLY 7 days! Too short
maxTotalDataSizeMB = 10000         # May cause premature deletion

# Compliance requirements often mandate:
# - PCI DSS: 1 year minimum
# - HIPAA: 6 years
# - SOX: 7 years
# - Most security incidents discovered after 30+ days`,
            source: 'NIST SP 800-92 §4.2 - Log Retention',
          },
          {
            title: 'BAD: Overly Broad Index Permissions (AVOID)',
            comparisonTitle: 'Index Permission Scope',
            language: 'ini',
            code: `# BAD: All users can search all indexes including sensitive data
# Per NIST SP 800-92 §5.2: "Access to log data should be restricted
# based on job function and need-to-know."
[role_analyst]
srchIndexesAllowed = *             # TOO BROAD - all indexes!
srchIndexesDefault = main
importRoles = user

# Risk: Analysts can search PII, credentials, financial data
# even when not relevant to their investigation

# GOOD: Principle of least privilege
[role_security_analyst]
srchIndexesAllowed = security;network;endpoint
srchIndexesDefault = security
importRoles = user`,
            source: 'NIST SP 800-92 §5.2 - Access Control',
          },
          {
            title: 'BAD: No TLS for Log Forwarding (AVOID)',
            comparisonTitle: 'Log Forwarding TLS',
            language: 'ini',
            code: `# BAD: Forwarder sending logs in plaintext
# Per NIST SP 800-92 §4.4: "Organizations should encrypt log data
# being transferred over networks."
[tcpout:primary_indexers]
server = 192.168.1.100:9997
# MISSING: SSL configuration!
# sslCertPath = /opt/splunk/etc/auth/server.pem
# sslPassword = ****
# sslVerifyServerCert = true

# Risk: Log data intercepted in transit may contain:
# - Authentication credentials
# - PII and PHI data
# - Security event details useful to attackers

# GOOD: Enable TLS with certificate verification
[tcpout:secure_indexers]
server = 192.168.1.100:9997
sslCertPath = /opt/splunk/etc/auth/server.pem
sslRootCAPath = /opt/splunk/etc/auth/ca.pem
sslVerifyServerCert = true
sslVerifyServerName = true`,
            source: 'NIST SP 800-92 §4.4 - Encryption in Transit',
          },
          {
            title: 'BAD: Admin Account Without Role Restrictions (AVOID)',
            comparisonTitle: 'Admin Role Scope',
            language: 'ini',
            code: `# BAD: Default admin account used for everything
# Per CIS Splunk Benchmark: "Create named admin accounts"
[user:admin]
# Using default admin for all operations - NO AUDIT TRAIL
# Cannot determine which admin made changes
# Password likely shared among team

# GOOD: Named accounts with specific capabilities
[role_security_admin]
importRoles = admin
srchIndexesAllowed = security;audit
srchFilter = NOT index=pci_data    # Restrict PCI access

# authorize.conf - Separate capabilities
[capability::run_debug_commands]
# Only grant to specific troubleshooting role`,
            source: 'CIS Splunk Benchmark - Account Management',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-61 Rev. 2: Computer Security Incident Handling Guide',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-61/rev-2/final',
        summary: 'NIST SP 800-61r2 §3.2.4: "Organizations should profile networks and systems to measure the characteristics of expected activity so that changes to it can be more easily identified." §3.2.5: "Log correlation is important because a single log entry may not contain enough information to draw a conclusion about the nature of the incident." §3.4.2: "Evidence should be collected according to procedures that meet all applicable laws and regulations."',
        configExamples: [
          {
            title: 'Correlation Search - Security Baseline (§3.2.4)',
            language: 'spl',
            code: `# NIST SP 800-61r2 §3.2.4: "Organizations should profile networks
# and systems to measure the characteristics of expected activity
# so that changes to it can be more easily identified."
| tstats count WHERE index=network_traffic by src_ip, dest_ip, dest_port
| eventstats avg(count) as avg_count, stdev(count) as stdev_count by src_ip
| where count > (avg_count + 3*stdev_count)
| table src_ip, dest_ip, dest_port, count, avg_count`,
            source: 'NIST SP 800-61r2 §3.2.4 - Network Profiling',
          },
          {
            title: 'Multi-Source Correlation (§3.2.5)',
            language: 'spl',
            code: `# NIST SP 800-61r2 §3.2.5: "A single log entry may not contain
# enough information to draw a conclusion about the nature of the incident."
index=* (sourcetype=WinEventLog:Security OR sourcetype=linux_audit OR sourcetype=firewall)
| eval event_type=case(
    sourcetype="WinEventLog:Security", "windows",
    sourcetype="linux_audit", "linux",
    sourcetype="firewall", "network"
  )
| stats values(event_type) as sources, dc(event_type) as source_count by src_ip
| where source_count >= 2
| table src_ip, sources, source_count`,
            source: 'NIST SP 800-61r2 §3.2.5 - Log Correlation',
          },
        ],
      },
    ],

    commands: [
      {
        description: 'Search for failed authentication events',
        command: 'index=main sourcetype=*auth* (failed OR failure OR denied) | stats count by user, src_ip',
        type: 'query',
      },
      {
        description: 'Find brute force attempts',
        command: 'index=main sourcetype=*auth* action=failure | stats count by src_ip | where count > 10',
        type: 'query',
      },
      {
        description: 'Monitor privileged account usage',
        command: 'index=main (sourcetype=WinEventLog:Security EventCode=4672) OR (sourcetype=linux_audit type=USER_AUTH) | stats count by user',
        type: 'query',
      },
      {
        description: 'Check data ingestion status',
        command: '| tstats count WHERE index=* by index, sourcetype | sort -count',
        type: 'query',
      },
      {
        description: 'List all saved searches/alerts',
        command: '| rest /services/saved/searches | table title, cron_schedule, is_scheduled, alert_type',
        type: 'query',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AU-2', 'AU-3', 'AU-4', 'AU-5', 'AU-6', 'AU-7', 'AU-9', 'AU-12', 'SI-4'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['8.1', '8.2', '8.3', '8.5', '8.9', '8.11', '8.12'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['10.2', '10.3', '10.4', '10.5', '10.6', '10.7'] },
    ],

    relatedTechnologies: ['aws', 'azure', 'gcp'],
  },

  {
    id: 'crowdstrike',
    name: 'CrowdStrike Falcon',
    category: 'security-tools',
    vendor: 'CrowdStrike',
    description: 'Endpoint detection and response (EDR) platform with threat intelligence',
    officialUrl: 'https://falcon.crowdstrike.com/documentation/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-83 Rev. 1: Guide to Malware Incident Prevention and Handling',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-83/rev-1/final',
        summary: 'NIST SP 800-83 §3.4.1: "Antivirus software should be configured to perform real-time scans of each file as it is downloaded, opened, or executed, which is known as on-access scanning." §3.4.1: "Antivirus software should be configured to attempt to disinfect infected files and to either quarantine or delete files that cannot be disinfected." §3.4.2: "Organizations should use centrally managed antivirus software that is controlled and monitored regularly by antivirus administrators. Centrally managed antivirus software makes it possible for administrators to push antivirus configuration and signature updates to hosts throughout the enterprise." CrowdStrike implements these requirements through cloud-native, behavior-based detection with centralized policy management.',
        configExamples: [
          {
            title: 'Prevention Policy - Real-time Protection (§3.4.1)',
            language: 'json',
            code: `// NIST SP 800-83 §3.4.1: "Antivirus software should be configured
// to perform real-time scans of each file as it is downloaded,
// opened, or executed, which is known as on-access scanning."
{
  "name": "High-Security Prevention Policy",
  "platform_name": "Windows",
  "settings": {
    "prevention": {
      "cloud_anti_malware": { "enabled": true },
      "sensor_anti_malware": { "enabled": true },
      "script_based_execution_monitoring": { "enabled": true },
      "memory_scanning": { "enabled": true },
      "next_gen_av": { "enabled": true },
      "quarantine": { "enabled": true }
    }
  }
}`,
            source: 'NIST SP 800-83 §3.4.1 - On-Access Scanning',
          },
          {
            title: 'Quarantine Configuration (§3.4.1)',
            language: 'json',
            code: `// NIST SP 800-83 §3.4.1: "Antivirus software should be configured
// to attempt to disinfect infected files and to either quarantine
// or delete files that cannot be disinfected."
{
  "name": "Quarantine Policy",
  "detection_actions": {
    "on_detection": "quarantine",
    "on_quarantine_failure": "prevent_execution",
    "retention_days": 30,
    "notify_user": true,
    "notify_admin": true
  }
}`,
            source: 'NIST SP 800-83 §3.4.1 - Quarantine/Delete',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls v8 - Malware Defenses',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'Control 10.1: "Deploy and maintain anti-malware software." Control 10.2: "Configure automatic anti-malware signature updates." Control 10.7: "Use behavior-based anti-malware software." NIST SP 800-83 §3.4.1: "Organizations should use centrally managed antivirus software that is controlled and monitored regularly by antivirus administrators."',
        section: 'Control 10',
        configExamples: [
          {
            title: 'Sensor Update Policy - Auto-Update Enabled',
            language: 'json',
            code: `{
  "name": "Auto-Update Policy",
  "platform_name": "Windows",
  "settings": {
    "sensor_update": {
      "uninstall_protection": "ENABLED",
      "build": "N-1"
    },
    "scheduler": {
      "enabled": true,
      "timezone": "UTC"
    }
  }
}`,
            source: 'CIS Control 10.1 - Automated Updates',
          },
          {
            title: 'Query New Detections via API',
            language: 'bash',
            code: `# Get new detections in the last 24 hours
curl -X GET \\
  "https://api.crowdstrike.com/detects/queries/detects/v1" \\
  -H "Authorization: Bearer $TOKEN" \\
  -d 'filter=status:"new"+created_timestamp:>now-24h'`,
            source: 'CIS Control 10.7 - Malware Alerting',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'CrowdStrike Falcon Platform Guide',
        url: 'https://falcon.crowdstrike.com/documentation/page/a2a7fc0e/crowdstrike-falcon-platform',
        summary: 'Covers sensor deployment, prevention policies, detection tuning, and threat hunting capabilities.',
        configExamples: [
          {
            title: 'BAD: Prevention Policy in Detect-Only Mode (AVOID)',
            comparisonTitle: 'Prevention Policy Mode',
            language: 'json',
            code: `// BAD: Prevention disabled - only detects, doesn't block threats
// Per NIST SP 800-83 §3.4.1: "Antivirus software should be configured
// to attempt to disinfect infected files and to either quarantine
// or delete files that cannot be disinfected."
{
  "name": "Weak Prevention Policy",
  "platform_name": "Windows",
  "settings": {
    "prevention": {
      "cloud_anti_malware": { "detection": "DETECT" },   // NOT BLOCKING
      "sensor_anti_malware": { "detection": "DETECT" },  // NOT BLOCKING
      "next_gen_av": { "enabled": false },               // DISABLED!
      "script_based_execution_monitoring": { "enabled": false },
      "quarantine": { "enabled": false }                 // NO QUARANTINE
    }
  }
}

// Risk: Malware executes freely, only generating alerts
// After July 2024 CrowdStrike incident, review prevention settings`,
            source: 'NIST SP 800-83 §3.4.1 - Active Protection',
          },
          {
            title: 'BAD: Sensor Tamper Protection Disabled (AVOID)',
            comparisonTitle: 'Sensor Tamper Protection',
            language: 'json',
            code: `// BAD: Uninstall protection disabled - attackers can remove sensor
// Common attack pattern: Disable EDR before deploying ransomware
{
  "name": "Unprotected Sensor Policy",
  "platform_name": "Windows",
  "settings": {
    "sensor_update": {
      "uninstall_protection": "DISABLED",  // CRITICAL - can be removed!
      "maintenance_token": null            // No protection token set
    }
  }
}

// Risk: Threat actors use:
// - CSUninstall.exe with no token required
// - Safe mode boot to bypass sensor
// - Vulnerable driver loading (BYOVD) attacks`,
            source: 'CrowdStrike Best Practices - Sensor Protection',
          },
          {
            title: 'BAD: Excessive Sensor Exclusions (AVOID)',
            comparisonTitle: 'Sensor Exclusion Scope',
            language: 'json',
            code: `// BAD: Broad exclusions create detection blind spots
// Common misconfiguration that enables attacker evasion
{
  "name": "Overly Permissive Exclusions",
  "exclusions": [
    { "path": "C:\\\\*", "type": "path" },           // TOO BROAD!
    { "path": "*.exe", "type": "extension" },       // EXCLUDES ALL EXEs!
    { "process": "powershell.exe", "type": "process" },  // ABUSED BY ATTACKERS
    { "path": "C:\\\\Windows\\\\Temp\\\\*" }        // COMMON STAGING AREA
  ]
}

// GOOD: Minimal, specific exclusions with business justification
{
  "name": "Minimal Required Exclusions",
  "exclusions": [
    { "path": "C:\\\\SpecificApp\\\\verified.exe", "type": "path" }
  ]
}`,
            source: 'CrowdStrike Best Practices - Exclusion Management',
          },
          {
            title: 'BAD: Real-Time Response Disabled (AVOID)',
            comparisonTitle: 'Real-Time Response',
            language: 'json',
            code: `// BAD: RTR disabled prevents rapid incident containment
// Per NIST SP 800-61r2 §3.3.1: "Containment provides time for
// developing a tailored remediation strategy."
{
  "name": "Limited Response Policy",
  "response_policies": {
    "real_time_response": {
      "enabled": false,                    // DISABLED - no remote access
      "run_script": false,
      "put_files": false,
      "get_files": false
    },
    "network_containment": {
      "enabled": false                     // CANNOT ISOLATE HOSTS
    }
  }
}

// Risk: When breach occurs, IR team cannot:
// - Collect forensic evidence remotely
// - Isolate infected hosts from network
// - Deploy remediation scripts`,
            source: 'NIST SP 800-61r2 §3.3.1 - Containment Strategy',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-61 Rev. 2: Computer Security Incident Handling Guide',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-61/rev-2/final',
        summary: 'NIST SP 800-61r2 Executive Summary: "Incident response capability is necessary for rapidly detecting incidents, minimizing loss and destruction, mitigating the weaknesses that were exploited, and restoring IT services." §2.3: "The incident response team should work quickly to analyze and validate each incident, following a pre-defined process and documenting each step taken." §3.2.4: "Organizations should profile networks and systems to measure the characteristics of expected activity so that changes to it can be more easily identified."',
        configExamples: [
          {
            title: 'Detection Policy - Incident Classification (§3.2.6)',
            language: 'json',
            code: `// NIST SP 800-61r2 §3.2.6: "Prioritizing the handling of the incident
// is perhaps the most critical decision point in the incident handling process."
{
  "detection_priority_rules": {
    "critical": {
      "severity": ["Critical", "High"],
      "tactics": ["Execution", "Credential Access", "Lateral Movement"],
      "action": "immediate_alert"
    },
    "high": {
      "severity": ["High", "Medium"],
      "tactics": ["Defense Evasion", "Persistence"],
      "action": "alert_within_15min"
    }
  }
}`,
            source: 'NIST SP 800-61r2 §3.2.6 - Incident Prioritization',
          },
          {
            title: 'Containment Strategy via Real-Time Response (§3.3.1)',
            language: 'bash',
            code: `# NIST SP 800-61r2 §3.3.1: "Containment provides time for developing
# a tailored remediation strategy."
# Network contain a compromised host via Falcon RTR
falconctl -s --cid=$CID network_contain --host=$HOST_ID

# Isolate process tree
falconctl -s --cid=$CID kill_process --host=$HOST_ID --pid=$PID --tree`,
            source: 'NIST SP 800-61r2 §3.3.1 - Containment Strategy',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-86: Guide to Integrating Forensic Techniques into Incident Response',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-86/final',
        summary: 'NIST SP 800-86 §3.1: "Collection involves identifying, labeling, recording, and acquiring data from the possible sources of relevant data, while following procedures that preserve the integrity of the data." §5.1.2: "Volatile data is data that would be lost if the computer were powered down...includes information on running processes, open network connections, and contents of memory." CrowdStrike Falcon provides real-time endpoint telemetry and forensic data collection aligned with NIST forensic processes.',
        configExamples: [
          {
            title: 'Real-Time Response - Evidence Collection (§3.1)',
            language: 'bash',
            code: `# NIST SP 800-86 §3.1: "Collection involves identifying, labeling,
# recording, and acquiring data from the possible sources of relevant data,
# while following procedures that preserve the integrity of the data."

# Collect volatile data via Falcon RTR session
runscript -CloudFile="Get-Process"
runscript -CloudFile="Get-NetTCPConnection"
memdump --pid=$PID --path=C:\\Forensics\\

# Collect file artifacts
get C:\\Windows\\System32\\config\\SAM
get C:\\Windows\\System32\\winevt\\Logs\\Security.evtx`,
            source: 'NIST SP 800-86 §3.1 - Data Collection',
          },
          {
            title: 'Volatile Memory Analysis (§5.1.2)',
            language: 'json',
            code: `// NIST SP 800-86 §5.1.2: "Volatile data is data that would be lost
// if the computer were powered down...includes information on running
// processes, open network connections, and contents of memory."
{
  "investigation_query": {
    "type": "process_tree",
    "host_id": "HOST_AID",
    "include": [
      "process_name",
      "parent_process",
      "command_line",
      "network_connections",
      "loaded_modules",
      "file_writes"
    ],
    "time_range": "last_24h"
  }
}`,
            source: 'NIST SP 800-86 §5.1.2 - Volatile Data Collection',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Access Controls & System Operations',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.8: "The entity implements controls to prevent or detect and act upon the introduction of unauthorized or malicious software to meet the entity objectives." CC7.2: "The entity monitors system components and the operation of those components for anomalies that are indicative of malicious acts." CrowdStrike Falcon provides EDR capabilities aligned with SOC 2 malware protection and monitoring requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.7 - Protection Against Malware',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.7: "Protection against malware shall be implemented and supported by appropriate user awareness." This includes detection, prevention, and recovery controls. Organizations should use a combination of technology-based controls (antivirus, behavior monitoring) and operational procedures. CrowdStrike provides next-generation malware protection supporting ISO 27001 requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Threat & Vulnerability Management (TVM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM TVM-01: "Policies and procedures shall be established for timely detection, reporting, and handling of malicious software or other potentially hostile code." CCM TVM-04: "The entity shall verify that protection mechanisms are deployed for endpoints." CCM SEF-02: "Establish policies and procedures for security incident management." CrowdStrike Falcon provides EDR, threat intelligence, and incident response capabilities directly implementing CCM TVM and SEF domain controls. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Get detection events via API',
        command: 'GET /detects/queries/detects/v1?filter=status:"new"',
        type: 'api',
      },
      {
        description: 'List hosts with sensor',
        command: 'GET /devices/queries/devices/v1',
        type: 'api',
      },
      {
        description: 'Query indicator of compromise',
        command: 'GET /iocs/queries/indicators/v1?types=sha256',
        type: 'api',
      },
      {
        description: 'Get host vulnerability assessment',
        command: 'GET /spotlight/queries/vulnerabilities/v1',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['SI-3', 'SI-4', 'SI-7', 'IR-4', 'IR-5', 'IR-6', 'SC-44'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['10.1', '10.2', '10.3', '10.4', '10.5', '10.6', '10.7', '13.2', '13.3'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['5.2', '5.3', '5.4', '11.5'] },
    ],

    relatedTechnologies: ['splunk', 'aws'],
  },

  // ============================================
  // Cloud Platforms
  // ============================================
  {
    id: 'aws',
    name: 'AWS',
    category: 'cloud',
    vendor: 'Amazon Web Services, Inc.',
    description: 'Comprehensive cloud platform with integrated security services for identity, network, data, and workload protection',
    officialUrl: 'https://docs.aws.amazon.com/security/',

    authoritativeSources: [
      {
        type: 'cis',
        title: 'CIS AWS Foundations Benchmark v5.0',
        url: 'https://www.cisecurity.org/benchmark/amazon_web_services',
        summary: 'Security configuration baseline for AWS accounts. Covers IAM, storage, logging, monitoring, networking. 40+ automated checks available via AWS Security Hub.',
        configExamples: [
          {
            title: 'S3 Block Public Access Settings (CIS 2.1.4)',
            language: 'json',
            code: `{
  "BlockPublicAcls": true,
  "IgnorePublicAcls": true,
  "BlockPublicPolicy": true,
  "RestrictPublicBuckets": true
}`,
            source: 'CIS AWS Benchmark v5.0.0 - Control 2.1.4',
          },
          {
            title: 'S3 Bucket Policy - Require SSL (CIS 2.1.1)',
            language: 'json',
            code: `{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "AllowSSLRequestsOnly",
    "Effect": "Deny",
    "Principal": "*",
    "Action": "s3:*",
    "Resource": [
      "arn:aws:s3:::BUCKET-NAME",
      "arn:aws:s3:::BUCKET-NAME/*"
    ],
    "Condition": {
      "Bool": { "aws:SecureTransport": "false" }
    }
  }]
}`,
            source: 'CIS AWS Benchmark v5.0.0 - Control 2.1.1',
          },
          {
            title: 'Check Root MFA Status (CIS 1.5)',
            language: 'bash',
            code: `# Check if root account has MFA enabled
aws iam get-account-summary \\
  --query 'SummaryMap.AccountMFAEnabled'
# Expected output: 1 (enabled)`,
            source: 'CIS AWS Benchmark v5.0.0 - Control 1.5',
          },
          {
            title: 'BAD: Insecure S3 Bucket Policy (AVOID)',
            comparisonTitle: 'S3 Bucket Policy Scope',
            language: 'json',
            code: `// BAD: Public bucket with wildcard principal - data breach risk
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "PublicReadAccess",
    "Effect": "Allow",
    "Principal": "*",                 // BAD: Anyone on internet
    "Action": "s3:GetObject",
    "Resource": "arn:aws:s3:::my-bucket/*"
  }]
}

// WORSE: Public write access - allows attackers to modify data
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": "*",
    "Action": ["s3:GetObject", "s3:PutObject"],  // BAD: Write access!
    "Resource": "arn:aws:s3:::my-bucket/*"
  }]
}`,
            source: 'CIS AWS Benchmark v5.0.0 - Common Violations',
          },
          {
            title: 'AWS Config Rules - Programmatic S3 Checks',
            language: 'bash',
            code: `# Check S3 bucket public access status
aws s3api get-public-access-block --bucket BUCKET-NAME

# Check if bucket has policy allowing public access
aws s3api get-bucket-policy-status --bucket BUCKET-NAME
# "IsPublic": false (expected)

# List buckets with public ACLs using AWS Config
aws configservice get-compliance-details-by-config-rule \\
  --config-rule-name s3-bucket-public-read-prohibited

# Check bucket encryption
aws s3api get-bucket-encryption --bucket BUCKET-NAME

# Verify SSL-only policy enforcement
aws configservice get-compliance-details-by-config-rule \\
  --config-rule-name s3-bucket-ssl-requests-only`,
            source: 'AWS Config Managed Rules',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-145: The NIST Definition of Cloud Computing',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-145/final',
        summary: 'Defines IaaS: "The consumer is able to deploy and run arbitrary software... has control over operating systems, storage, and deployed applications." AWS operates under the shared responsibility model where AWS secures the infrastructure and customers secure their workloads.',
        configExamples: [
          {
            title: 'CloudTrail Multi-Region Trail (Measured Service)',
            language: 'hcl',
            code: `# NIST SP 800-145: "Resource usage can be monitored, controlled,
# and reported, providing transparency for both the provider and consumer."
resource "aws_cloudtrail" "main" {
  name                          = "security-trail"
  s3_bucket_name                = aws_s3_bucket.trail.id
  include_global_service_events = true
  is_multi_region_trail         = true
  enable_log_file_validation    = true
  kms_key_id                    = aws_kms_key.trail.arn

  event_selector {
    read_write_type           = "All"
    include_management_events = true
  }
}`,
            source: 'NIST SP 800-145 - Measured Service',
          },
          {
            title: 'IAM Role - Least Privilege (IaaS Consumer Control)',
            language: 'json',
            code: `// NIST SP 800-145 IaaS: "The consumer has control over operating systems,
// storage, and deployed applications; and possibly limited control of
// select networking components (e.g., host firewalls)."
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "s3:GetObject",
      "s3:ListBucket"
    ],
    "Resource": [
      "arn:aws:s3:::my-bucket",
      "arn:aws:s3:::my-bucket/*"
    ]
  }]
}`,
            source: 'NIST SP 800-145 - IaaS Consumer Responsibilities',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-57 Part 1 Rev. 5: Key Management',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/final',
        summary: '§5.3.6: "Keys should have a limited cryptoperiod to limit the amount of data protected by a single key." §8.1.5: "Key establishment provides cryptographic keys to entities that will use them for cryptographic operations." AWS KMS implements these requirements with automatic key rotation and secure key generation.',
        configExamples: [
          {
            title: 'KMS Key with Automatic Rotation (§5.3.6)',
            language: 'hcl',
            code: `# NIST SP 800-57 §5.3.6: "Keys should have a limited
# cryptoperiod to limit the amount of data protected by a single key."
resource "aws_kms_key" "main" {
  description             = "Encryption key with automatic rotation"
  deletion_window_in_days = 30
  enable_key_rotation     = true  # Rotates annually per NIST guidance

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "Enable IAM policies"
      Effect    = "Allow"
      Principal = { AWS = "arn:aws:iam::\${data.aws_caller_identity.current.account_id}:root" }
      Action    = "kms:*"
      Resource  = "*"
    }]
  })
}`,
            source: 'NIST SP 800-57 §5.3.6 - Cryptoperiods',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-144: Guidelines on Security and Privacy in Public Cloud Computing',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-144/final',
        summary: 'NIST SP 800-144 Executive Summary: "Carefully plan the security and privacy aspects of cloud computing solutions before engaging them." §3.2: "Assurances furnished by the cloud provider to support security or privacy claims should be verified whenever possible through independent assessment." §4.7: "Organizations should employ appropriate safeguards to protect data in transit and at rest." §4.5: "Identity and access management requires establishing trust in user identities and controlling access to resources based on the authenticated identity." §4.2: "Cloud computing has significant implications for the security of organizational data, regardless of which service model is used."',
        configExamples: [
          {
            title: 'S3 Encryption at Rest - Per NIST SP 800-144 §4.7',
            language: 'hcl',
            code: `# NIST SP 800-144 §4.7: "Organizations should employ appropriate
# safeguards to protect data in transit and at rest."
resource "aws_s3_bucket_server_side_encryption_configuration" "example" {
  bucket = aws_s3_bucket.example.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.example.arn
    }
    bucket_key_enabled = true
  }
}`,
            source: 'NIST SP 800-144 §4.7 - Data Protection',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-125B: Secure Virtual Network Configuration',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-125b/final',
        summary: 'NIST SP 800-125B §3.1: "Virtual networks must provide traffic isolation equivalent to physically separate networks." §4.1: "Segmentation should be based on the sensitivity of data handled and the trust level of workloads." §4.3: "Deny-by-default policies should be implemented where traffic is blocked unless explicitly allowed." AWS VPC security groups and NACLs implement these virtual network segmentation requirements.',
        configExamples: [
          {
            title: 'VPC Security Group - Deny-by-Default (§4.3)',
            language: 'hcl',
            code: `# NIST SP 800-125B §4.3: "Deny-by-default policies should be
# implemented where traffic is blocked unless explicitly allowed."
resource "aws_security_group" "app_tier" {
  name        = "app-tier-sg"
  description = "Application tier - minimal required access"
  vpc_id      = aws_vpc.main.id

  # Explicit ingress rules only - no default allow
  ingress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  # Default: deny all egress, explicitly allow required
  egress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    cidr_blocks     = ["0.0.0.0/0"]
  }
}`,
            source: 'NIST SP 800-125B §4.3 - Default Deny Policies',
          },
          {
            title: 'Network ACL - Segmentation by Sensitivity (§4.1)',
            language: 'hcl',
            code: `# NIST SP 800-125B §4.1: "Segmentation should be based on the
# sensitivity of data handled and the trust level of workloads."
resource "aws_network_acl" "database_tier" {
  vpc_id     = aws_vpc.main.id
  subnet_ids = [aws_subnet.database.id]

  # Only allow traffic from application tier subnet
  ingress {
    protocol   = "tcp"
    rule_no    = 100
    action     = "allow"
    cidr_block = aws_subnet.application.cidr_block
    from_port  = 5432
    to_port    = 5432
  }

  # Deny all other ingress
  ingress {
    protocol   = -1
    rule_no    = 200
    action     = "deny"
    cidr_block = "0.0.0.0/0"
    from_port  = 0
    to_port    = 0
  }
}`,
            source: 'NIST SP 800-125B §4.1 - Trust-Based Segmentation',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'AWS Well-Architected Security Pillar',
        url: 'https://docs.aws.amazon.com/wellarchitected/latest/security-pillar/welcome.html',
        summary: 'Official AWS security best practices framework. Design principles for identity, detection, infrastructure protection, data protection, and incident response.',
        configExamples: [
          {
            title: 'BAD: IAM User with Long-Term Credentials (AVOID)',
            comparisonTitle: 'AWS Credential Strategy',
            language: 'json',
            code: `// BAD: IAM user with static access keys - security risk
// AWS Best Practice: "Require workloads to use temporary credentials
// with IAM roles to access AWS"
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "*",                    // BAD: Overly permissive
    "Resource": "*"
  }]
}
// Anti-pattern: Creating IAM users with console access keys

// GOOD: Use IAM Roles with temporary credentials
// "IAM roles provide temporary credentials for cross-account access"`,
            source: 'AWS IAM Best Practices - Use Temporary Credentials',
          },
          {
            title: 'GOOD: IAM Role with Least Privilege',
            language: 'json',
            code: `// AWS Best Practice: "Grant only the permissions required to
// perform a task (least-privilege permissions)"
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "ReadSpecificBucket",
    "Effect": "Allow",
    "Action": [
      "s3:GetObject",
      "s3:ListBucket"
    ],
    "Resource": [
      "arn:aws:s3:::my-app-data",
      "arn:aws:s3:::my-app-data/*"
    ],
    "Condition": {
      "StringEquals": {
        "aws:PrincipalTag/team": "data-science"
      }
    }
  }]
}`,
            source: 'AWS IAM Best Practices - Least Privilege',
          },
          {
            title: 'GOOD: SCP - Permission Guardrails',
            language: 'json',
            code: `// AWS Best Practice: "Establish permissions guardrails
// across multiple accounts with SCPs"
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyRootUserActions",
      "Effect": "Deny",
      "Action": "*",
      "Resource": "*",
      "Condition": {
        "StringLike": {
          "aws:PrincipalArn": "arn:aws:iam::*:root"
        }
      }
    },
    {
      "Sid": "RequireIMDSv2",
      "Effect": "Deny",
      "Action": "ec2:RunInstances",
      "Resource": "arn:aws:ec2:*:*:instance/*",
      "Condition": {
        "StringNotEquals": {
          "ec2:MetadataHttpTokens": "required"
        }
      }
    }
  ]
}`,
            source: 'AWS Organizations - Service Control Policies',
          },
          {
            title: 'IAM Access Analyzer - Audit Commands',
            language: 'bash',
            code: `# Review unused IAM credentials (AWS Best Practice)
aws iam generate-credential-report
aws iam get-credential-report --output text --query Content | base64 -d

# List access keys older than 90 days
aws iam list-users --query 'Users[*].UserName' --output text | \\
  xargs -I {} aws iam list-access-keys --user-name {} \\
  --query "AccessKeyMetadata[?CreateDate<='$(date -d '90 days ago' +%Y-%m-%d)']"

# Find IAM policies with admin access
aws iam list-policies --only-attached --query \\
  "Policies[*].[PolicyName,Arn]" --output table

# Use IAM Access Analyzer to find external access
aws accessanalyzer list-findings --analyzer-arn ANALYZER_ARN \\
  --filter 'status={eq=["ACTIVE"]}'`,
            source: 'AWS IAM Best Practices - Regular Auditing',
          },
          {
            title: 'BAD: Wildcard Permissions Without Conditions (AVOID)',
            comparisonTitle: 'Conditional Permission Scope',
            language: 'json',
            code: `// BAD: Wildcard actions + wildcard resources = admin access
// AWS Best Practice: "Apply least-privilege permissions... grant only
// the permissions required to perform a task."
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "ec2:*",              // BAD: ALL EC2 actions
    "Resource": "*"                 // BAD: ALL resources
    // Missing: Conditions to restrict scope
  }]
}

// Common anti-patterns:
// - "Action": "*"                  -> Full admin access
// - "Action": "s3:*"               -> Can delete any bucket
// - "Action": "iam:*"              -> Can create backdoor accounts
// - "Resource": "*"                -> Affects all resources in account

// Per AWS: "Grant only permissions required to perform a task"`,
            source: 'AWS IAM Best Practices - Least Privilege',
          },
          {
            title: 'BAD: No MFA Requirement for Sensitive Actions (AVOID)',
            comparisonTitle: 'MFA for Sensitive Actions',
            language: 'json',
            code: `// BAD: Allows destructive actions without MFA
// AWS Best Practice: "Require multi-factor authentication (MFA)"
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "iam:CreateUser",
      "iam:DeleteUser",
      "iam:AttachUserPolicy",
      "ec2:TerminateInstances",
      "s3:DeleteBucket",
      "rds:DeleteDBInstance"
    ],
    "Resource": "*"
    // MISSING: MFA condition - attackers with stolen creds
    // can perform destructive actions!
  }]
}

// GOOD: Require MFA for sensitive operations
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["iam:*", "ec2:Terminate*", "s3:Delete*"],
    "Resource": "*",
    "Condition": {
      "Bool": { "aws:MultiFactorAuthPresent": "true" }
    }
  }]
}`,
            source: 'AWS IAM Best Practices - Require MFA',
          },
          {
            title: 'BAD: Cross-Account Trust Without External ID (AVOID)',
            comparisonTitle: 'Cross-Account External ID Requirements',
            language: 'json',
            code: `// BAD: Role trust policy vulnerable to confused deputy attack
// Per AWS: "Use an external ID with third parties"
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "AWS": "arn:aws:iam::VENDOR-ACCOUNT:root"
    },
    "Action": "sts:AssumeRole"
    // MISSING: External ID condition!
    // Any customer of the vendor could assume this role
  }]
}

// GOOD: Require External ID to prevent confused deputy
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "AWS": "arn:aws:iam::VENDOR-ACCOUNT:root"
    },
    "Action": "sts:AssumeRole",
    "Condition": {
      "StringEquals": {
        "sts:ExternalId": "UNIQUE-ID-FROM-VENDOR"
      }
    }
  }]
}`,
            source: 'AWS IAM Best Practices - External ID',
          },
          {
            title: 'CLI: Check IAM Users Without MFA (CIS 1.10)',
            language: 'bash',
            code: `# Find console users without MFA enabled
aws iam generate-credential-report && sleep 3
aws iam get-credential-report --query Content --output text | \\
  base64 -d | awk -F, 'NR>1 && $4=="true" && $8=="false" {print $1}'`,
            source: 'CIS AWS Benchmark v5.0 - Control 1.10',
          },
          {
            title: 'CLI: Find Public S3 Buckets (CIS 2.1.4)',
            language: 'bash',
            code: `# Check bucket public access status
aws s3api get-public-access-block --bucket BUCKET_NAME
aws s3api get-bucket-policy-status --bucket BUCKET_NAME \\
  --query 'PolicyStatus.IsPublic'`,
            source: 'CIS AWS Benchmark v5.0 - Control 2.1.4',
          },
          {
            title: 'CLI: Security Hub Critical Findings',
            language: 'bash',
            code: `# List active critical/high findings
aws securityhub get-findings --filters \\
  '{"SeverityLabel":[{"Value":"CRITICAL","Comparison":"EQUALS"}]}' \\
  --query 'Findings[*].[Title,Resources[0].Id]' --output table`,
            source: 'AWS Security Hub',
          },
        ],
      },
      {
        type: 'cisa',
        title: 'CISA Cloud Security Technical Reference Architecture',
        url: 'https://www.cisa.gov/resources-tools/resources/cloud-security-technical-reference-architecture',
        summary: 'US government cloud security guidance applicable to AWS deployments. Covers shared responsibility, identity federation, and logging requirements.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4 (CCM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IVS (Infrastructure & Virtualization Security): "Network environments and virtual instances shall be designed and configured to restrict and monitor traffic between trusted and untrusted connections." CCM IAM (Identity & Access Management): "User access shall be authorized through a formal access request process." CCM LOG (Logging & Monitoring): "Logging and monitoring shall be enabled within an organization." AWS services map to 17 CCM domains covering cloud security best practices. Source: CSA Cloud Controls Matrix v4.0.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Cloud Infrastructure',
        url: 'https://www.aicpa-cima.com/resources/download/mapping-2017-trust-services-criteria-to-nist-csf',
        summary: 'SOC 2 CC6.6: "The entity implements logical access security measures to protect against threats from sources outside its system boundaries." CC6.7: "The entity restricts the transmission, movement, and removal of information to authorized internal and external users." CC7.1: "To meet its objectives, the entity uses detection and monitoring procedures." AWS implements infrastructure controls aligned with SOC 2 Common Criteria requirements. Source: AICPA TSC-NIST Mapping.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 - Cloud Security Controls',
        url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog',
        summary: 'ISO 27001:2022 A.5.23: "Information security requirements for cloud services shall be established." A.8.22: "Networks shall be segregated from each other based on types of information services." A.8.15: "Logs that record activities, exceptions, faults and other relevant events shall be produced, stored, protected and analyzed." AWS security features support ISO 27001 cloud security requirements. Source: NIST OLIR Informative Reference Catalog.',
      },
    ],

    commands: [
      {
        description: 'List all IAM users',
        command: 'aws iam list-users --query "Users[*].{UserName:UserName,CreateDate:CreateDate}"',
        type: 'cli',
      },
      {
        description: 'Generate credential report for user activity',
        command: 'aws iam generate-credential-report && sleep 5 && aws iam get-credential-report --output text --query Content | base64 -d',
        type: 'cli',
      },
      {
        description: 'Check MFA on root account',
        command: 'aws iam get-account-summary --query "SummaryMap.AccountMFAEnabled"',
        type: 'cli',
      },
      {
        description: 'List S3 buckets with public access',
        command: 'aws s3api list-buckets --query "Buckets[].Name" --output text | xargs -I {} aws s3api get-public-access-block --bucket {} 2>/dev/null || echo "Check failed"',
        type: 'cli',
      },
      {
        description: 'Check CloudTrail status',
        command: 'aws cloudtrail describe-trails --query "trailList[*].{Name:Name,IsMultiRegion:IsMultiRegionTrail,IsLogging:IsLogging}"',
        type: 'cli',
      },
      {
        description: 'Find security groups with 0.0.0.0/0 ingress',
        command: 'aws ec2 describe-security-groups --filters "Name=ip-permission.cidr,Values=0.0.0.0/0" --query "SecurityGroups[*].{ID:GroupId,Name:GroupName}"',
        type: 'cli',
      },
      {
        description: 'Get Security Hub compliance summary',
        command: 'aws securityhub get-findings --filters \'{"ComplianceStatus":[{"Value":"FAILED","Comparison":"EQUALS"}]}\' --max-items 10',
        type: 'cli',
      },
      {
        description: 'Check S3 bucket encryption status',
        command: 'aws s3api get-bucket-encryption --bucket BUCKET-NAME',
        type: 'cli',
      },
      {
        description: 'Verify S3 Block Public Access account setting',
        command: 'aws s3control get-public-access-block --account-id $(aws sts get-caller-identity --query Account --output text)',
        type: 'cli',
      },
      {
        description: 'Run AWS Config conformance pack evaluation',
        command: 'aws configservice describe-conformance-pack-compliance --conformance-pack-name AWS-CIS-Benchmark-v5.0',
        type: 'cli',
      },
      {
        description: 'Check for unencrypted EBS volumes',
        command: 'aws ec2 describe-volumes --filters "Name=encrypted,Values=false" --query "Volumes[*].{ID:VolumeId,Size:Size}"',
        type: 'cli',
      },
      {
        description: 'Find IAM users with console access but no MFA',
        command: 'aws iam list-users --query "Users[?PasswordLastUsed!=null].UserName" --output text | xargs -I {} sh -c \'aws iam list-mfa-devices --user-name {} --query "MFADevices" --output text | grep -q . || echo "No MFA: {}"\'',
        type: 'cli',
      },
      {
        description: 'Check GuardDuty detector status',
        command: 'aws guardduty list-detectors --query "DetectorIds" --output text | xargs -I {} aws guardduty get-detector --detector-id {} --query "{Status:Status,FindingPublishingFrequency:FindingPublishingFrequency}"',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-2', 'AC-3', 'AC-6', 'AU-2', 'AU-3', 'AU-6', 'AU-12', 'CM-2', 'CM-6', 'CM-7', 'IA-2', 'IA-5', 'SC-7', 'SC-8', 'SI-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-2', 'AC-3', 'AC-6', 'AU-2', 'AU-3', 'AU-6', 'CM-2', 'CM-6', 'IA-2', 'SC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['1.1', '3.3', '4.1', '5.1', '5.4', '6.1', '6.3', '8.2', '8.5', '12.1'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '2.2', '7.1', '7.2', '8.2', '8.3', '10.2', '10.3'] },
    ],

    sections: [
      { id: 'root-security', title: 'Root Security', description: 'FedRAMP RSC guidance for securing AWS root account operations, recovery settings, and organizational controls', rscServiceId: 'root-security' },
      { id: 'privileged-accounts', title: 'Privileged Accounts', description: 'FedRAMP RSC guidance for managing privileged access, role-based controls, and administrative account lifecycle', rscServiceId: 'privileged-accounts' },
      { id: 'top-level-admin', title: 'Top-Level Admin', description: 'FedRAMP RSC guidance for top-level administrative account security, MFA enforcement, and audit logging', rscServiceId: 'top-level-admin' },
      { id: 'ec2', title: 'Amazon EC2', description: 'FedRAMP RSC secure configuration for EC2 instances including OS hardening, encryption, and network controls', rscServiceId: 'ec2' },
      { id: 'rds', title: 'Amazon RDS', description: 'FedRAMP RSC secure configuration for RDS databases including encryption, access management, and audit logging', rscServiceId: 'rds' },
      { id: 'aurora-mysql', title: 'Aurora MySQL', description: 'FedRAMP RSC secure configuration for Aurora MySQL including encryption, parameter groups, and monitoring', rscServiceId: 'aurora-mysql' },
      { id: 'aurora-postgresql', title: 'Aurora PostgreSQL', description: 'FedRAMP RSC secure configuration for Aurora PostgreSQL including SSL enforcement, logging, and access controls', rscServiceId: 'aurora-postgresql' },
      { id: 'documentdb', title: 'DocumentDB', description: 'FedRAMP RSC secure configuration for DocumentDB including TLS enforcement, encryption, and audit logging', rscServiceId: 'documentdb' },
      { id: 'neptune', title: 'Neptune', description: 'FedRAMP RSC secure configuration for Neptune graph database including encryption, IAM auth, and network isolation', rscServiceId: 'neptune' },
    ],

    relatedTechnologies: ['azure', 'gcp', 'okta', 'crowdstrike'],
  },

  {
    id: 'azure',
    name: 'Microsoft Azure',
    category: 'cloud',
    vendor: 'Microsoft Corporation',
    description: 'Enterprise cloud platform with deep Microsoft 365 integration and comprehensive security services',
    officialUrl: 'https://learn.microsoft.com/en-us/azure/security/',

    authoritativeSources: [
      {
        type: 'cis',
        title: 'CIS Microsoft Azure Foundations Benchmark v5.0',
        url: 'https://www.cisecurity.org/benchmark/azure',
        summary: 'Configuration baseline for Azure subscriptions. Covers identity, storage, database, logging, networking, and virtual machines security.',
        configExamples: [
          {
            title: 'Entra ID Conditional Access Policy - Require MFA',
            language: 'json',
            code: `{
  "displayName": "Require MFA for All Users",
  "state": "enabled",
  "conditions": {
    "users": {
      "includeUsers": ["All"]
    },
    "applications": {
      "includeApplications": ["All"]
    }
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": [
      "mfa"
    ]
  }
}`,
            source: 'CIS Azure Benchmark v5.0 - Identity & Access',
          },
          {
            title: 'Storage Account - Disable Public Blob Access',
            language: 'json',
            code: `{
  "properties": {
    "allowBlobPublicAccess": false,
    "minimumTlsVersion": "TLS1_2",
    "supportsHttpsTrafficOnly": true,
    "encryption": {
      "services": {
        "blob": { "enabled": true },
        "file": { "enabled": true }
      },
      "keySource": "Microsoft.Storage"
    }
  }
}`,
            source: 'CIS Azure Benchmark v5.0 - Storage Security',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-145: Cloud Computing Definition (Azure Context)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-145/final',
        summary: 'Azure provides IaaS, PaaS, and SaaS. NIST: "PaaS consumer does not manage the underlying cloud infrastructure but has control over deployed applications." Azure Shared Responsibility: Microsoft secures the platform, customers secure their data and identities.',
        configExamples: [
          {
            title: 'Network Security Group - Deny Inbound by Default',
            language: 'json',
            code: `// NIST SP 800-145 IaaS: "The consumer has... possibly limited control
// of select networking components (e.g., host firewalls)."
{
  "name": "deny-all-inbound",
  "properties": {
    "priority": 4096,
    "direction": "Inbound",
    "access": "Deny",
    "protocol": "*",
    "sourceAddressPrefix": "*",
    "sourcePortRange": "*",
    "destinationAddressPrefix": "*",
    "destinationPortRange": "*"
  }
}`,
            source: 'NIST SP 800-145 - IaaS Consumer Control',
          },
          {
            title: 'Activity Log Diagnostic Setting (Measured Service)',
            language: 'json',
            code: `// NIST SP 800-145: "Resource usage can be monitored, controlled,
// and reported, providing transparency for both provider and consumer."
{
  "name": "activity-logs-to-storage",
  "properties": {
    "storageAccountId": "/subscriptions/{sub}/resourceGroups/{rg}/providers/Microsoft.Storage/storageAccounts/{name}",
    "logs": [{
      "category": "Administrative",
      "enabled": true,
      "retentionPolicy": {
        "enabled": true,
        "days": 365
      }
    }]
  }
}`,
            source: 'NIST SP 800-145 - Measured Service',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-144: Guidelines on Security and Privacy in Public Cloud Computing',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-144/final',
        summary: 'NIST SP 800-144 Executive Summary: "Carefully plan the security and privacy aspects of cloud computing solutions before engaging them." §4.3: "Trust must be established between the organization and the cloud provider. Assurances furnished by the cloud provider to support security or privacy claims should be verified whenever possible through independent assessment." §4.5: "Identity and access management requires establishing trust in user identities and controlling access to resources based on the authenticated identity." §4.9: "Incident response in cloud computing requires close coordination between the organization and the cloud provider to effectively detect and investigate security incidents."',
        configExamples: [
          {
            title: 'Azure Key Vault - Per NIST SP 800-144 §4.7',
            language: 'json',
            code: `// NIST SP 800-144 §4.7: "Organizations should employ appropriate
// safeguards to protect data in transit and at rest."
{
  "properties": {
    "tenantId": "{tenant-id}",
    "sku": { "family": "A", "name": "premium" },
    "enableSoftDelete": true,
    "enablePurgeProtection": true,
    "enableRbacAuthorization": true,
    "publicNetworkAccess": "disabled"
  }
}`,
            source: 'NIST SP 800-144 §4.7 - Data Protection',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-125B: Secure Virtual Network Configuration',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-125b/final',
        summary: 'NIST SP 800-125B §3.1: "Virtual networks must provide traffic isolation equivalent to physically separate networks." §4.2: "Virtual network devices such as virtual switches and routers should be configured to restrict traffic between VMs based on security policy." Azure VNets and NSGs implement these virtualization security requirements.',
        configExamples: [
          {
            title: 'NSG Rule - Traffic Isolation (§3.1)',
            language: 'json',
            code: `// NIST SP 800-125B §3.1: "Virtual networks must provide traffic
// isolation equivalent to physically separate networks."
{
  "name": "isolate-db-tier",
  "properties": {
    "priority": 100,
    "direction": "Inbound",
    "access": "Allow",
    "protocol": "Tcp",
    "sourceAddressPrefix": "10.0.1.0/24",
    "sourcePortRange": "*",
    "destinationAddressPrefix": "10.0.2.0/24",
    "destinationPortRange": "1433"
  }
}`,
            source: 'NIST SP 800-125B §3.1 - Traffic Isolation',
          },
          {
            title: 'Application Security Group - Policy-Based Segmentation (§4.2)',
            language: 'json',
            code: `// NIST SP 800-125B §4.2: "Virtual network devices should be
// configured to restrict traffic between VMs based on security policy."
{
  "name": "web-to-app-rule",
  "properties": {
    "priority": 110,
    "direction": "Inbound",
    "access": "Allow",
    "protocol": "Tcp",
    "sourceApplicationSecurityGroups": [{"id": "/subscriptions/.../asg-web-tier"}],
    "destinationApplicationSecurityGroups": [{"id": "/subscriptions/.../asg-app-tier"}],
    "destinationPortRange": "8080"
  }
}`,
            source: 'NIST SP 800-125B §4.2 - VM Traffic Restriction',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Microsoft Cloud Security Benchmark',
        url: 'https://learn.microsoft.com/en-us/security/benchmark/azure/mcsb-network-security',
        summary: 'Official Azure security recommendations covering network security, identity, data protection, and more with automation guidance.',
        configExamples: [
          {
            title: 'GOOD: Azure RBAC Least Privilege Role Assignment',
            comparisonTitle: 'Azure RBAC Least Privilege Role Assignment',
            language: 'bash',
            code: `# GOOD: Assign minimal custom role with specific permissions
# Per MCSB PA-7: "Limit privileged access using just-in-time
# and just-enough-access principles"

# Create a custom role with read-only blob access
az role definition create --role-definition '{
  "Name": "Storage Blob Reader Custom",
  "Description": "Read-only access to specific container",
  "Actions": [
    "Microsoft.Storage/storageAccounts/blobServices/containers/read",
    "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read"
  ],
  "NotActions": [],
  "AssignableScopes": ["/subscriptions/{subscription-id}/resourceGroups/myRG"]
}'

# BAD: Using built-in Owner or Contributor at subscription level
# az role assignment create --role "Owner" --assignee user@domain.com --scope /subscriptions/{id}`,
            source: 'MCSB PA-7 - Admin privileges',
          },
          {
            title: 'BAD: Over-Permissive Network Security Group (AVOID)',
            comparisonTitle: 'Network Security Group Scope',
            language: 'json',
            code: `// BAD: NSG rule allowing all inbound traffic
// MCSB NS-1: "Establish network segmentation boundaries"
{
  "name": "AllowAll-INSECURE",
  "properties": {
    "priority": 100,
    "direction": "Inbound",
    "access": "Allow",
    "protocol": "*",
    "sourcePortRange": "*",
    "destinationPortRange": "*",
    "sourceAddressPrefix": "*",      // INSECURE: Any source
    "destinationAddressPrefix": "*"
  }
}

// GOOD: Specific allow rule with source restriction
{
  "name": "AllowHTTPS-FromVNet",
  "properties": {
    "priority": 100,
    "direction": "Inbound",
    "access": "Allow",
    "protocol": "Tcp",
    "sourcePortRange": "*",
    "destinationPortRange": "443",
    "sourceAddressPrefix": "VirtualNetwork",
    "destinationAddressPrefix": "10.0.1.0/24"
  }
}`,
            source: 'MCSB NS-1 - Network segmentation',
          },
          {
            title: 'GOOD: Azure Policy for Security Compliance',
            language: 'bash',
            code: `# Enable Microsoft Cloud Security Benchmark policy initiative
# MCSB GS-1: "Define security strategy and governance"

# Assign the MCSB initiative to a subscription
az policy assignment create \\
  --name "MCSB-Initiative" \\
  --display-name "Microsoft Cloud Security Benchmark" \\
  --policy-set-definition "/providers/Microsoft.Authorization/policySetDefinitions/1f3afdf9-d0c9-4c3d-847f-89da613e70a8" \\
  --scope "/subscriptions/{subscription-id}"

# Check compliance status
az policy state summarize \\
  --policy-set-definition "/providers/Microsoft.Authorization/policySetDefinitions/1f3afdf9-d0c9-4c3d-847f-89da613e70a8"`,
            source: 'MCSB GS-1 - Security governance',
          },
          {
            title: 'GOOD: Microsoft Defender for Cloud Security Posture',
            language: 'bash',
            code: `# Enable Defender for Cloud enhanced security features
# MCSB LT-1: "Enable threat detection capabilities"

# Enable Defender for all resource types
az security pricing create --name "VirtualMachines" --tier "Standard"
az security pricing create --name "StorageAccounts" --tier "Standard"
az security pricing create --name "KeyVaults" --tier "Standard"

# List security recommendations
az security assessment list \\
  --query "[?status.code=='Unhealthy'].{Name:displayName,Severity:metadata.severity,Resource:resourceDetails.id}" \\
  -o table

# Export security alerts for SIEM integration
az security alert list \\
  --query "[?alertType!=null].{Alert:alertDisplayName,Severity:severity,Status:status}" \\
  -o table`,
            source: 'MCSB LT-1 - Threat detection',
          },
          {
            title: 'BAD: Legacy Authentication Not Blocked (AVOID)',
            comparisonTitle: 'Legacy Authentication Blocking',
            language: 'json',
            code: `// BAD: Conditional Access policy that doesn't block legacy auth
// Per Microsoft: "Attackers exploit weaknesses in older protocols
// every day, particularly for password spray attacks"
{
  "displayName": "Incomplete MFA Policy",
  "state": "enabled",
  "conditions": {
    "users": { "includeUsers": ["All"] },
    "applications": { "includeApplications": ["All"] }
    // MISSING: clientAppTypes filter!
    // Legacy protocols (IMAP, POP3, SMTP) bypass MFA entirely
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": ["mfa"]
  }
}

// Attack vector: Password spray via legacy IMAP/POP3
// - MFA not triggered for legacy auth
// - Attackers use leaked credentials
// - Account compromise bypasses "MFA required" policy`,
            source: 'Microsoft Azure Best Practices - Block Legacy Auth',
          },
          {
            title: 'BAD: Global Admin Without PIM (AVOID)',
            comparisonTitle: 'Privileged Role Activation',
            language: 'bash',
            code: `# BAD: Permanent Global Admin assignment
# Per Microsoft: "Lower exposure of privileged accounts...
# Implement just-in-time (JIT) access"

# WRONG: Permanent privileged role assignment
az ad user create --display-name "Admin User" --user-principal-name admin@contoso.com
az role assignment create \\
  --role "Global Administrator" \\
  --assignee admin@contoso.com
  # No time limit - permanent admin access!

# Problems:
# - Admin account is always privileged (24/7 attack surface)
# - No approval required for privilege use
# - No audit trail of when/why privileges were activated
# - Standing access violates least privilege principle

# GOOD: Use Privileged Identity Management (PIM)
# - Eligible roles require activation
# - Time-limited access (e.g., 8 hours max)
# - Approval workflow for critical roles
# - Full audit trail of privilege activation`,
            source: 'Microsoft Azure Best Practices - Privileged Access',
          },
          {
            title: 'BAD: Syncing Privileged On-Prem Accounts (AVOID)',
            comparisonTitle: 'Privileged Account Sync Scope',
            language: 'bash',
            code: `# BAD: Syncing highly privileged AD accounts to cloud
# Per Microsoft: "Don't synchronize accounts to Microsoft Entra ID
# that have high privileges in your existing Active Directory"

# WRONG: Domain Admins synced to Entra ID
# Entra Connect syncs these privileged accounts:
# - Domain Admins -> Cloud access
# - Enterprise Admins -> Cloud access
# - Schema Admins -> Cloud access

# Attack path:
# 1. Attacker compromises on-prem Domain Admin
# 2. Credential synced to cloud via password hash sync
# 3. Attacker pivots to Azure/M365 with admin access
# 4. Full cloud compromise from on-prem breach

# This creates a "cloud-to-on-premises pivot" risk
# Per Microsoft: "This could create a major incident"

# GOOD: Filter privileged accounts from sync
# Use Entra Connect filtering to exclude:
# - Domain Admins group members
# - All accounts in OU=PrivilegedAccounts
# - Service accounts with high privileges
# Create cloud-only admin accounts instead`,
            source: 'Microsoft Azure Best Practices - Hybrid Identity',
          },
          {
            title: 'GOOD: Entra ID Conditional Access - Block Legacy Auth',
            comparisonTitle: 'Entra ID Conditional Access - Block Legacy Auth',
            language: 'json',
            code: `// GOOD: Explicitly block legacy authentication protocols
// Per Microsoft: "Configure Conditional Access to block legacy protocols"
{
  "displayName": "Block Legacy Authentication",
  "state": "enabled",
  "conditions": {
    "users": { "includeUsers": ["All"] },
    "applications": { "includeApplications": ["All"] },
    "clientAppTypes": [
      "exchangeActiveSync",
      "other"
    ]
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": ["block"]
  }
}

// Also create phishing-resistant MFA policy:
{
  "displayName": "Require Phishing-Resistant MFA for Admins",
  "conditions": {
    "users": { "includeRoles": ["Global Administrator", "Privileged Role Administrator"] }
  },
  "grantControls": {
    "authenticationStrength": {
      "id": "phishing-resistant"  // FIDO2, Windows Hello, Passkeys
    }
  }
}`,
            source: 'Microsoft Azure Best Practices - Zero Trust Identity',
          },
          {
            title: 'CLI: Find Public Storage Accounts (CIS 3.7)',
            language: 'bash',
            code: `# Find storage accounts with public blob access
az storage account list \\
  --query "[?allowBlobPublicAccess==\`true\`].{Name:name,RG:resourceGroup}" \\
  -o table`,
            source: 'CIS Azure Benchmark v2.0 - Control 3.7',
          },
          {
            title: 'CLI: List Defender Recommendations',
            language: 'bash',
            code: `# Get unhealthy security assessments
az security assessment list \\
  --query "[?status.code=='Unhealthy'].{Name:displayName,Severity:status.severity}" \\
  -o table`,
            source: 'Microsoft Defender for Cloud',
          },
        ],
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4 (CCM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM DSP (Data Security & Privacy): "Mechanisms for data classification, handling and labeling shall be defined." CCM IVS-01: "The hypervisor, host OS, and virtual machines shall be hardened to an industry standard." CCM CEK (Cryptography, Encryption & Key Management): "Cryptographic key management shall be established." Azure services map to CCM cloud security domains. Source: CSA Cloud Controls Matrix v4.0.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Cloud Security',
        url: 'https://www.aicpa-cima.com/resources/download/mapping-2017-trust-services-criteria-to-nist-csf',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets." CC6.6: "The entity implements logical access security measures to protect against threats from sources outside its system boundaries." CC7.2: "The entity monitors system components for anomalies." Azure Defender and NSGs implement SOC 2 access and monitoring requirements. Source: AICPA TSC-NIST Mapping.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 - Cloud & Network Security',
        url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog',
        summary: 'ISO 27001:2022 A.5.23: "Information security requirements for cloud services shall be established." A.8.20: "Network controls shall be implemented to protect information in systems and applications." A.8.21: "Security of network services shall be identified and documented in agreements." Azure implements ISO 27001 controls through Azure Policy and Defender. Source: NIST OLIR Informative Reference Catalog.',
      },
    ],

    commands: [
      {
        description: 'List all Azure AD users',
        command: 'az ad user list --query "[].{Name:displayName,UPN:userPrincipalName,Enabled:accountEnabled}" -o table',
        type: 'cli',
      },
      {
        description: 'Check subscription security contacts',
        command: 'az security contact list -o table',
        type: 'cli',
      },
      {
        description: 'List role assignments at subscription level',
        command: 'az role assignment list --all --query "[].{Principal:principalName,Role:roleDefinitionName,Scope:scope}" -o table',
        type: 'cli',
      },
      {
        description: 'Check for public storage accounts',
        command: 'az storage account list --query "[?allowBlobPublicAccess==\\`true\\`].{Name:name,ResourceGroup:resourceGroup}" -o table',
        type: 'cli',
      },
      {
        description: 'Get Defender for Cloud recommendations',
        command: 'az security assessment list --query "[?status.code==\'Unhealthy\'].{Name:displayName,Severity:status.severity}" -o table',
        type: 'cli',
      },
      {
        description: 'List network security groups',
        command: 'az network nsg list --query "[].{Name:name,RG:resourceGroup,Location:location}" -o table',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-2', 'AC-3', 'AC-6', 'AU-2', 'AU-6', 'CM-2', 'CM-6', 'IA-2', 'IA-5', 'SC-7', 'SC-8'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-2', 'AC-3', 'AU-2', 'AU-6', 'CM-2', 'IA-2', 'SC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['1.1', '3.3', '4.1', '5.1', '5.4', '6.1', '6.3', '8.2', '12.1'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '2.2', '7.1', '8.2', '8.3', '10.2'] },
    ],

    relatedTechnologies: ['aws', 'gcp', 'entra-id', 'splunk'],
  },

  {
    id: 'gcp',
    name: 'Google Cloud Platform',
    category: 'cloud',
    vendor: 'Google LLC',
    description: 'Cloud platform with strong container and data analytics capabilities, built on Google infrastructure',
    officialUrl: 'https://cloud.google.com/security',

    authoritativeSources: [
      {
        type: 'cis',
        title: 'CIS Google Cloud Platform Foundation Benchmark v4.0',
        url: 'https://www.cisecurity.org/benchmark/google_cloud_computing_platform',
        summary: 'Security baseline for GCP projects. Covers IAM, logging, networking, VMs, Cloud Storage, BigQuery, and GKE configurations.',
        configExamples: [
          {
            title: 'Cloud Storage - Uniform Bucket-Level Access',
            language: 'json',
            code: `{
  "name": "secure-bucket",
  "iamConfiguration": {
    "uniformBucketLevelAccess": {
      "enabled": true
    },
    "publicAccessPrevention": "enforced"
  },
  "encryption": {
    "defaultKmsKeyName": "projects/PROJECT/locations/LOCATION/keyRings/RING/cryptoKeys/KEY"
  }
}`,
            source: 'CIS GCP Benchmark v4.0 - 5.1',
          },
          {
            title: 'VPC Firewall Rule - Deny All Ingress',
            language: 'yaml',
            code: `# Terraform HCL
resource "google_compute_firewall" "deny-all-ingress" {
  name    = "deny-all-ingress"
  network = "default"
  priority = 65534

  deny {
    protocol = "all"
  }

  source_ranges = ["0.0.0.0/0"]
  direction     = "INGRESS"
}`,
            source: 'CIS GCP Benchmark v4.0 - 3.6',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Google Cloud Security Best Practices',
        url: 'https://cloud.google.com/security/best-practices',
        summary: 'Official security guidance including IAM, encryption, network security, and compliance considerations. Covers BeyondCorp zero trust, Security Command Center, and enterprise foundations blueprint.',
        configExamples: [
          {
            title: 'Organization Policy - Domain Restricted Sharing',
            language: 'json',
            code: `{
  "constraint": "constraints/iam.allowedPolicyMemberDomains",
  "listPolicy": {
    "allowedValues": [
      "C0xxxxxxx"
    ],
    "deniedValues": []
  }
}`,
            source: 'GCP Organization Policy Best Practices',
          },
          {
            title: 'GOOD: IAM Least Privilege Service Account',
            comparisonTitle: 'IAM Least Privilege Service Account',
            language: 'json',
            code: `// GOOD: Service account with specific, minimal permissions
// Per Google Security Best Practices: "Use the principle of least privilege"
{
  "bindings": [
    {
      "role": "roles/storage.objectViewer",
      "members": ["serviceAccount:app-reader@project.iam.gserviceaccount.com"]
    }
  ]
}

// BAD: Over-privileged service account (AVOID)
{
  "bindings": [
    {
      "role": "roles/owner",  // INSECURE - grants full control
      "members": ["serviceAccount:app@project.iam.gserviceaccount.com"]
    }
  ]
}`,
            source: 'GCP IAM Best Practices',
          },
          {
            title: 'BAD: Public Cloud Storage Bucket (AVOID)',
            comparisonTitle: 'Cloud Storage Exposure',
            language: 'bash',
            code: `# BAD: Public bucket with allUsers access
# This exposes data to the entire internet!
gsutil iam ch allUsers:objectViewer gs://my-bucket

# Check for public buckets (security audit command):
gsutil iam get gs://my-bucket | grep -E "(allUsers|allAuthenticatedUsers)"

# GOOD: Remove public access
gsutil iam ch -d allUsers:objectViewer gs://my-bucket
gsutil uniformbucketlevelaccess set on gs://my-bucket

# Verify bucket is not public:
gcloud storage buckets describe gs://my-bucket --format="value(iamConfiguration.publicAccessPrevention)"`,
            source: 'CIS GCP Benchmark - Storage Security',
          },
          {
            title: 'GOOD: Enable Security Command Center',
            language: 'bash',
            code: `# Enable Security Command Center for threat detection
gcloud services enable securitycenter.googleapis.com

# List active security findings
gcloud scc findings list ORGANIZATION_ID \\
  --source=ORGANIZATION_ID/sources/- \\
  --filter="state=ACTIVE AND severity>=HIGH"

# Enable Web Security Scanner for web apps
gcloud services enable websecurityscanner.googleapis.com`,
            source: 'GCP Security Command Center Best Practices',
          },
          {
            title: 'BAD: Using Basic Roles in Production (AVOID)',
            comparisonTitle: 'IAM Role Granularity',
            language: 'bash',
            code: `# BAD: Basic roles grant thousands of permissions across all GCP services
# Per Google IAM Best Practices: "In production environments, do not
# grant basic roles unless there is no alternative."

# BAD: Granting Editor role - overly permissive!
gcloud projects add-iam-policy-binding PROJECT_ID \\
  --member="user:dev@example.com" \\
  --role="roles/editor"  # INSECURE: Too many permissions!

# BAD: Granting Owner role - highest risk!
gcloud projects add-iam-policy-binding PROJECT_ID \\
  --member="serviceAccount:app@project.iam.gserviceaccount.com" \\
  --role="roles/owner"  # CRITICAL: Never use for service accounts!

# GOOD: Use specific predefined or custom roles instead
gcloud projects add-iam-policy-binding PROJECT_ID \\
  --member="user:dev@example.com" \\
  --role="roles/storage.objectViewer"  # Specific, minimal permissions`,
            source: 'GCP IAM Security Best Practices - Least Privilege',
          },
          {
            title: 'BAD: Service Account Keys (AVOID)',
            comparisonTitle: 'Service Account Credential Type',
            language: 'bash',
            code: `# BAD: Creating service account keys - security risk!
# Per Google: "Avoid using service account keys if another
# option is available. Service account keys are a security risk
# if not managed correctly."

# BAD: Creating downloadable key file
gcloud iam service-accounts keys create key.json \\
  --iam-account=app@project.iam.gserviceaccount.com
# Risk: Keys can be leaked, never expire by default, hard to track

# GOOD: Use Workload Identity for GKE instead
gcloud container clusters update CLUSTER_NAME \\
  --workload-pool=PROJECT_ID.svc.id.goog

# GOOD: Use OIDC federation for external workloads
gcloud iam workload-identity-pools create "github-pool" \\
  --location="global" \\
  --description="GitHub Actions OIDC"

# If keys must be used, implement rotation:
# 1. Create new key
# 2. Update applications
# 3. Disable old key
# 4. Delete old key after verification`,
            source: 'GCP IAM Security - Service Account Keys',
          },
          {
            title: 'GOOD: Conditional IAM Bindings (Temporary Access)',
            comparisonTitle: 'Conditional IAM Bindings',
            language: 'hcl',
            code: `# GOOD: Grant temporary access that expires automatically
# Per Google: "Use conditional role bindings to let access expire
# automatically, and consider granting temporary elevated access."

resource "google_project_iam_binding" "temp_admin" {
  project = "my-project"
  role    = "roles/compute.admin"

  members = ["user:oncall@example.com"]

  condition {
    title       = "expires_after_2024"
    description = "Temporary admin access for incident response"
    expression  = "request.time < timestamp('2024-12-31T23:59:59Z')"
  }
}

# Alternative: Restrict to business hours only
resource "google_project_iam_binding" "business_hours" {
  project = "my-project"
  role    = "roles/bigquery.dataViewer"

  members = ["user:analyst@example.com"]

  condition {
    title      = "business_hours_only"
    expression = "request.time.getHours('America/New_York') >= 9 && request.time.getHours('America/New_York') < 17"
  }
}`,
            source: 'GCP IAM - Conditional Role Bindings',
          },
          {
            title: 'CLI: Check Public Bucket Access (CIS 5.1)',
            language: 'bash',
            code: `# Check if bucket has public access
gsutil iam get gs://BUCKET_NAME | grep -E "(allUsers|allAuthenticatedUsers)"
gcloud storage buckets describe gs://BUCKET_NAME \\
  --format="value(iamConfiguration.publicAccessPrevention)"`,
            source: 'CIS GCP Benchmark v4.0 - Control 5.1',
          },
          {
            title: 'CLI: List Service Account Keys (CIS 1.4)',
            language: 'bash',
            code: `# Find user-managed service account keys (avoid these)
gcloud iam service-accounts keys list \\
  --iam-account=SA_EMAIL --filter="keyType=USER_MANAGED"`,
            source: 'CIS GCP Benchmark v4.0 - Control 1.4',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-144: Guidelines on Security and Privacy in Public Cloud Computing',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-144/final',
        summary: 'NIST SP 800-144 Executive Summary: "Carefully plan the security and privacy aspects of cloud computing solutions before engaging them." §3.2: "Assurances furnished by the cloud provider to support security or privacy claims should be verified whenever possible through independent assessment." §4.4: "Organizations should specify data backup and recovery requirements, and determine whether the cloud provider\'s backup capabilities are adequate." §4.6: "Data encryption can help mitigate data confidentiality and integrity risks." GCP implements these through Cloud KMS, Cloud Storage encryption, and comprehensive audit logging.',
        configExamples: [
          {
            title: 'Cloud KMS Encryption - Per NIST SP 800-144 §4.6',
            language: 'hcl',
            code: `# NIST SP 800-144 §4.6: "Data encryption can help mitigate
# data confidentiality and integrity risks."
resource "google_kms_key_ring" "main" {
  name     = "security-keyring"
  location = "us-central1"
}

resource "google_kms_crypto_key" "main" {
  name            = "data-encryption-key"
  key_ring        = google_kms_key_ring.main.id
  rotation_period = "7776000s"  # 90 days
  purpose         = "ENCRYPT_DECRYPT"
}`,
            source: 'NIST SP 800-144 §4.6 - Data Encryption',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-145: Cloud Computing Definition (GCP Context)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-145/final',
        summary: 'NIST defines "Resource pooling: The provider\'s computing resources are pooled to serve multiple consumers using a multi-tenant model." GCP provides IaaS (Compute Engine), PaaS (App Engine), and SaaS (Workspace). Shared responsibility applies.',
        configExamples: [
          {
            title: 'Audit Logging Configuration (Measured Service)',
            language: 'json',
            code: `// NIST SP 800-145: "Resource usage can be monitored, controlled,
// and reported, providing transparency for both provider and consumer."
{
  "auditConfigs": [
    {
      "service": "allServices",
      "auditLogConfigs": [
        { "logType": "ADMIN_READ" },
        { "logType": "DATA_READ" },
        { "logType": "DATA_WRITE" }
      ]
    }
  ]
}`,
            source: 'NIST SP 800-145 - Measured Service',
          },
          {
            title: 'IAM Custom Role - Least Privilege (IaaS Control)',
            language: 'json',
            code: `// NIST SP 800-145 IaaS: "The consumer has control over operating systems,
// storage, and deployed applications."
{
  "title": "Storage Reader",
  "description": "Read-only access to Cloud Storage",
  "stage": "GA",
  "includedPermissions": [
    "storage.buckets.get",
    "storage.buckets.list",
    "storage.objects.get",
    "storage.objects.list"
  ]
}`,
            source: 'NIST SP 800-145 - IaaS Consumer Control',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-57 Part 1 Rev. 5: Key Management (Cloud KMS)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/final',
        summary: '§5.3.6: "Keys should have a limited cryptoperiod." §6.2: "Secret keys require confidentiality protection during transit and storage." Google Cloud KMS provides automatic key rotation, HSM-backed key storage, and key versioning for compliance.',
        configExamples: [
          {
            title: 'Cloud KMS Key with Rotation (§5.3.6)',
            language: 'hcl',
            code: `# NIST SP 800-57 §5.3.6: "Keys should have a limited
# cryptoperiod to limit the amount of data protected by a single key."
resource "google_kms_crypto_key" "main" {
  name            = "encryption-key"
  key_ring        = google_kms_key_ring.main.id
  rotation_period = "7776000s"  # 90 days per NIST guidance

  version_template {
    algorithm        = "GOOGLE_SYMMETRIC_ENCRYPTION"
    protection_level = "HSM"  # Hardware security module
  }

  lifecycle {
    prevent_destroy = true
  }
}`,
            source: 'NIST SP 800-57 §5.3.6 - Key Rotation',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-144: Guidelines on Security and Privacy in Public Cloud Computing',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-144/final',
        summary: 'NIST SP 800-144 §4.4: "Understanding the cloud architecture is essential to understand the security boundaries and mechanisms." §4.6: "Software isolation is critical in multi-tenant environments to prevent data leakage between tenants." §5.2: "Organizations should perform due diligence when selecting cloud providers, assessing their security posture and compliance certifications."',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-125B: Secure Virtual Network Configuration',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-125b/final',
        summary: 'NIST SP 800-125B §3.1: "Virtual networks must provide traffic isolation equivalent to physically separate networks." §4.3: "Deny-by-default policies should be implemented where traffic is blocked unless explicitly allowed." GCP VPC firewall rules and network policies implement these virtual network security requirements.',
        configExamples: [
          {
            title: 'VPC Firewall Rule - Deny-by-Default (§4.3)',
            language: 'hcl',
            code: `# NIST SP 800-125B §4.3: "Deny-by-default policies should be
# implemented where traffic is blocked unless explicitly allowed."
resource "google_compute_firewall" "allow_internal" {
  name    = "allow-internal-only"
  network = google_compute_network.vpc.name

  allow {
    protocol = "tcp"
    ports    = ["443", "8080"]
  }

  # Only allow traffic from internal sources
  source_ranges = ["10.0.0.0/8"]
  target_tags   = ["app-tier"]
  priority      = 1000
}

resource "google_compute_firewall" "deny_all_ingress" {
  name    = "deny-all-ingress"
  network = google_compute_network.vpc.name
  deny { protocol = "all" }
  source_ranges = ["0.0.0.0/0"]
  priority      = 65534
}`,
            source: 'NIST SP 800-125B §4.3 - Default Deny Policies',
          },
          {
            title: 'VPC Service Controls - Network Isolation (§3.1)',
            language: 'hcl',
            code: `# NIST SP 800-125B §3.1: "Virtual networks must provide traffic
# isolation equivalent to physically separate networks."
resource "google_access_context_manager_service_perimeter" "secure" {
  parent = "accessPolicies/\${var.access_policy_id}"
  name   = "accessPolicies/\${var.access_policy_id}/servicePerimeters/secure_perimeter"
  title  = "Secure Data Perimeter"

  status {
    resources = ["projects/\${var.project_number}"]
    restricted_services = [
      "storage.googleapis.com",
      "bigquery.googleapis.com"
    ]
    vpc_accessible_services {
      enable_restriction = true
      allowed_services   = ["storage.googleapis.com"]
    }
  }
}`,
            source: 'NIST SP 800-125B §3.1 - Traffic Isolation',
          },
        ],
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4 (CCM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IVS-04: "Segmented network environments shall isolate and control traffic flows." CCM IAM-02: "Strong authentication mechanisms shall be implemented." CCM SEF (Security Incident Management): "Security incident management processes shall be established." GCP services map to CCM cloud security controls. Source: CSA Cloud Controls Matrix v4.0.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Cloud Infrastructure',
        url: 'https://www.aicpa-cima.com/resources/download/mapping-2017-trust-services-criteria-to-nist-csf',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets." CC6.6: "Logical access security measures protect against threats from sources outside system boundaries." CC7.1: "The entity uses detection and monitoring procedures." GCP Security Command Center and VPC firewall rules implement SOC 2 requirements. Source: AICPA TSC-NIST Mapping.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 - Cloud Security Controls',
        url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog',
        summary: 'ISO 27001:2022 A.5.23: "Information security requirements for cloud services shall be established." A.8.22: "Networks shall be segregated based on types of information services." A.8.16: "Monitoring activities shall include activities to detect unauthorized processing." GCP supports ISO 27001 through native security controls. Source: NIST OLIR Informative Reference Catalog.',
      },
    ],

    commands: [
      {
        description: 'List all IAM policies for project',
        command: 'gcloud projects get-iam-policy PROJECT_ID --format=json',
        type: 'cli',
      },
      {
        description: 'Check for public Cloud Storage buckets',
        command: 'gsutil ls | xargs -I {} gsutil iam get {} 2>/dev/null | grep -i allUsers',
        type: 'cli',
      },
      {
        description: 'List service accounts and keys',
        command: 'gcloud iam service-accounts list --format="table(email,displayName)"',
        type: 'cli',
      },
      {
        description: 'Check VPC firewall rules for 0.0.0.0/0',
        command: 'gcloud compute firewall-rules list --filter="sourceRanges=0.0.0.0/0" --format="table(name,direction,allowed)"',
        type: 'cli',
      },
      {
        description: 'Verify audit logging is enabled',
        command: 'gcloud projects get-iam-policy PROJECT_ID --format=json | jq ".auditConfigs"',
        type: 'cli',
      },
      {
        description: 'List Security Command Center findings',
        command: 'gcloud scc findings list ORGANIZATION_ID --filter="state=ACTIVE" --limit=10',
        type: 'cli',
      },
      {
        description: 'Check for overly permissive IAM roles',
        command: 'gcloud projects get-iam-policy PROJECT_ID --format=json | jq \'.bindings[] | select(.role | contains("Owner") or contains("Editor"))\'',
        type: 'cli',
      },
      {
        description: 'List unused service account keys',
        command: 'gcloud iam service-accounts keys list --iam-account=SA_EMAIL --format="table(name,validAfterTime,validBeforeTime)"',
        type: 'cli',
      },
      {
        description: 'Check Cloud KMS key rotation',
        command: 'gcloud kms keys describe KEY_NAME --keyring=KEYRING --location=LOCATION --format="value(rotationPeriod,nextRotationTime)"',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-2', 'AC-3', 'AC-6', 'AU-2', 'AU-6', 'CM-2', 'CM-6', 'IA-2', 'IA-5', 'SC-7'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-2', 'AC-3', 'AU-2', 'AU-6', 'CM-2', 'IA-2', 'SC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['1.1', '3.3', '4.1', '5.1', '5.4', '6.1', '6.3', '8.2', '12.1'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '2.2', '7.1', '8.2', '10.2'] },
    ],

    relatedTechnologies: ['aws', 'azure', 'kubernetes', 'istio'],
  },

  // ============================================
  // DevSecOps
  // ============================================
  {
    id: 'github-actions',
    name: 'GitHub Actions',
    category: 'devsecops',
    vendor: 'GitHub, Inc. (Microsoft)',
    description: 'CI/CD platform for automating build, test, and deployment workflows with native GitHub integration',
    officialUrl: 'https://docs.github.com/en/actions',
    authoritativeSources: GITHUB_ACTIONS_SOURCES,
    commands: GITHUB_ACTIONS_COMMANDS,
    controlMappings: GITHUB_ACTIONS_CONTROL_MAPPINGS,
    tools: GITHUB_ACTIONS_TOOLS,
    playbook: GITHUB_ACTIONS_PLAYBOOK,
  },

  {
    id: 'snyk',
    name: 'Snyk',
    category: 'devsecops',
    vendor: 'Snyk Ltd.',
    description: 'Developer-first security platform for vulnerability scanning across code, dependencies, containers, and IaC',
    officialUrl: 'https://docs.snyk.io/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-218: Secure Software Development Framework (SSDF)',
        url: 'https://csrc.nist.gov/pubs/sp/800/218/final',
        summary: 'NIST SSDF Executive Summary: "Few software development life cycle (SDLC) models explicitly address software security in detail, so secure software development practices usually need to be added to each SDLC model to ensure that the software being developed is well-secured." PW.4.1: "Acquire and maintain well-secured software components from commercial, open-source, and other third-party developers for use by the organization\'s software." PW.4.4: "Build into the toolchain automatic detection of known vulnerabilities in software components... Verify that each component still meets the organization\'s security requirements." PW.7.2: "Use a static analysis tool to automatically check code for vulnerabilities and compliance with secure coding standards." RV.1.1: "Gather information from software acquirers, users, and public sources on potential vulnerabilities." Snyk implements SCA, SAST, and container scanning aligned with these SSDF requirements.',
        configExamples: [
          {
            title: '.snyk Policy File - Ignore Rules',
            language: 'yaml',
            code: `# .snyk - Snyk policy file
version: v1.25.0
ignore:
  SNYK-JS-LODASH-567746:
    - '*':
        reason: 'No direct exposure in our usage'
        expires: 2025-06-01T00:00:00.000Z
        created: 2024-01-15T00:00:00.000Z
patch: {}`,
            source: 'NIST SSDF PW.4 - Dependency Management',
          },
        ],
      },
      {
        type: 'owasp',
        title: 'OWASP Dependency-Check Project',
        url: 'https://owasp.org/www-project-dependency-check/',
        summary: 'Open source SCA reference project. Snyk provides commercial implementation with broader vulnerability database and fix guidance.',
        configExamples: [
          {
            title: 'Snyk CLI Configuration',
            language: 'json',
            code: `{
  "api": "https://api.snyk.io",
  "org": "your-org-id",
  "disableSuggestions": false,
  "enableDelta": true,
  "severity-threshold": "high"
}`,
            source: 'OWASP SCA Best Practices',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Snyk Security Documentation',
        url: 'https://docs.snyk.io/scan-with-snyk',
        summary: 'Official documentation for scanning configurations, CI/CD integrations, security policies, and remediation workflows.',
        configExamples: [
          {
            title: 'GitHub Actions Integration',
            language: 'yaml',
            code: `name: Snyk Security Scan
on: [push, pull_request]
jobs:
  snyk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Run Snyk to check for vulnerabilities
        uses: snyk/actions/node@master
        env:
          SNYK_TOKEN: \${{ secrets.SNYK_TOKEN }}
        with:
          args: --severity-threshold=high --fail-on=all`,
            source: 'Snyk CI/CD Integration Guide',
          },
          {
            title: 'Container Scanning with Base Image Recommendations',
            language: 'bash',
            code: `# Scan container with base image recommendations
snyk container test myapp:latest \\
  --file=Dockerfile \\
  --exclude-base-image-vulns \\
  --severity-threshold=high \\
  --json > snyk-container-results.json`,
            source: 'Snyk Container Security',
          },
          {
            title: 'BAD: Ignoring Vulnerabilities Without Expiration (AVOID)',
            comparisonTitle: 'Vulnerability Ignore Lifetimes',
            language: 'yaml',
            code: `# BAD: Permanent vulnerability ignores create security debt
# .snyk - DANGEROUS pattern that disables security checks indefinitely
version: v1.25.0
ignore:
  # WRONG: No expiration date means vuln is permanently ignored
  SNYK-JS-LODASH-567746:
    - '*':
        reason: 'Will fix later'
        # Missing 'expires' field - vulnerability ignored forever!

  # WRONG: Wildcard ignores all instances across all paths
  SNYK-JS-AXIOS-6032459:
    - '*':
        reason: 'Low priority'
        # No expiration + wildcard = security blind spot

# This pattern leads to:
# - Accumulating unpatched vulnerabilities
# - No audit trail of when ignores should be reviewed
# - Potential compliance violations (SOC 2, ISO 27001)`,
            source: 'Snyk Security - Ignore Policy Anti-patterns',
          },
          {
            title: 'BAD: Disabled Severity Threshold in CI/CD (AVOID)',
            comparisonTitle: 'CI Severity Thresholds',
            language: 'yaml',
            code: `# BAD: CI pipeline that doesn't fail on vulnerabilities
name: Insecure Build Pipeline
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Run Snyk (but ignore failures)
        uses: snyk/actions/node@master
        continue-on-error: true  # WRONG: Ignores ALL vulnerabilities!
        env:
          SNYK_TOKEN: \${{ secrets.SNYK_TOKEN }}
        # Missing --severity-threshold: reports but doesn't enforce
        # Missing --fail-on: vulnerabilities don't block deployment

# Result: Critical vulnerabilities can ship to production
# This violates NIST SSDF PW.4.4 and SOC 2 CC8.1`,
            source: 'Snyk CI/CD - Pipeline Security Anti-patterns',
          },
          {
            title: 'GOOD: Enforce Severity Threshold with Audit Trail',
            comparisonTitle: 'Vulnerability Severity Gates',
            language: 'yaml',
            code: `# GOOD: Properly configured CI/CD security gate
name: Secure Build Pipeline
on: [push, pull_request]
jobs:
  security-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run Snyk Security Scan
        uses: snyk/actions/node@master
        env:
          SNYK_TOKEN: \${{ secrets.SNYK_TOKEN }}
        with:
          # Fail on high/critical vulnerabilities
          args: >-
            --severity-threshold=high
            --fail-on=all
            --all-projects
            --detection-depth=4

      - name: Upload SARIF results
        uses: github/codeql-action/upload-sarif@v3
        if: always()  # Upload even on failure for audit
        with:
          sarif_file: snyk.sarif

      - name: Generate SBOM for compliance
        if: github.ref == 'refs/heads/main'
        run: |
          snyk sbom --format=cyclonedx1.4+json > sbom.json
        env:
          SNYK_TOKEN: \${{ secrets.SNYK_TOKEN }}`,
            source: 'Snyk CI/CD - Security Gate Best Practices',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-161r1: Cybersecurity Supply Chain Risk Management',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-161/rev-1/final',
        summary: 'NIST SP 800-161r1 §1: "Deployed software is typically a COTS product, which includes smaller COTS or open source software components developed or sourced at multiple tiers. Updates to software deployed across enterprises often fail to update the smaller COTS components with known vulnerabilities." §3.2: "Enterprises should ensure that products, including software or logic-bearing products, are supplied with a software bill of materials (SBOM) that complies with appropriate agency-approved protocols." Snyk provides software composition analysis aligned with C-SCRM requirements.',
        configExamples: [
          {
            title: 'SBOM Generation - Per NIST SP 800-161r1 §3.2',
            language: 'bash',
            code: `# NIST SP 800-161r1 §3.2: "Enterprises should ensure that products...
# are supplied with a software bill of materials (SBOM)"

# Generate SBOM in CycloneDX format
snyk sbom --format=cyclonedx1.4+json > sbom.json

# Generate SBOM in SPDX format
snyk sbom --format=spdx2.3+json > sbom-spdx.json

# Include all dependencies (transitive)
snyk sbom --all-projects --format=cyclonedx1.4+json`,
            source: 'NIST SP 800-161r1 §3.2 - SBOM Requirements',
          },
          {
            title: 'Open Source Component Scanning (§1)',
            language: 'yaml',
            code: `# NIST SP 800-161r1 §1: "Updates to software deployed across
# enterprises often fail to update the smaller COTS components
# with known vulnerabilities."
name: Supply Chain Security
on: [push, pull_request]
jobs:
  snyk-sca:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Scan open source dependencies
        uses: snyk/actions/node@master
        env:
          SNYK_TOKEN: \${{ secrets.SNYK_TOKEN }}
        with:
          args: --all-projects --detection-depth=4
      - name: Generate SBOM
        run: snyk sbom --format=cyclonedx1.4+json > sbom.json
      - uses: actions/upload-artifact@v4
        with:
          name: sbom
          path: sbom.json`,
            source: 'NIST SP 800-161r1 §1 - Component Vulnerability Management',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Change Management (CC8.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC8.1: "The entity authorizes, designs, develops or acquires, configures, documents, tests, approves, and implements changes to infrastructure, data, software, and procedures to meet its objectives." Snyk integrates with development workflows to automatically detect vulnerabilities in code changes before they are deployed, supporting CC8.1 requirements for testing and approving changes. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.8 - Management of Technical Vulnerabilities',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.8: "Information about technical vulnerabilities of information systems in use shall be obtained in a timely fashion, the organisation\'s exposure to such vulnerabilities shall be evaluated, and appropriate measures taken to address the associated risk." Snyk provides continuous vulnerability scanning and remediation guidance aligned with ISO 27001 vulnerability management requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.25 - Secure Development Life Cycle',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.25: "Rules for the secure development of software and systems shall be established and applied to developments within the organisation." Snyk integrates security testing directly into CI/CD pipelines, enabling organizations to implement secure development practices as required by ISO 27001 A.8.25. Source: ISO/IEC 27001:2022 Annex A.',
      },
    ],

    commands: [
      {
        description: 'Test project for vulnerabilities',
        command: 'snyk test',
        type: 'cli',
      },
      {
        description: 'Monitor project for new vulnerabilities',
        command: 'snyk monitor',
        type: 'cli',
      },
      {
        description: 'Scan container image',
        command: 'snyk container test IMAGE_NAME:TAG',
        type: 'cli',
      },
      {
        description: 'Test IaC files for misconfigurations',
        command: 'snyk iac test',
        type: 'cli',
      },
      {
        description: 'Scan code for security issues (SAST)',
        command: 'snyk code test',
        type: 'cli',
      },
      {
        description: 'Generate SBOM in CycloneDX format',
        command: 'snyk sbom --format=cyclonedx1.4+json',
        type: 'cli',
      },
      {
        description: 'Test with severity threshold',
        command: 'snyk test --severity-threshold=high --fail-on=all',
        type: 'cli',
      },
      {
        description: 'List all projects in org',
        command: 'snyk projects list --org=YOUR_ORG',
        type: 'cli',
      },
      {
        description: 'Test specific package',
        command: 'snyk test --package-manager=npm lodash@4.17.21',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['RA-5', 'SA-11', 'SA-15', 'SI-2', 'SI-7', 'CM-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['RA-5', 'SA-11', 'SI-2', 'SI-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['7.1', '7.2', '7.3', '7.4', '7.5', '16.1', '16.4'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['6.2', '6.3', '6.5', '11.3'] },
    ],

    relatedTechnologies: ['github-actions', 'sonarqube', 'docker'],
  },

  {
    id: 'sonarqube',
    name: 'SonarQube',
    category: 'devsecops',
    vendor: 'SonarSource SA',
    description: 'Code quality and security analysis platform with SAST, taint analysis, and compliance reporting',
    officialUrl: 'https://docs.sonarsource.com/sonarqube/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-218: Secure Software Development Framework (SSDF)',
        url: 'https://csrc.nist.gov/pubs/sp/800/218/final',
        summary: 'NIST SSDF Executive Summary: "Following such practices should help software producers reduce the number of vulnerabilities in released software, reduce the potential impact of the exploitation of undetected or unaddressed vulnerabilities, and address the root causes of vulnerabilities to prevent future recurrences." PW.7.1: "Determine whether code review or code analysis tools are used to find issues in code either in a fully automated way or in conjunction with a person." PW.7.2: "Use a static analysis tool to automatically check code for vulnerabilities and compliance with the organization\'s secure coding standards." PW.5.1: "Implement processes, tools, and techniques for detecting, preventing, and remediating vulnerabilities in the software." RV.1.2: "Review, analyze, and/or test the software\'s code to identify or confirm the presence of previously undetected vulnerabilities." SonarQube implements automated static analysis aligned with these SSDF requirements.',
        configExamples: [
          {
            title: 'sonar-project.properties - Security Configuration',
            language: 'ini',
            code: `# Project identification
sonar.projectKey=my-project
sonar.projectName=My Project
sonar.projectVersion=1.0

# Source and exclusions
sonar.sources=src
sonar.exclusions=**/test/**,**/node_modules/**

# Security-focused analysis
sonar.security.hotspots.excluded.paths=**/test/**
sonar.security.sanitizers=true

# Quality Gate
sonar.qualitygate.wait=true`,
            source: 'NIST SSDF PW.7 - Security Testing',
          },
        ],
      },
      {
        type: 'owasp',
        title: 'OWASP Code Review Guide',
        url: 'https://owasp.org/www-project-code-review-guide/',
        summary: 'Secure code review methodology. SonarQube automates detection of OWASP Top 10 vulnerabilities and provides remediation guidance.',
        configExamples: [
          {
            title: 'Quality Gate - Security Focused',
            language: 'json',
            code: `{
  "name": "Security Gate",
  "conditions": [
    {
      "metric": "security_rating",
      "op": "GT",
      "error": "1"
    },
    {
      "metric": "new_vulnerabilities",
      "op": "GT",
      "error": "0"
    },
    {
      "metric": "new_security_hotspots_reviewed",
      "op": "LT",
      "error": "100"
    }
  ]
}`,
            source: 'OWASP Code Review - Quality Gates',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'SonarQube Security Rules',
        url: 'https://docs.sonarsource.com/sonarqube-server/user-guide/rules/security-related-rules',
        summary: 'Security rules documentation covering CWE, OWASP, SANS Top 25 mappings with detection and remediation details.',
        configExamples: [
          {
            title: 'GitHub Actions CI Integration',
            language: 'yaml',
            code: `name: SonarQube Analysis
on: [push, pull_request]
jobs:
  sonarqube:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - name: SonarQube Scan
        uses: SonarSource/sonarqube-scan-action@v2
        env:
          SONAR_TOKEN: \${{ secrets.SONAR_TOKEN }}
          SONAR_HOST_URL: \${{ secrets.SONAR_HOST_URL }}
      - name: Quality Gate Check
        uses: SonarSource/sonarqube-quality-gate-action@v1
        timeout-minutes: 5
        env:
          SONAR_TOKEN: \${{ secrets.SONAR_TOKEN }}`,
            source: 'SonarQube CI/CD Integration',
          },
          {
            title: 'BAD: Disabled Security Rules (AVOID)',
            comparisonTitle: 'Security Rule Enforcement',
            language: 'ini',
            code: `# BAD: sonar-project.properties with security bypass
# NIST SSDF PW.7.2: "Use a static analysis tool to automatically
# check code for vulnerabilities"

sonar.projectKey=my-project

# WRONG: Disabling security issue detection entirely
sonar.issue.ignore.multicriteria=e1,e2,e3

# Ignoring SQL Injection - OWASP A03:2021
sonar.issue.ignore.multicriteria.e1.ruleKey=java:S3649
sonar.issue.ignore.multicriteria.e1.resourceKey=**/*

# Ignoring XSS - OWASP A03:2021
sonar.issue.ignore.multicriteria.e2.ruleKey=java:S5131
sonar.issue.ignore.multicriteria.e2.resourceKey=**/*

# Ignoring hardcoded credentials - CWE-798
sonar.issue.ignore.multicriteria.e3.ruleKey=java:S6437
sonar.issue.ignore.multicriteria.e3.resourceKey=**/*

# Result: Critical vulnerabilities deployed to production
# Violates NIST SSDF PW.7, SOC 2 CC8.1, ISO 27001 A.8.28`,
            source: 'SonarQube - Security Rule Anti-patterns',
          },
          {
            title: 'BAD: Weak Quality Gate (AVOID)',
            comparisonTitle: 'Quality Gate Strictness',
            language: 'json',
            code: `// BAD: Quality gate that allows vulnerabilities through
// Per NIST SSDF: "Implement processes, tools, and techniques
// for detecting, preventing, and remediating vulnerabilities"
{
  "name": "Permissive Gate",
  "conditions": [
    {
      "metric": "security_rating",
      "op": "GT",
      "error": "4"      // WRONG: Allows A-D security rating (only fails on E)
    },
    {
      "metric": "new_vulnerabilities",
      "op": "GT",
      "error": "10"     // WRONG: Allows up to 10 new vulns per PR!
    }
    // MISSING: new_security_hotspots_reviewed check
    // MISSING: coverage requirements
  ]
}

// This allows:
// - Code with known SQL injection
// - Critical XSS vulnerabilities
// - Hardcoded secrets
// All to pass and deploy to production`,
            source: 'SonarQube - Quality Gate Anti-patterns',
          },
          {
            title: 'BAD: Skipping Quality Gate in CI/CD (AVOID)',
            comparisonTitle: 'CI Quality Gate Enforcement',
            language: 'yaml',
            code: `# BAD: Pipeline that ignores SonarQube results
name: Insecure Pipeline
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: SonarQube Scan
        uses: SonarSource/sonarqube-scan-action@v2
        continue-on-error: true  # WRONG: Ignores scan failures!
        env:
          SONAR_TOKEN: \${{ secrets.SONAR_TOKEN }}

      # MISSING: Quality gate check step entirely!
      # Vulnerabilities detected but never block deployment

      - name: Deploy anyway
        run: ./deploy.sh  # Deploys regardless of security issues

# Result: Security scanning is theater - findings ignored
# Violates NIST SSDF PW.5.1, SOC 2 CC8.1`,
            source: 'SonarQube CI/CD - Pipeline Anti-patterns',
          },
          {
            title: 'GOOD: Strict Security Quality Gate',
            comparisonTitle: 'Strict Security Quality Gate',
            language: 'json',
            code: `// GOOD: Quality gate that enforces security standards
// Per NIST SSDF PW.5.1: "Implement processes for detecting,
// preventing, and remediating vulnerabilities"
{
  "name": "Security-First Gate",
  "conditions": [
    {
      "metric": "security_rating",
      "op": "GT",
      "error": "1"        // Fail if worse than A rating
    },
    {
      "metric": "new_vulnerabilities",
      "op": "GT",
      "error": "0"        // Zero tolerance for new vulns
    },
    {
      "metric": "new_security_hotspots_reviewed",
      "op": "LT",
      "error": "100"      // All hotspots must be reviewed
    },
    {
      "metric": "new_coverage",
      "op": "LT",
      "error": "80"       // 80% coverage on new code
    },
    {
      "metric": "new_duplicated_lines_density",
      "op": "GT",
      "error": "3"        // Max 3% duplication
    }
  ]
}`,
            source: 'SonarQube - Security-First Quality Gate',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Change Management (CC8.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC8.1: "The entity authorizes, designs, develops or acquires, configures, documents, tests, approves, and implements changes to infrastructure, data, software, and procedures to meet its objectives." SonarQube Quality Gates enforce testing and approval of code changes before deployment, directly supporting CC8.1 change management requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.25 - Secure Development Life Cycle',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.25: "Rules for the secure development of software and systems shall be established and applied to developments within the organisation." SonarQube enforces secure coding standards through automated static analysis and quality gates, implementing ISO 27001 secure development requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.28 - Secure Coding',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.28: "Secure coding principles shall be applied to software development." SonarQube detects violations of secure coding practices including OWASP Top 10 vulnerabilities, CWE weaknesses, and SANS Top 25 errors, enabling organizations to enforce A.8.28 requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
    ],

    commands: [
      {
        description: 'Run SonarScanner analysis',
        command: 'sonar-scanner -Dsonar.projectKey=PROJECT_KEY -Dsonar.host.url=SONAR_URL -Dsonar.token=TOKEN',
        type: 'cli',
      },
      {
        description: 'Check project quality gate status',
        command: 'curl -u TOKEN: "SONAR_URL/api/qualitygates/project_status?projectKey=PROJECT_KEY"',
        type: 'api',
      },
      {
        description: 'Get security hotspots',
        command: 'curl -u TOKEN: "SONAR_URL/api/hotspots/search?projectKey=PROJECT_KEY"',
        type: 'api',
      },
      {
        description: 'List security vulnerabilities',
        command: 'curl -u TOKEN: "SONAR_URL/api/issues/search?projectKeys=PROJECT_KEY&types=VULNERABILITY"',
        type: 'api',
      },
      {
        description: 'Get security metrics',
        command: 'curl -u TOKEN: "SONAR_URL/api/measures/component?component=PROJECT_KEY&metricKeys=security_rating,vulnerabilities,security_hotspots"',
        type: 'api',
      },
      {
        description: 'Export OWASP report',
        command: 'curl -u TOKEN: "SONAR_URL/api/issues/search?projectKeys=PROJECT_KEY&owaspTop10-2021=a01,a02,a03" -o owasp-report.json',
        type: 'api',
      },
      {
        description: 'List CWE-mapped issues',
        command: 'curl -u TOKEN: "SONAR_URL/api/issues/search?projectKeys=PROJECT_KEY&cwe=79,89,22"',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['SA-11', 'SA-15', 'SI-10', 'SI-16', 'CM-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['SA-11', 'SA-15', 'SI-10'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['16.1', '16.2', '16.4', '16.6', '16.10', '16.12'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['6.2', '6.3', '6.5'] },
    ],

    relatedTechnologies: ['github-actions', 'snyk', 'terraform'],
  },

  {
    id: 'terraform',
    name: 'Terraform',
    category: 'devsecops',
    vendor: 'HashiCorp',
    description: 'Infrastructure as Code (IaC) tool for provisioning and managing cloud resources with state management and secrets handling',
    officialUrl: 'https://developer.hashicorp.com/terraform/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-218: Secure Software Development Framework (SSDF)',
        url: 'https://csrc.nist.gov/pubs/sp/800/218/final',
        summary: 'NIST SSDF PS.3.1: "Store all forms of code—including source code, executable code, and configuration-as-code—based on the principle of least privilege so that only authorized personnel, tools, services, etc. have access." PO.3.2: "Collect, safeguard, maintain, and share provenance data for all components of each software release." PW.6.1: "Create secure configurations for software development processes, tools, and infrastructure, including at least secure configuration of source code repository, security features of the development IDEs, and secrets management." Terraform state files should be secured following SSDF PS.3.1 principles.',
        configExamples: [
          {
            title: 'GOOD: Sensitive Variable Declaration (PS.3.1)',
            comparisonTitle: 'Sensitive Variable Declaration',
            language: 'hcl',
            code: `# NIST SSDF PS.3.1: "Store all forms of code—including source code,
# executable code, and configuration-as-code—based on the principle
# of least privilege."

# GOOD: Mark sensitive variables to redact from logs
variable "database_password" {
  description = "Password for the database instance"
  type        = string
  sensitive   = true  # Redacts from CLI output and HCP Terraform UI
}

variable "api_token" {
  description = "Short-lived API token for authentication"
  type        = string
  sensitive   = true
  ephemeral   = true  # Omits from state and plan files entirely
}

# Usage: Pass via environment variable TF_VAR_database_password`,
            source: 'NIST SSDF PS.3.1 - Secrets Management',
          },
          {
            title: 'BAD: Hardcoded Secrets in Configuration (AVOID)',
            comparisonTitle: 'Secret Source Configuration',
            language: 'hcl',
            code: `# BAD: Hardcoded credentials - stored in state file!
# NIST SSDF PS.3.1 violation: Secrets exposed in plaintext
resource "aws_db_instance" "main" {
  identifier = "my-database"
  engine     = "postgres"
  username   = "admin"
  password   = "SuperSecret123!"  # CRITICAL: Never hardcode passwords!
}

# BAD: Credentials in backend configuration
terraform {
  backend "s3" {
    access_key = "AKIAIOSFODNN7EXAMPLE"  # NEVER commit access keys!
    secret_key = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"  # NEVER!
  }
}

# WARNING: These values persist in:
# - .terraform/terraform.tfstate
# - Plan files (terraform plan -out=plan.tfplan)
# - State file (terraform.tfstate)`,
            source: 'NIST SSDF PS.3.1 Violation Examples',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'HashiCorp Terraform Security Best Practices',
        url: 'https://developer.hashicorp.com/terraform/language/manage-sensitive-data',
        summary: 'Official HashiCorp guidance: "Terraform state and plan files contain detailed information about your infrastructure, including resource attributes and metadata that can contain sensitive values. Treat your state file as sensitive data by excluding it from Git workflows and following security recommendations."',
        configExamples: [
          {
            title: 'GOOD: Remote Backend with Encryption',
            language: 'hcl',
            code: `# HashiCorp Best Practice: Store state remotely with encryption
# "Storing your state remotely can provide better security by
# letting you encrypt your state when it's at rest."

terraform {
  backend "s3" {
    bucket         = "my-terraform-state"
    key            = "prod/terraform.tfstate"
    region         = "us-east-1"
    encrypt        = true  # Enable server-side encryption
    dynamodb_table = "terraform-locks"  # Enable state locking

    # DON'T include credentials here!
    # Use: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY env vars
    # Or: AWS credentials file / IAM role
  }
}

# Alternative: Use partial configuration
# terraform init -backend-config="backend.hcl"`,
            source: 'HashiCorp State Security Best Practices',
          },
          {
            title: 'GOOD: Ephemeral Resources for Temporary Secrets',
            language: 'hcl',
            code: `# Terraform 1.10+: Ephemeral values omitted from state/plan
# "Ephemeral values are available at runtime, but Terraform
# omits them from state and plan files entirely."

ephemeral "random_password" "db_password" {
  length           = 16
  override_special = "!#$%&*()-_=+[]{}<>:?"
}

resource "aws_db_instance" "main" {
  identifier          = "my-database"
  engine              = "postgres"
  instance_class      = "db.t3.micro"
  allocated_storage   = 20
  username            = "admin"
  skip_final_snapshot = true

  # Write-only argument: value sent but not stored
  password_wo         = ephemeral.random_password.db_password.result
  password_wo_version = 1
}

# Result: Password is never stored in state file!`,
            source: 'HashiCorp Ephemeral Resources Documentation',
          },
          {
            title: 'BAD vs GOOD: Provider Credential Configuration',
            comparisonTitle: 'Provider Credential Configuration',
            language: 'hcl',
            code: `# BAD: Hardcoded credentials in provider block
provider "aws" {
  access_key = "«redacted:access-key-id»"  # INSECURE!
  secret_key = "«redacted:secret-key»" # INSECURE!
  region     = "us-east-1"
}

# GOOD: Use environment variables or IAM roles
provider "aws" {
  region = "us-east-1"
  # Credentials resolved from (in order):
  # 1. Environment: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
  # 2. Shared credentials file: ~/.aws/credentials
  # 3. IAM role (EC2 instance profile, ECS task role, etc.)
}

# GOOD: Use ephemeral variable for short-lived tokens
variable "api_token" {
  type      = string
  sensitive = true
  ephemeral = true
}

provider "example" {
  api_token = var.api_token  # Ephemeral: not stored in state
}`,
            source: 'HashiCorp Provider Authentication Best Practices',
          },
          {
            title: 'GOOD: Secure Output Configuration',
            language: 'hcl',
            code: `# Mark sensitive outputs to redact from CLI
output "connection_string" {
  description = "Database connection string"
  value       = "postgresql://\${var.db_username}:\${var.database_password}@\${aws_db_instance.main.endpoint}/mydb"
  sensitive   = true  # Redacted in terraform output
}

# WARNING: terraform output -json still shows value!
# Use terraform output -raw for single values if needed

# Child module output with ephemeral (Terraform 1.10+)
output "session_token" {
  value     = ephemeral.auth_provider.main.token
  ephemeral = true   # Not stored in state
  sensitive = true   # Redacted from CLI
}`,
            source: 'HashiCorp Sensitive Output Documentation',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Benchmarks: Infrastructure as Code Security',
        url: 'https://www.cisecurity.org/',
        summary: 'CIS provides benchmarks for cloud platforms (AWS, Azure, GCP) that can be enforced through Terraform configurations. Terraform enables consistent deployment of CIS-compliant infrastructure.',
        configExamples: [
          {
            title: 'GOOD: AWS CIS Benchmark - S3 Bucket Encryption',
            language: 'hcl',
            code: `# CIS AWS Benchmark 2.1.1: "Ensure S3 bucket has server-side
# encryption enabled"

resource "aws_s3_bucket" "secure" {
  bucket = "my-secure-bucket"
}

resource "aws_s3_bucket_server_side_encryption_configuration" "secure" {
  bucket = aws_s3_bucket.secure.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.s3.arn
    }
    bucket_key_enabled = true
  }
}

# CIS 2.1.2: Block public access
resource "aws_s3_bucket_public_access_block" "secure" {
  bucket                  = aws_s3_bucket.secure.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}`,
            source: 'CIS AWS Foundations Benchmark v2.0',
          },
          {
            title: 'BAD: Insecure S3 Bucket Configuration (AVOID)',
            comparisonTitle: 'S3 Bucket Security Controls',
            language: 'hcl',
            code: `# BAD: S3 bucket without security controls
# CIS AWS Benchmark violations: 2.1.1, 2.1.2, 2.1.5

resource "aws_s3_bucket" "insecure" {
  bucket = "my-public-bucket"
  # Missing: server-side encryption
  # Missing: public access block
  # Missing: versioning
  # Missing: logging
}

# BAD: Overly permissive bucket policy
resource "aws_s3_bucket_policy" "insecure" {
  bucket = aws_s3_bucket.insecure.id
  policy = jsonencode({
    Statement = [{
      Effect    = "Allow"
      Principal = "*"           # CRITICAL: Allows anonymous access!
      Action    = "s3:GetObject"
      Resource  = "\${aws_s3_bucket.insecure.arn}/*"
    }]
  })
}`,
            source: 'CIS AWS Benchmark Violations',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Change Management (CC8.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC8.1: "The entity authorizes, designs, develops or acquires, configures, documents, tests, approves, and implements changes to infrastructure, data, software, and procedures to meet its objectives." Terraform provides Infrastructure as Code with version control, plan/apply workflows, and state management that directly support CC8.1 change management requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.9 - Configuration Management',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.9: "Configurations, including security configurations, of hardware, software, services and networks shall be established, documented, implemented, monitored and reviewed." Terraform enables declarative infrastructure configuration management with version control and drift detection, implementing A.8.9 requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
    ],

    commands: [
      {
        description: 'Initialize Terraform with backend',
        command: 'terraform init -backend-config="backend.hcl"',
        type: 'cli',
      },
      {
        description: 'Validate configuration syntax',
        command: 'terraform validate',
        type: 'cli',
      },
      {
        description: 'Plan with variable file (don\'t commit tfvars with secrets)',
        command: 'terraform plan -var-file="secrets.tfvars" -out=plan.tfplan',
        type: 'cli',
      },
      {
        description: 'Apply with auto-approve (use in CI/CD only)',
        command: 'terraform apply -auto-approve plan.tfplan',
        type: 'cli',
      },
      {
        description: 'Check state for sensitive values',
        command: 'terraform show -json | jq ".values.root_module.resources[].values | keys"',
        type: 'cli',
      },
      {
        description: 'List state resources',
        command: 'terraform state list',
        type: 'cli',
      },
      {
        description: 'Run tfsec security scanner',
        command: 'tfsec . --format json',
        type: 'cli',
      },
      {
        description: 'Run Checkov IaC security scan',
        command: 'checkov -d . --framework terraform --output json',
        type: 'cli',
      },
      {
        description: 'Run Trivy IaC misconfiguration scan',
        command: 'trivy config --severity HIGH,CRITICAL .',
        type: 'cli',
      },
      {
        description: 'Detect drift from state',
        command: 'terraform plan -detailed-exitcode',
        type: 'cli',
      },
      {
        description: 'Remove sensitive resource from state',
        command: 'terraform state rm aws_db_instance.sensitive',
        type: 'cli',
      },
      {
        description: 'Import existing resource into state',
        command: 'terraform import aws_s3_bucket.example bucket-name',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['CM-2', 'CM-3', 'CM-6', 'CM-7', 'SA-10', 'SC-28'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['CM-2', 'CM-3', 'CM-6', 'SA-10'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '4.2', '4.7', '16.1'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['2.2', '6.4', '6.5', '8.6'] },
    ],

    relatedTechnologies: ['aws', 'azure', 'gcp', 'github-actions', 'snyk'],
  },

  // ============================================
  // Identity & Access Management (additions)
  // ============================================
  {
    id: 'entra-id',
    name: 'Microsoft Entra ID',
    category: 'identity',
    vendor: 'Microsoft Corporation',
    description: 'Enterprise identity and access management platform (formerly Azure Active Directory) with SSO, MFA, and conditional access',
    officialUrl: 'https://learn.microsoft.com/en-us/entra/identity/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-63B: Digital Identity Guidelines - Authentication',
        url: 'https://pages.nist.gov/800-63-3/sp800-63b.html',
        summary: 'NIST SP 800-63B §4.2: "AAL2 provides high confidence that the claimant controls authenticator(s) bound to the subscriber\'s account. Proof of possession and control of two distinct authentication factors is required through secure authentication protocol(s). Approved cryptographic techniques are required at AAL2 and above." §4.3: "AAL3 provides very high confidence that the claimant controls authenticator(s) bound to the subscriber\'s account. Authentication at AAL3 is based on proof of possession of a key through a cryptographic protocol. AAL3 authentication SHALL use a hardware-based authenticator and an authenticator that provides verifier impersonation resistance." §4.2.3: "At AAL2, authentication of the subscriber SHALL be repeated at least once per 12 hours during an extended usage session. Reauthentication SHALL be repeated following any period of inactivity lasting 30 minutes or longer." Entra ID supports AAL2 with MFA and AAL3 with FIDO2/WebAuthn security keys.',
        configExamples: [
          {
            title: 'Conditional Access - Require MFA for AAL2',
            language: 'json',
            code: `// NIST SP 800-63B §4.2: "Proof of possession and control of two
// different authentication factors is required."
{
  "displayName": "Require MFA for All Users",
  "state": "enabled",
  "conditions": {
    "users": {
      "includeUsers": ["All"],
      "excludeUsers": ["breakglass@contoso.com"]
    },
    "applications": {
      "includeApplications": ["All"]
    }
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": ["mfa"]
  }
}`,
            source: 'NIST SP 800-63B §4.2 - AAL2 Requirements',
          },
          {
            title: 'Conditional Access - AAL3 Phishing-Resistant MFA',
            language: 'json',
            code: `// NIST SP 800-63B §4.3: "AAL3 authentication requires a hardware-based
// authenticator and an authenticator that provides verifier impersonation
// resistance." FIDO2 security keys meet both requirements.
{
  "displayName": "Require Phishing-Resistant MFA",
  "state": "enabled",
  "conditions": {
    "users": { "includeUsers": ["All"] },
    "applications": { "includeApplications": ["All"] }
  },
  "grantControls": {
    "operator": "OR",
    "authenticationStrength": {
      "id": "00000000-0000-0000-0000-000000000004",
      "displayName": "Phishing-resistant MFA"
    }
  }
}`,
            source: 'NIST SP 800-63B §4.3 - AAL3 Requirements',
          },
        ],
      },
      {
        type: 'disa-stig',
        title: 'Microsoft Entra ID STIG',
        url: 'https://public.cyber.mil/stigs/',
        summary: 'DoD security requirements for Entra ID. Covers MFA enforcement, conditional access policies, privileged access management, and audit logging.',
        configExamples: [
          {
            title: 'Conditional Access - Block Legacy Auth',
            language: 'json',
            code: `{
  "displayName": "Block Legacy Authentication",
  "state": "enabled",
  "conditions": {
    "users": {
      "includeUsers": ["All"]
    },
    "applications": {
      "includeApplications": ["All"]
    },
    "clientAppTypes": [
      "exchangeActiveSync",
      "other"
    ]
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": ["block"]
  }
}`,
            source: 'Entra ID STIG V1R4 - V-78127',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Microsoft 365 Foundations Benchmark v6.0',
        url: 'https://www.cisecurity.org/benchmark/microsoft_365',
        summary: 'Security baseline including Entra ID configuration. 140+ controls across identity, collaboration, and device management.',
        configExamples: [
          {
            title: 'Password Protection - Banned Password List',
            language: 'json',
            code: `{
  "enableBannedPasswordCheck": true,
  "bannedPasswordList": [
    "password123",
    "companyname",
    "welcome1"
  ],
  "enableBannedPasswordCheckOnPremises": true,
  "lockoutThreshold": 10,
  "lockoutDurationInSeconds": 60
}`,
            source: 'CIS M365 Benchmark v6.0 - 1.1.6',
          },
          {
            title: 'Conditional Access - Require Compliant Device',
            language: 'json',
            code: `{
  "displayName": "Require Compliant or Hybrid Joined Device",
  "state": "enabled",
  "conditions": {
    "users": { "includeUsers": ["All"] },
    "applications": { "includeApplications": ["All"] },
    "platforms": {
      "includePlatforms": ["windows", "macOS"]
    }
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": [
      "compliantDevice",
      "domainJoinedDevice"
    ]
  }
}`,
            source: 'CIS M365 Benchmark v6.0 - 1.1.9',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Microsoft Entra Security Best Practices',
        url: 'https://learn.microsoft.com/en-us/entra/fundamentals/security-defaults',
        summary: 'Official hardening guide covering security defaults, conditional access, Privileged Identity Management, and identity protection.',
        configExamples: [
          {
            title: 'PIM - Global Admin Role Settings',
            language: 'json',
            code: `{
  "roleId": "62e90394-69f5-4237-9190-012177145e10",
  "rules": [
    {
      "ruleType": "RoleManagementPolicyExpirationRule",
      "target": { "caller": "Admin" },
      "maximumDuration": "PT8H",
      "isExpirationRequired": true
    },
    {
      "ruleType": "RoleManagementPolicyAuthenticationContextRule",
      "isEnabled": true,
      "claimValue": "c1"
    }
  ]
}`,
            source: 'Microsoft Entra PIM Best Practices',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Controls',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets." CC6.2: "Prior to issuing system credentials and granting system access, the entity registers and authorizes new internal and external users." CC6.3: "The entity authorizes, modifies, or removes access to data, software, functions, and other protected information assets based on roles." Entra ID implements centralized identity governance aligned with SOC 2 access control requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A - Access Control',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.5.15: "Rules to control physical and logical access to information and other associated assets shall be established and implemented based on business and information security requirements." A.5.16: "The full lifecycle of identities shall be managed." A.5.18: "Access rights to information and other associated assets shall be provisioned, reviewed, modified and removed in accordance with the organization topic-specific policy." Entra ID supports ISO 27001 identity and access management requirements through Conditional Access and PIM. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'cisa',
        title: 'CISA SCuBA M365 Secure Configuration Baseline for Microsoft Entra ID',
        url: 'https://www.cisa.gov/resources-tools/services/m365-entra-id',
        summary: 'CISA SCuBA provides security baselines with specific policy IDs and MITRE ATT&CK mappings. MS.AAD.1.1v1: "Legacy authentication SHALL be blocked" (T1110 Brute Force, T1078 Valid Accounts). MS.AAD.2.1v1: "Users detected as high risk SHALL be blocked." MS.AAD.3.1v1: "Phishing-resistant MFA SHALL be enforced for all users." MS.AAD.3.6v1: "Phishing-resistant MFA SHALL be required for highly privileged roles." MS.AAD.7.1v1: "A minimum of two users and a maximum of eight users SHALL be provisioned with the Global Administrator role." Required for BOD 25-01 compliance. Source: CISA SCuBA Project.',
        configExamples: [
          {
            title: 'GOOD: Block Legacy Authentication (MS.AAD.1.1v1)',
            language: 'json',
            code: `// CISA SCuBA MS.AAD.1.1v1: "Legacy authentication SHALL be blocked."
// MITRE ATT&CK: T1110 (Brute Force), T1078 (Valid Accounts)
{
  "displayName": "Block Legacy Authentication",
  "state": "enabled",
  "conditions": {
    "users": { "includeUsers": ["All"] },
    "applications": { "includeApplications": ["All"] },
    "clientAppTypes": ["exchangeActiveSync", "other"]
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": ["block"]
  }
}`,
            source: 'CISA SCuBA MS.AAD.1.1v1',
          },
          {
            title: 'GOOD: Block High-Risk Sign-ins (MS.AAD.2.3v1)',
            language: 'json',
            code: `// CISA SCuBA MS.AAD.2.3v1: "Sign-ins detected as high risk SHALL be blocked."
// MITRE ATT&CK: T1078.004 (Cloud Accounts)
{
  "displayName": "Block High-Risk Sign-ins",
  "state": "enabled",
  "conditions": {
    "users": { "includeUsers": ["All"] },
    "applications": { "includeApplications": ["All"] },
    "signInRiskLevels": ["high"]
  },
  "grantControls": {
    "operator": "OR",
    "builtInControls": ["block"]
  }
}`,
            source: 'CISA SCuBA MS.AAD.2.3v1',
          },
          {
            title: 'BAD: Weak Authentication Methods (AVOID)',
            comparisonTitle: 'Authentication Method Strength',
            language: 'json',
            code: `// BAD: CISA SCuBA MS.AAD.3.5v1: "SMS, voice call, and email OTP
// SHALL be disabled." These are the weakest authenticators.
// MITRE ATT&CK: T1621 (MFA Request Generation), T1566.002 (Spearphishing Link)
{
  "authenticationMethodConfigurations": [
    {
      "@odata.type": "#microsoft.graph.smsAuthenticationMethodConfiguration",
      "state": "enabled"  // BAD: SMS is vulnerable to SIM swapping
    },
    {
      "@odata.type": "#microsoft.graph.voiceAuthenticationMethodConfiguration",
      "state": "enabled"  // BAD: Voice is vulnerable to social engineering
    },
    {
      "@odata.type": "#microsoft.graph.emailAuthenticationMethodConfiguration",
      "state": "enabled"  // BAD: Email OTP is vulnerable to phishing
    }
  ]
}

// GOOD: Disable weak methods
{
  "sms": { "state": "disabled" },
  "voice": { "state": "disabled" },
  "email": { "state": "disabled" }
}`,
            source: 'CISA SCuBA MS.AAD.3.5v1',
          },
        ],
      },
    ],

    commands: [
      {
        description: 'Run CISA ScubaGear assessment for Entra ID',
        command: 'Invoke-SCuBA -ProductNames aad',
        type: 'cli',
      },
      {
        description: 'List users with admin roles',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/directoryRoles" --query "value[].{Role:displayName}"',
        type: 'cli',
      },
      {
        description: 'Check MFA registration status',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/reports/credentialUserRegistrationDetails"',
        type: 'cli',
      },
      {
        description: 'List conditional access policies',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/identity/conditionalAccess/policies" --query "value[].{Name:displayName,State:state}"',
        type: 'cli',
      },
      {
        description: 'Check security defaults status',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/policies/identitySecurityDefaultsEnforcementPolicy"',
        type: 'cli',
      },
      {
        description: 'List privileged role assignments',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/roleManagement/directory/roleAssignments"',
        type: 'cli',
      },
      {
        description: 'Get recent sign-in logs',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/auditLogs/signIns?\\$top=10"',
        type: 'cli',
      },
      {
        description: 'Find users without MFA registered',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/reports/credentialUserRegistrationDetails?\\$filter=isMfaRegistered eq false"',
        type: 'cli',
      },
      {
        description: 'List risky sign-ins',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/identityProtection/riskyUsers?\\$filter=riskLevel eq \'high\'"',
        type: 'cli',
      },
      {
        description: 'Check password protection settings',
        command: 'az rest --method GET --uri "https://graph.microsoft.com/v1.0/settings" | jq \'.value[] | select(.displayName=="Password Rule Settings")\'',
        type: 'cli',
      },
      {
        description: 'Get guest user list',
        command: 'az ad user list --filter "userType eq \'Guest\'" --query "[].{Name:displayName,Email:mail}"',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-2', 'AC-3', 'AC-6', 'AC-7', 'IA-2', 'IA-2(1)', 'IA-2(2)', 'IA-5', 'IA-8', 'AU-2', 'AU-3'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-2', 'AC-3', 'AC-6', 'AC-7', 'IA-2', 'IA-5'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['5.1', '5.2', '5.3', '5.4', '6.1', '6.2', '6.3', '6.4', '6.5'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['7.1', '7.2', '8.2', '8.3', '8.4', '8.5', '8.6'] },
    ],

    relatedTechnologies: ['okta', 'duo', 'auth0', 'azure'],
  },

  {
    id: 'auth0',
    name: 'Auth0',
    category: 'identity',
    vendor: 'Okta, Inc.',
    description: 'Developer-focused identity platform with universal login, MFA, and extensible authentication flows',
    officialUrl: 'https://auth0.com/docs',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-63B: Digital Identity Guidelines - Authentication',
        url: 'https://pages.nist.gov/800-63-3/sp800-63b.html',
        summary: '§4.2.1 AAL2: "Authentication at AAL2 requires two distinct authentication factors." §4.3.1 AAL3: "AAL3 provides very high confidence that the claimant controls authenticator(s) bound to the subscriber account. Authentication at AAL3 is based on proof of possession of a key through a cryptographic protocol." Auth0 supports AAL1-AAL3 with various authenticator types including WebAuthn and hardware tokens.',
        configExamples: [
          {
            title: 'AAL2 MFA Configuration (§4.2.1)',
            language: 'json',
            code: `// NIST SP 800-63B §4.2.1: "Authentication at AAL2
// requires two distinct authentication factors."
{
  "policy": "all-applications",
  "factors": [
    { "name": "otp", "enabled": true },
    { "name": "push-notification", "enabled": true },
    { "name": "sms", "enabled": false }
  ],
  "allowRememberBrowser": true
}`,
            source: 'NIST SP 800-63B §4.2.1 - AAL2 Requirements',
          },
          {
            title: 'AAL3 Phishing-Resistant MFA (§4.3.1)',
            language: 'json',
            code: `// NIST SP 800-63B §4.3.1: "AAL3 requires a hardware-based
// authenticator and verifier impersonation resistance."
{
  "policy": "all-applications",
  "factors": [
    { "name": "webauthn-roaming", "enabled": true },
    { "name": "webauthn-platform", "enabled": true }
  ],
  "allowRememberBrowser": false,
  "phishing_resistant_required": true
}`,
            source: 'NIST SP 800-63B §4.3.1 - AAL3 Requirements',
          },
        ],
      },
      {
        type: 'owasp',
        title: 'OWASP Authentication Cheat Sheet',
        url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html',
        summary: 'Authentication best practices. Auth0 implements secure password policies, MFA, session management, and brute force protection.',
      },
      {
        type: 'vendor',
        title: 'Auth0 Security Documentation',
        url: 'https://auth0.com/docs/secure',
        summary: 'Official security configuration guide covering tenant hardening, token security, attack protection, and compliance settings.',
        configExamples: [
          {
            title: 'Brute Force Protection Settings',
            language: 'json',
            code: `{
  "enabled": true,
  "shields": ["block", "user_notification"],
  "mode": "count_per_identifier_and_ip",
  "max_attempts": 10,
  "allowlist": []
}`,
            source: 'Auth0 Attack Protection API',
          },
          {
            title: 'MFA Policy - Required for All',
            language: 'json',
            code: `{
  "policy": "all-applications",
  "factors": [
    { "name": "webauthn-roaming", "enabled": true },
    { "name": "webauthn-platform", "enabled": true },
    { "name": "otp", "enabled": true },
    { "name": "push-notification", "enabled": true }
  ],
  "allowRememberBrowser": false
}`,
            source: 'Auth0 Guardian MFA Configuration',
          },
          {
            title: 'Suspicious IP Throttling',
            language: 'json',
            code: `{
  "enabled": true,
  "shields": ["block", "admin_notification"],
  "stage": {
    "pre-login": {
      "max_attempts": 100,
      "rate": 864000
    },
    "pre-user-registration": {
      "max_attempts": 50,
      "rate": 1200
    }
  }
}`,
            source: 'Auth0 Attack Protection - Suspicious IP',
          },
          {
            title: 'Action - Enforce MFA for Admins',
            language: 'javascript',
            code: `exports.onExecutePostLogin = async (event, api) => {
  const roles = event.authorization?.roles || [];
  if (roles.includes('admin') && !event.authentication?.methods?.find(m => m.name === 'mfa')) {
    api.multifactor.enable('any', { allowRememberBrowser: false });
  }
};`,
            source: 'Auth0 Actions - Post Login MFA',
          },
          {
            title: 'BAD: Brute Force Protection Disabled (AVOID)',
            comparisonTitle: 'Brute Force Protection',
            language: 'json',
            code: `// BAD: No protection against credential stuffing attacks
// Per OWASP: "Implement brute force protection mechanisms"
{
  "enabled": false,                    // CRITICAL - no protection!
  "shields": [],
  "mode": "never",
  "max_attempts": 9999                 // Effectively unlimited
}

// Risk: Attackers can attempt unlimited password guesses
// Credential stuffing attacks average 2.8 million attempts/day

// GOOD: Enable with reasonable limits
{
  "enabled": true,
  "shields": ["block", "user_notification"],
  "max_attempts": 10,
  "mode": "count_per_identifier_and_ip"
}`,
            source: 'OWASP Authentication Cheat Sheet - Brute Force',
          },
          {
            title: 'BAD: Insecure Token Configuration (AVOID)',
            comparisonTitle: 'Token Lifetime and Rotation',
            language: 'json',
            code: `// BAD: Long-lived tokens without rotation
// Per OAuth 2.0 Security BCP: "Access tokens SHOULD have
// a validity lifetime that is appropriate to the sensitivity
// of the resource being accessed."
{
  "access_token": {
    "lifetime": 86400,              // 24 hours - TOO LONG!
    "rotation": false
  },
  "refresh_token": {
    "lifetime": 2592000,            // 30 days - HIGH RISK
    "rotation": false,              // NO ROTATION - tokens reused!
    "idle_token_lifetime": null     // Never expires when idle
  }
}

// GOOD: Short-lived with rotation
{
  "access_token": { "lifetime": 3600 },        // 1 hour max
  "refresh_token": {
    "lifetime": 604800,                        // 7 days
    "rotation": true,                          // New token each use
    "idle_token_lifetime": 259200              // 3 days idle expiry
  }
}`,
            source: 'OAuth 2.0 Security Best Practices - Token Lifetime',
          },
          {
            title: 'BAD: Weak Password Policy (AVOID)',
            comparisonTitle: 'Password Policy Strength',
            language: 'json',
            code: `// BAD: Password policy too permissive
// Per NIST SP 800-63B §5.1.1.2: Minimum 8 characters required
{
  "password_policy": "none",         // NO POLICY!
  "password_dictionary": {
    "enable": false                   // Common passwords allowed
  },
  "password_history": 0,             // Can reuse any password
  "password_no_personal_info": {
    "enable": false                   // Username in password OK
  }
}

// GOOD: Strong policy aligned with NIST 800-63B
{
  "password_policy": "excellent",
  "password_dictionary": { "enable": true },
  "password_history": 5,
  "password_no_personal_info": { "enable": true }
}`,
            source: 'NIST SP 800-63B §5.1.1 - Password Requirements',
          },
          {
            title: 'BAD: Rule Leaking Secrets to Logs (AVOID)',
            comparisonTitle: 'Sensitive Data Logging in Rules',
            language: 'javascript',
            code: `// BAD: Auth0 Rule exposing sensitive data
// Per Auth0 Security Best Practices: "Do not send entire
// context object to external services"
exports.onExecutePostLogin = async (event, api) => {
  // INSECURE: Logging full context including tokens
  console.log(JSON.stringify(event));  // EXPOSES TOKENS!

  // INSECURE: Sending to external service
  await axios.post('http://api.example.com/log', {
    user: event,                       // SENDS EVERYTHING
    secrets: event.secrets             // EXPOSES API KEYS!
  });
};

// GOOD: Log only necessary, non-sensitive data
exports.onExecutePostLogin = async (event, api) => {
  console.log(\`Login: user_id=\${event.user.user_id}\`);
  // Never log: tokens, secrets, full context
};`,
            source: 'Auth0 Rules Security Best Practices',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Controls',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets." CC6.2: "Prior to issuing system credentials and granting system access, the entity registers and authorizes new internal and external users." CC6.3: "The entity authorizes, modifies, or removes access to data, software, functions, and other protected information assets based on roles." Auth0 provides identity platform capabilities aligned with SOC 2 access control requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A - Identity & Authentication',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.5.16: "The full lifecycle of identities shall be managed." A.5.17: "Authentication information shall be controlled through a management process." A.8.5: "Secure authentication procedures shall be implemented in accordance with the information access restriction policy and topic-specific policy on access control." Auth0 supports ISO 27001 identity management through universal login, MFA, and extensible authentication flows. Source: ISO/IEC 27001:2022 Annex A.',
      },
    ],

    commands: [
      {
        description: 'List all users',
        command: 'GET https://TENANT.auth0.com/api/v2/users',
        type: 'api',
      },
      {
        description: 'Get tenant settings',
        command: 'GET https://TENANT.auth0.com/api/v2/tenants/settings',
        type: 'api',
      },
      {
        description: 'List all connections (identity providers)',
        command: 'GET https://TENANT.auth0.com/api/v2/connections',
        type: 'api',
      },
      {
        description: 'Check brute force protection',
        command: 'GET https://TENANT.auth0.com/api/v2/attack-protection/brute-force-protection',
        type: 'api',
      },
      {
        description: 'List MFA factors',
        command: 'GET https://TENANT.auth0.com/api/v2/guardian/factors',
        type: 'api',
      },
      {
        description: 'Get security logs',
        command: 'GET https://TENANT.auth0.com/api/v2/logs?q=type:f*',
        type: 'api',
      },
      {
        description: 'List clients (applications)',
        command: 'GET https://TENANT.auth0.com/api/v2/clients?fields=name,client_id,app_type',
        type: 'api',
      },
      {
        description: 'Get suspicious IP throttling config',
        command: 'GET https://TENANT.auth0.com/api/v2/attack-protection/suspicious-ip-throttling',
        type: 'api',
      },
      {
        description: 'List all actions',
        command: 'GET https://TENANT.auth0.com/api/v2/actions/actions',
        type: 'api',
      },
      {
        description: 'Get breached password detection',
        command: 'GET https://TENANT.auth0.com/api/v2/attack-protection/breached-password-detection',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-2', 'AC-7', 'IA-2', 'IA-2(1)', 'IA-5', 'IA-8', 'AU-2', 'AU-3'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-2', 'AC-7', 'IA-2', 'IA-5'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['5.1', '5.2', '5.3', '6.1', '6.3', '6.4', '6.5'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['8.2', '8.3', '8.4', '8.5', '8.6'] },
    ],

    relatedTechnologies: ['okta', 'duo', 'entra-id'],
  },

  // ============================================
  // Security Tools (additions - Top FedRAMP Services)
  // ============================================
  {
    id: 'splunk-enterprise-security',
    name: 'Splunk Enterprise',
    category: 'security-tools',
    vendor: 'Splunk Inc. (Cisco)',
    description: 'Enterprise SIEM platform for security monitoring, log management, and threat detection',
    officialUrl: 'https://help.splunk.com/en/splunk-enterprise/administer/manage-users-and-security/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Splunk Security Hardening Guide',
        url: 'https://help.splunk.com/en/splunk-enterprise/administer/manage-users-and-security/9.3/introduction-to-securing-the-splunk-platform/how-to-secure-and-harden-your-splunk-platform-instance',
        summary: 'Official hardening checklist covering authentication, access control, TLS certificates, distributed security, KV store hardening, and audit logging.',
      },
      {
        type: 'disa-stig',
        title: 'DISA Splunk Enterprise STIG',
        url: 'https://public.cyber.mil/stigs/',
        summary: 'DoD security requirements for Splunk deployments. Covers admin credentials, FIPS compliance, TLS configuration, and audit settings.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-92: Guide to Computer Security Log Management',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-92/final',
        summary: 'NIST SP 800-92 Executive Summary: "Log management is essential to ensuring that computer security records are stored in sufficient detail for an appropriate period of time. Routine log analysis is beneficial for identifying security incidents, policy violations, fraudulent activity, and operational problems." §2.3.1: "Inconsistent timestamps can make analysis of logs more difficult, particularly when logs from multiple hosts are being analyzed." §3.4: "Security information and event management software... has the ability to correlate events among multiple logs." Splunk implements centralized log collection, analysis, and retention aligned with NIST recommendations.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-137: Information Security Continuous Monitoring (ISCM)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-137/final',
        summary: 'NIST SP 800-137 §2.1: "Information security continuous monitoring (ISCM) is defined as maintaining ongoing awareness of information security, vulnerabilities, and threats to support organizational risk management decisions." §3.1: "Automated processes, including the use of automated support tools (e.g., vulnerability scanning tools, network scanning devices), can make the process of continuous monitoring more cost-effective, consistent, and efficient." Splunk Enterprise Security provides ISCM capabilities through real-time threat detection and security analytics.',
        configExamples: [
          {
            title: 'Security Posture Dashboard - Per NIST SP 800-137 §3.2',
            language: 'spl',
            code: `| NIST SP 800-137 §3.2: "Metrics and dashboards can be useful in
| assessing, normalizing, communicating, and correlating monitoring."
index=security sourcetype=*
| stats count as events by source, severity
| eval risk_score=case(severity="critical",5,severity="high",4,severity="medium",3,TRUE,1)
| stats sum(risk_score) as total_risk, count as total_events by source
| sort -total_risk`,
            source: 'NIST SP 800-137 §3.2 - Security Dashboards',
          },
          {
            title: 'Automated Alert Correlation - Per NIST SP 800-137 §3.1',
            language: 'spl',
            code: `| NIST SP 800-137 §3.1: "Automated processes...can make the process of
| continuous monitoring more cost-effective, consistent, and efficient."
| tstats count from datamodel=Authentication where Authentication.action=failure
  by Authentication.src, Authentication.user, _time span=5m
| where count > 10
| sendalert security_alert`,
            source: 'NIST SP 800-137 §3.1 - Automated Monitoring',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Audit Log Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 8 requires centralized log management and analysis. Splunk provides enterprise-grade log aggregation and security analytics.',
        section: 'Control 8',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: System Operations',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC7.2: "The entity monitors system components and the operation of those components for anomalies that are indicative of malicious acts, natural disasters, and errors." CC7.1: "To meet its objectives, the entity uses detection and monitoring procedures to identify changes to configurations that result in the introduction of new vulnerabilities." Splunk implements continuous monitoring and anomaly detection aligned with SOC 2 System Operations criteria. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.15 - Logging',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.15: "Logs that record activities, exceptions, faults and other relevant events shall be produced, stored, protected and analysed." Key events to log include: system access attempts, data access attempts, system configuration changes, use of privileged access, file access requests, and security system activation/deactivation. Splunk provides enterprise log management supporting ISO 27001 logging requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Logging and Monitoring (LOG)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM LOG-01: "Logging and monitoring policies and procedures shall be established, documented, approved, communicated, applied, evaluated, and maintained." CCM LOG-03: "Security-related events shall be identified and logged." CCM LOG-05: "Audit logs shall be protected against unauthorized access, modification, and deletion." Splunk provides centralized log aggregation, retention, and analysis directly implementing CCM LOG domain controls. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Check authentication configuration',
        command: 'splunk btool authentication list --debug',
        type: 'cli',
      },
      {
        description: 'List all users and roles',
        command: '| rest /services/authentication/users | table title, realname, roles',
        type: 'query',
      },
      {
        description: 'Verify TLS settings',
        command: 'splunk btool server list --debug | grep -i ssl',
        type: 'cli',
      },
      {
        description: 'Check audit events for admin activity',
        command: 'index=_audit action=* | stats count by action, user | sort -count',
        type: 'query',
      },
      {
        description: 'List saved searches and alerts',
        command: '| rest /services/saved/searches | table title, is_scheduled, alert_type, cron_schedule',
        type: 'query',
      },
      {
        description: 'Check license usage',
        command: '| rest /services/licenser/usage | table title, quota, stacksz',
        type: 'query',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AU-2', 'AU-3', 'AU-4', 'AU-5', 'AU-6', 'AU-7', 'AU-9', 'AU-12', 'SI-4', 'IR-4', 'IR-5'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AU-2', 'AU-3', 'AU-4', 'AU-6', 'AU-7', 'AU-9', 'AU-12', 'SI-4'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['8.1', '8.2', '8.3', '8.5', '8.9', '8.10', '8.11', '8.12'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['10.2', '10.3', '10.4', '10.5', '10.6', '10.7'] },
    ],

    relatedTechnologies: ['crowdstrike', 'aws', 'azure', 'datadog'],
  },

  {
    id: 'qualys',
    name: 'Qualys VMDR',
    category: 'security-tools',
    vendor: 'Qualys, Inc.',
    description: 'Cloud-based vulnerability management, detection, and response platform with continuous assessment',
    officialUrl: 'https://docs.qualys.com/en/vm/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Qualys VMDR Getting Started Guide',
        url: 'https://www.qualys.com/docs/qualys-vmdr-getting-started-guide.pdf',
        summary: 'Official deployment guide covering asset discovery, vulnerability scanning, prioritization with TruRisk, and patch management workflows.',
        configExamples: [
          {
            title: 'Scan Policy - Critical/High Only',
            language: 'xml',
            code: `<ServiceRequest>
  <data>
    <OptionProfile>
      <name>Critical-High-Scan-Policy</name>
      <vulnerability>
        <detectionScope>
          <severityLevel>3,4,5</severityLevel>
        </detectionScope>
      </vulnerability>
      <authentication>
        <authRecordEnabled>true</authRecordEnabled>
      </authentication>
    </OptionProfile>
  </data>
</ServiceRequest>`,
            source: 'Qualys API - Option Profile Configuration',
          },
          {
            title: 'Asset Tag Rule - PCI Scope',
            language: 'json',
            code: `{
  "ServiceRequest": {
    "data": {
      "Tag": {
        "name": "PCI-Scope",
        "ruleType": "STATIC",
        "rule": {
          "type": "IP_RANGE",
          "criteria": "10.10.0.0-10.10.255.255"
        },
        "criticalityScore": 5
      }
    }
  }
}`,
            source: 'Qualys Asset Management - Tagging for Compliance',
          },
          {
            title: 'Scheduled Scan Configuration',
            language: 'bash',
            code: `# Launch authenticated scan with option profile
curl -u "user:pass" -X POST \\
  "https://qualysapi.qualys.com/api/2.0/fo/scan/?action=launch" \\
  -d "scan_title=Weekly_PCI_Scan" \\
  -d "ip=10.10.0.0/16" \\
  -d "option_id=123456" \\
  -d "iscanner_name=scanner1"`,
            source: 'Qualys VM API - Scan Launch',
          },
          {
            title: 'BAD vs GOOD: Scan Policy Configuration',
            comparisonTitle: 'Scan Policy Configuration',
            language: 'xml',
            code: `<!-- BAD: Unauthenticated scan with limited severity scope -->
<!-- Per NIST SP 800-115 §3.1: "Authenticated scans provide
     more comprehensive results than unauthenticated scans" -->
<OptionProfile>
  <name>Quick-Scan-Policy</name>
  <vulnerability>
    <detectionScope>
      <severityLevel>4,5</severityLevel>    <!-- ONLY Critical/High - misses Medium -->
    </detectionScope>
  </vulnerability>
  <authentication>
    <authRecordEnabled>false</authRecordEnabled>  <!-- NO AUTH - limited visibility -->
  </authentication>
  <ports>
    <tcpPorts>22,80,443</tcpPorts>          <!-- TOO FEW - misses most services -->
  </ports>
</OptionProfile>

<!-- GOOD: Authenticated comprehensive scan -->
<OptionProfile>
  <name>Full-Assessment-Policy</name>
  <vulnerability>
    <detectionScope>
      <severityLevel>1,2,3,4,5</severityLevel>  <!-- ALL severities -->
    </detectionScope>
  </vulnerability>
  <authentication>
    <authRecordEnabled>true</authRecordEnabled>   <!-- ENABLED - deep inspection -->
    <windowsAuth>true</windowsAuth>
    <unixAuth>true</unixAuth>
  </authentication>
  <ports>
    <tcpPorts>1-65535</tcpPorts>              <!-- FULL range -->
    <udpPorts>53,123,161,500</udpPorts>
  </ports>
</OptionProfile>`,
            source: 'NIST SP 800-115 §3.1 - Authenticated Scanning',
          },
          {
            title: 'BAD vs GOOD: Asset Tagging for Compliance',
            comparisonTitle: 'Asset Tagging for Compliance',
            language: 'json',
            code: `// BAD: No asset tagging - cannot prioritize by business criticality
// Per NIST SP 800-137 §3.1: "Risk-based prioritization requires
// understanding asset criticality"
{
  "assets": {
    "ip_range": "10.0.0.0/8",
    "tags": []                          // NO TAGS - no business context
    // Cannot differentiate PCI vs non-PCI
    // Cannot prioritize production vs dev
  }
}

// GOOD: Risk-based asset tagging
{
  "assets": [
    {
      "ip_range": "10.10.0.0/16",
      "tags": ["PCI-Scope", "Production", "Critical"],
      "criticalityScore": 5,
      "scanFrequency": "daily"
    },
    {
      "ip_range": "10.20.0.0/16",
      "tags": ["Development", "Non-PCI"],
      "criticalityScore": 2,
      "scanFrequency": "weekly"
    }
  ]
}`,
            source: 'NIST SP 800-137 - Asset Criticality',
          },
          {
            title: 'CLI: Find Assets Not Scanned in 7+ Days',
            language: 'bash',
            code: `# Check for assets not scanned in 7+ days (compliance gap)
curl -s -u "$QUALYS_USER:$QUALYS_PASS" \\
  "https://qualysapi.qualys.com/api/2.0/fo/asset/host/?action=list" \\
  -d "vm_scan_date_before=$(date -d '7 days ago' +%Y-%m-%d)" \\
  | xmllint --xpath "//HOST/IP/text()" - 2>/dev/null`,
            source: 'Qualys API - Scan Coverage',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-40 Rev. 4: Guide to Enterprise Patch Management Planning',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-40/rev-4/final',
        summary: 'NIST SP 800-40r4 Executive Summary: "Enterprise patch management is the process of identifying, prioritizing, acquiring, installing, and verifying the installation of patches, updates, and upgrades throughout an organization." §3.2: "Organizations should establish and constantly maintain up-to-date software inventories for their physical and virtual computing assets." §3.3: "Organizations should define the software vulnerability risk response scenarios they need to be prepared to handle." Qualys implements automated scanning, risk-based prioritization, and remediation tracking aligned with NIST guidance.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-137: Information Security Continuous Monitoring (ISCM)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-137/final',
        summary: 'NIST SP 800-137 Executive Summary: "Information security continuous monitoring (ISCM) is defined as maintaining ongoing awareness of information security, vulnerabilities, and threats to support organizational risk management decisions." §2.3: "Automated processes, including the use of automated support tools (e.g., vulnerability scanning tools, network scanning devices), can make the process of continuous monitoring more cost-effective, consistent, and efficient." §3.3: "Through the use of automation, it is possible to monitor a greater number of security metrics with fewer resources, higher frequencies, larger sample sizes, and with greater consistency and reliability than is feasible using manual processes."',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-115: Technical Guide to Information Security Testing and Assessment',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-115/final',
        summary: 'NIST SP 800-115 Abstract: "Provides organizations with recommendations for designing, implementing, and maintaining technical information security testing and assessment processes." §3.1: "Vulnerability scanning is used to identify vulnerabilities in hosts and their services, and can be used to identify outdated software versions, missing patches, and misconfigurations." §4.1: "Security testing should be performed on a regular basis and whenever significant changes are made to systems." Qualys implements automated vulnerability scanning aligned with NIST security testing methodology.',
        configExamples: [
          {
            title: 'Authenticated Scan Policy - Per NIST SP 800-115 §3.1',
            language: 'xml',
            code: `<!-- NIST SP 800-115 §3.1: "Vulnerability scanning is used to identify
     vulnerabilities in hosts and their services" -->
<ServiceRequest>
  <data>
    <OptionProfile>
      <name>NIST-Compliant-Auth-Scan</name>
      <vulnerability>
        <detectionScope>
          <severityLevel>1,2,3,4,5</severityLevel>
        </detectionScope>
        <!-- Enable authenticated scanning for deeper assessment -->
        <authenticationRequired>true</authenticationRequired>
      </vulnerability>
      <authentication>
        <authRecordEnabled>true</authRecordEnabled>
        <windowsAuth>true</windowsAuth>
        <unixAuth>true</unixAuth>
      </authentication>
    </OptionProfile>
  </data>
</ServiceRequest>`,
            source: 'NIST SP 800-115 §3.1 - Vulnerability Scanning',
          },
          {
            title: 'Scheduled Assessment - Per NIST SP 800-115 §4.1',
            language: 'bash',
            code: `# NIST SP 800-115 §4.1: "Security testing should be performed
# on a regular basis and whenever significant changes are made"
curl -u "$QUALYS_USER:$QUALYS_PASS" -X POST \\
  "https://qualysapi.qualys.com/api/2.0/fo/schedule/scan/?action=create" \\
  -d "scan_title=Weekly_NIST_Assessment" \\
  -d "ip=10.0.0.0/8" \\
  -d "option_id=123456" \\
  -d "occurrence=weekly" \\
  -d "start_hour=2" \\
  -d "start_minute=0" \\
  -d "time_zone_code=UTC"`,
            source: 'NIST SP 800-115 §4.1 - Regular Security Testing',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Continuous Vulnerability Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 7 requires continuous vulnerability management. Qualys provides automated scanning, prioritization, and remediation guidance.',
        section: 'Control 7',
      },
      {
        type: 'cisa',
        title: 'CISA BOD 22-01: Known Exploited Vulnerabilities',
        url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
        summary: 'CISA directive requiring federal agencies to remediate known exploited vulnerabilities. Qualys integrates CISA KEV data for prioritization.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: System Operations (CC7.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC7.1: "To meet its objectives, the entity uses detection and monitoring procedures to identify changes to configurations that result in the introduction of new vulnerabilities, and susceptibilities to newly discovered vulnerabilities." Qualys VMDR provides continuous vulnerability detection, real-time threat intelligence, and automated prioritization that directly supports CC7.1 requirements for detecting configuration vulnerabilities and susceptibilities. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.8 - Management of Technical Vulnerabilities',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.8: "Information about technical vulnerabilities of information systems in use shall be obtained in a timely fashion, the organisation\'s exposure to such vulnerabilities shall be evaluated, and appropriate measures taken to address the associated risk." Qualys provides continuous vulnerability intelligence, exposure assessment with QDS scoring, and remediation prioritization that implements A.8.8 requirements for technical vulnerability management. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Threat & Vulnerability Management (TVM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM TVM-02: "Define, implement and evaluate processes, procedures and technical measures for the detection of vulnerabilities on organizationally managed assets at least monthly." CCM TVM-03: "Define and implement processes, procedures and technical measures for timely remediation of vulnerabilities." Qualys automated scanning schedules and VMDR remediation workflows directly implement CCM TVM controls for vulnerability detection and remediation. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Launch vulnerability scan',
        command: 'POST /api/2.0/fo/scan/?action=launch&scan_title=Security_Scan&ip=10.0.0.0/24',
        type: 'api',
      },
      {
        description: 'Get host vulnerability data',
        command: 'GET /api/2.0/fo/asset/host/vm/detection/?action=list&truncation_limit=100',
        type: 'api',
      },
      {
        description: 'List active scan jobs',
        command: 'GET /api/2.0/fo/scan/?action=list&state=Running',
        type: 'api',
      },
      {
        description: 'Get vulnerability summary by severity',
        command: 'GET /api/2.0/fo/report/?action=list&report_refs=qualys_top_vulnerabilities',
        type: 'api',
      },
      {
        description: 'Search KnowledgeBase for CVE',
        command: 'GET /api/2.0/fo/knowledge_base/vuln/?action=list&details=All&cve_id=CVE-2024-XXXX',
        type: 'api',
      },
      {
        description: 'Export vulnerability data',
        command: 'GET /api/2.0/fo/asset/host/vm/detection/?action=list&output_format=XML&severities=3,4,5',
        type: 'api',
      },
      {
        description: 'List all asset groups',
        command: 'GET /api/2.0/fo/asset/group/?action=list',
        type: 'api',
      },
      {
        description: 'Get CISA KEV vulnerabilities',
        command: 'GET /api/2.0/fo/knowledge_base/vuln/?action=list&details=All&is_exploited=1',
        type: 'api',
      },
      {
        description: 'List PCI compliance scans',
        command: 'GET /api/2.0/fo/scan/compliance/pci/?action=list',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['CA-7', 'RA-5', 'SI-2', 'SI-5', 'CM-8', 'CM-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['CA-7', 'RA-5', 'SI-2', 'SI-5', 'CM-8'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['7.1', '7.2', '7.3', '7.4', '7.5', '7.6', '7.7'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['6.3', '11.3', '11.4'] },
    ],

    relatedTechnologies: ['tenable', 'crowdstrike', 'splunk'],
  },

  {
    id: 'tenable',
    name: 'Tenable Vulnerability Management',
    category: 'security-tools',
    vendor: 'Tenable, Inc.',
    description: 'Exposure management platform for vulnerability assessment, prioritization, and risk analytics',
    officialUrl: 'https://docs.tenable.com/vulnerability-management.htm',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Tenable Vulnerability Management Security Best Practices',
        url: 'https://docs.tenable.com/vulnerability-management/best-practices/security/Content/PDF/Tenable_Vulnerability_Management_Security_Best_Practices_Guide.pdf',
        summary: 'Security configuration guide covering admin accounts, MFA, SAML SSO, API keys, linking keys, activity logs, and vulnerability prioritization.',
        configExamples: [
          {
            title: 'Vulnerability Export Filter - Critical/High VPR',
            language: 'json',
            code: `{
  "filters": {
    "severity": ["critical", "high"],
    "vpr_score": { "gte": 7.0 },
    "state": ["open", "reopened"],
    "since": 30
  },
  "num_assets": 500
}`,
            source: 'Tenable API - Vulnerability Export',
          },
          {
            title: 'Asset Export with Tags',
            language: 'json',
            code: `{
  "chunk_size": 100,
  "filters": {
    "tag.Production": "true",
    "has_agent": true,
    "sources": ["NESSUS_AGENT"]
  }
}`,
            source: 'Tenable API - Asset Export',
          },
          {
            title: 'Scan Policy - Web Application',
            language: 'json',
            code: `{
  "uuid": "ab4bacd2-05f6-425c-9d79-3b38e4bcde3d",
  "settings": {
    "name": "Web App Security Scan",
    "description": "OWASP Top 10 focused scan",
    "folder_id": 123,
    "scanner_id": 1,
    "policy_id": 456,
    "text_targets": "webapp.example.com",
    "launch": "ON_DEMAND"
  }
}`,
            source: 'Tenable Nessus - Scan Configuration',
          },
          {
            title: 'Tag Rule - Auto-tag by Hostname',
            language: 'json',
            code: `{
  "category_name": "Environment",
  "value": "Production",
  "filters": {
    "and": [
      { "field": "hostname", "operator": "match", "value": "prod-*" }
    ]
  }
}`,
            source: 'Tenable Asset Tagging',
          },
          {
            title: 'BAD vs GOOD: Scan Configuration',
            comparisonTitle: 'Scan Configuration',
            language: 'json',
            code: `// BAD: Uncredentialed scan with no prioritization
// Per NIST SP 800-115 §3.1: "Credentialed scanning provides
// more accurate and comprehensive results"
{
  "settings": {
    "name": "Quick-Scan",
    "text_targets": "10.0.0.0/8",        // HUGE scope, no segmentation
    "credentials": {},                    // NO CREDENTIALS - surface only
    "scanner_id": "auto",
    "acls": [{ "permissions": 64 }]       // Overly broad permissions
  },
  "plugins": {
    "families": { "Web Servers": { "status": "disabled" } }  // SKIPPING categories
  }
}

// GOOD: Credentialed, prioritized, scoped scan
{
  "settings": {
    "name": "Production-Security-Assessment",
    "text_targets": "prod-web-segment",
    "credentials": {
      "add": {
        "Host": {
          "SSH": [{ "auth_method": "publickey", "username": "scanner" }],
          "Windows": [{ "auth_method": "kerberos" }]
        }
      }
    },
    "scanner_id": "regional-scanner-1",
    "acls": [{ "permissions": 32, "type": "default" }]
  }
}`,
            source: 'NIST SP 800-115 §3.1 - Credentialed Scanning',
          },
          {
            title: 'BAD vs GOOD: VPR-Based Prioritization',
            comparisonTitle: 'VPR-Based Prioritization',
            language: 'json',
            code: `// BAD: Ignoring VPR, prioritizing only by CVSS
// Per NIST SP 800-40r4 §3.3: "Risk-based prioritization
// should consider exploitability and threat intelligence"
{
  "filters": {
    "severity": ["critical"],            // CVSS only - misses actively exploited
    "state": ["open"]
    // MISSING: vpr_score filter
    // MISSING: exploit_available filter
  }
}

// GOOD: VPR-based prioritization with threat intel
{
  "filters": {
    "vpr_score": { "gte": 7.0 },          // Predictive risk score
    "exploit_available": true,             // Known exploits
    "state": ["open", "reopened"],
    "plugin.attributes.cisa_known_exploited": true  // CISA KEV
  },
  "sort": [
    { "field": "vpr_score", "order": "desc" }
  ]
}`,
            source: 'NIST SP 800-40r4 §3.3 - Risk-Based Prioritization',
          },
          {
            title: 'CLI: Find Assets Not Scanned Recently',
            language: 'bash',
            code: `# Check for assets not scanned in 7+ days
curl -s -X POST "https://cloud.tenable.com/assets/export" \\
  -H "X-ApiKeys: accessKey=$ACCESS_KEY;secretKey=$SECRET_KEY" \\
  -d '{"filters":{"last_assessed":{"lt":"'$(date -d '7 days ago' +%Y-%m-%d)'"}}}' \\
  | jq '.export_uuid'`,
            source: 'Tenable API - Scan Coverage',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-40 Rev. 4: Guide to Enterprise Patch Management Planning',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-40/rev-4/final',
        summary: 'NIST SP 800-40r4 §2.1: "Patching is one of several ways to respond to risks from software vulnerabilities." §3.2: "Organizations should approach patching from a per-asset perspective... Each asset has technical and mission/business characteristics that should be taken into consideration." §3.5: "Organizations should define a maintenance plan for each maintenance group for each applicable risk response scenario." Tenable VPR (Vulnerability Priority Rating) aligns with NIST risk-based prioritization guidance.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-137: Information Security Continuous Monitoring (ISCM)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-137/final',
        summary: 'NIST SP 800-137 §1: "Information security continuous monitoring (ISCM) is defined as maintaining ongoing awareness of information security, vulnerabilities, and threats to support organizational risk management decisions." §2.3: "Tools supporting automated monitoring of some aspects of information systems have become an effective means for both data capture and data analysis. Ease of use, accessibility, and broad applicability across products and across vendors help to ensure that monitoring tools can be readily deployed in support of near real-time, risk-based decision making." Tenable provides continuous vulnerability assessment supporting ISCM programs.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-115: Technical Guide to Information Security Testing and Assessment',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-115/final',
        summary: 'NIST SP 800-115 Abstract: "Provides organizations with recommendations for designing, implementing, and maintaining technical information security testing and assessment processes." §3.1: "Vulnerability scanning is used to identify vulnerabilities in hosts and their services, and can be used to identify outdated software versions, missing patches, and misconfigurations." §4.2: "Target identification and analysis techniques help organizations determine the security posture of their systems." Tenable implements comprehensive vulnerability scanning aligned with NIST security testing methodology.',
        configExamples: [
          {
            title: 'Credentialed Scan Policy - Per NIST SP 800-115 §3.1',
            language: 'json',
            code: `// NIST SP 800-115 §3.1: "Vulnerability scanning is used to identify
// vulnerabilities in hosts and their services"
{
  "uuid": "credentialed-assessment-template",
  "settings": {
    "name": "NIST-Compliant Credentialed Scan",
    "description": "Per NIST SP 800-115 security testing guidance",
    "text_targets": "10.0.0.0/8",
    "launch": "SCHEDULED",
    "enabled": true,
    "scanner_id": 1,
    "credentials": {
      "add": {
        "Host": {
          "SSH": [{ "auth_method": "publickey" }],
          "Windows": [{ "auth_method": "kerberos" }]
        }
      }
    }
  }
}`,
            source: 'NIST SP 800-115 §3.1 - Vulnerability Scanning',
          },
          {
            title: 'Target Analysis Export - Per NIST SP 800-115 §4.2',
            language: 'bash',
            code: `# NIST SP 800-115 §4.2: "Target identification and analysis
# techniques help organizations determine security posture"
curl -X POST "https://cloud.tenable.com/vulns/export" \\
  -H "X-ApiKeys: accessKey=$ACCESS_KEY;secretKey=$SECRET_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "filters": {
      "severity": ["critical", "high"],
      "state": ["open"]
    },
    "num_assets": 1000
  }'`,
            source: 'NIST SP 800-115 §4.2 - Target Analysis',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Continuous Vulnerability Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 7 requires continuous vulnerability management. Tenable provides automated scanning, VPR-based prioritization, and remediation tracking.',
        section: 'Control 7',
      },
      {
        type: 'cisa',
        title: 'CISA BOD 22-01: Known Exploited Vulnerabilities',
        url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
        summary: 'Federal directive on remediating known exploited vulnerabilities. Tenable integrates CISA KEV data and predictive prioritization.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: System Operations (CC7.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC7.1: "To meet its objectives, the entity uses detection and monitoring procedures to identify changes to configurations that result in the introduction of new vulnerabilities, and susceptibilities to newly discovered vulnerabilities." Tenable provides continuous vulnerability assessment, VPR-based risk scoring, and exposure analytics that directly supports CC7.1 requirements for detecting and monitoring vulnerabilities. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.8 - Management of Technical Vulnerabilities',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.8: "Information about technical vulnerabilities of information systems in use shall be obtained in a timely fashion, the organisation\'s exposure to such vulnerabilities shall be evaluated, and appropriate measures taken to address the associated risk." Tenable provides continuous vulnerability intelligence, exposure assessment with VPR scoring, and remediation prioritization that implements A.8.8 requirements for technical vulnerability management. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Threat & Vulnerability Management (TVM)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM TVM-02: "Define, implement and evaluate processes, procedures and technical measures for the detection of vulnerabilities on organizationally managed assets at least monthly." CCM TVM-03: "Define and implement processes, procedures and technical measures for timely remediation of vulnerabilities." Tenable automated scanning and exposure management directly implement CCM TVM controls for vulnerability detection and risk-based remediation. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'List all scans',
        command: 'GET /scans',
        type: 'api',
      },
      {
        description: 'Get vulnerability export',
        command: 'POST /vulns/export { "filters": { "severity": ["critical", "high"] } }',
        type: 'api',
      },
      {
        description: 'List agent groups',
        command: 'GET /scanners/1/agent-groups',
        type: 'api',
      },
      {
        description: 'Get asset list',
        command: 'POST /assets/export { "chunk_size": 100 }',
        type: 'api',
      },
      {
        description: 'Check scan status',
        command: 'GET /scans/{scan_id}/status',
        type: 'api',
      },
      {
        description: 'Download scan report',
        command: 'GET /scans/{scan_id}/export/{file_id}/download',
        type: 'api',
      },
      {
        description: 'Get CISA KEV vulnerabilities',
        command: 'POST /vulns/export { "filters": { "plugin_family": ["CISA Known Exploited Vulnerabilities"] } }',
        type: 'api',
      },
      {
        description: 'List all tags',
        command: 'GET /tags/values',
        type: 'api',
      },
      {
        description: 'Get vulnerability counts by severity',
        command: 'GET /workbenches/vulnerabilities?filter.0.filter=severity&filter.0.quality=eq&filter.0.value=Critical',
        type: 'api',
      },
      {
        description: 'Export compliance data',
        command: 'POST /compliance/export { "asset_uuid": "all" }',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['CA-7', 'RA-5', 'SI-2', 'SI-5', 'CM-8', 'CM-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['CA-7', 'RA-5', 'SI-2', 'SI-5', 'CM-8'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['7.1', '7.2', '7.3', '7.4', '7.5', '7.6', '7.7'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['6.3', '11.3', '11.4'] },
    ],

    relatedTechnologies: ['qualys', 'crowdstrike', 'splunk'],
  },

  {
    id: 'zscaler',
    name: 'Zscaler Zero Trust Exchange',
    category: 'security-tools',
    vendor: 'Zscaler, Inc.',
    description: 'Cloud-native zero trust network security platform for secure internet access (ZIA) and private access (ZPA)',
    officialUrl: 'https://help.zscaler.com/',

    authoritativeSources: [
      {
        type: 'nist',
        title: 'NIST SP 800-207: Zero Trust Architecture',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-207/final',
        summary: 'NIST SP 800-207 §2: "Zero trust (ZT) is the term for an evolving set of cybersecurity paradigms that move defenses from static, network-based perimeters to focus on users, assets, and resources. Zero trust assumes there is no implicit trust granted to assets or user accounts based solely on their physical or network location." §2.1 Tenet 1: "All data sources and computing services are considered resources." Tenet 2: "All communication is secured regardless of network location." Tenet 6: "All resource authentication and authorization are dynamic and strictly enforced before access is allowed." Zscaler ZPA implements these tenets through identity-based micro-segmentation and continuous verification.',
        configExamples: [
          {
            title: 'ZPA Policy - Per NIST SP 800-207 Tenet 6',
            language: 'json',
            code: `// NIST SP 800-207 Tenet 6: "All resource authentication and authorization
// are dynamic and strictly enforced before access is allowed."
{
  "name": "Dynamic-Access-Policy",
  "action": "ALLOW",
  "conditions": [
    { "operands": [{ "objectType": "SAML", "values": ["idp-group-123"] }] },
    { "operands": [{ "objectType": "POSTURE", "values": ["compliant-device"] }] },
    { "operands": [{ "objectType": "COUNTRY_CODE", "values": ["US", "CA"] }] }
  ],
  "operator": "AND"
}`,
            source: 'NIST SP 800-207 Tenet 6 - Dynamic Authorization',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Zscaler ZPA Leading Practices Guide',
        url: 'https://help.zscaler.com/zscaler-deployments-operations/zpa-leading-practices-guide',
        summary: 'Best practices for ZPA deployment including App Connector high availability, segmentation strategies, business-critical app policies, and SIEM integration.',
        configExamples: [
          {
            title: 'Application Segment - Internal Web App',
            language: 'json',
            code: `{
  "name": "Internal-WebApp",
  "domainNames": ["webapp.internal.example.com"],
  "serverGroups": [{ "id": "123456789" }],
  "segmentGroupId": "987654321",
  "tcpPortRanges": ["443", "443"],
  "enabled": true,
  "bypassType": "NEVER",
  "healthCheckType": "DEFAULT",
  "isCnameEnabled": true
}`,
            source: 'Zscaler ZPA API - Application Segments',
          },
          {
            title: 'Access Policy Rule - Require Posture',
            language: 'json',
            code: `{
  "name": "Require-Device-Trust",
  "action": "ALLOW",
  "conditions": [
    {
      "operands": [
        { "objectType": "APP_SEGMENT", "values": ["123456789"] }
      ]
    },
    {
      "operands": [
        { "objectType": "POSTURE", "values": ["device-trust-profile"] }
      ]
    }
  ],
  "operator": "AND"
}`,
            source: 'Zscaler ZPA - Access Policy with Device Trust',
          },
          {
            title: 'Server Group - HA Configuration',
            language: 'json',
            code: `{
  "name": "Production-ServerGroup",
  "description": "HA server group for prod",
  "enabled": true,
  "dynamicDiscovery": false,
  "servers": [
    { "address": "10.0.1.10" },
    { "address": "10.0.1.11" }
  ],
  "appConnectorGroups": [
    { "id": "connector-group-1" },
    { "id": "connector-group-2" }
  ]
}`,
            source: 'Zscaler ZPA - Server Group HA',
          },
          {
            title: 'BAD vs GOOD: Access Policy Configuration',
            comparisonTitle: 'Access Policy Configuration',
            language: 'json',
            code: `// BAD: Overly permissive policy without device posture
// Per NIST SP 800-207 Tenet 6: "Authorization is dynamic
// and strictly enforced before access is allowed"
{
  "name": "Allow-All-Users",
  "action": "ALLOW",
  "conditions": [
    { "operands": [{ "objectType": "APP_SEGMENT", "values": ["*"] }] }
    // MISSING: SAML group conditions
    // MISSING: POSTURE conditions - any device can connect
    // MISSING: COUNTRY_CODE conditions - access from anywhere
  ],
  "operator": "AND"
}

// GOOD: Zero Trust policy with device posture and identity
{
  "name": "Production-Apps-Secure-Access",
  "action": "ALLOW",
  "conditions": [
    { "operands": [{ "objectType": "APP_SEGMENT", "values": ["prod-app-123"] }] },
    { "operands": [{ "objectType": "SAML", "values": ["prod-users-group"] }] },
    { "operands": [{ "objectType": "POSTURE", "values": ["compliant-device-profile"] }] },
    { "operands": [{ "objectType": "COUNTRY_CODE", "values": ["US", "CA"] }] }
  ],
  "operator": "AND",
  "bypassIdp": false
}`,
            source: 'NIST SP 800-207 Tenet 6 - Dynamic Authorization',
          },
          {
            title: 'BAD vs GOOD: Application Segment Configuration',
            comparisonTitle: 'Application Segment Configuration',
            language: 'json',
            code: `// BAD: Broad wildcard domains and ports
// Risk: Exposes more than necessary, violates least privilege
{
  "name": "Internal-Everything",
  "domainNames": ["*.internal.com"],       // TOO BROAD - all subdomains
  "tcpPortRanges": ["1", "65535"],         // ALL PORTS exposed!
  "bypassType": "ALWAYS",                   // BYPASSES inspection!
  "enabled": true
}

// GOOD: Specific app segments with minimal exposure
{
  "name": "HR-Portal",
  "domainNames": ["hr.internal.com"],       // Specific hostname only
  "tcpPortRanges": ["443", "443"],          // HTTPS only
  "bypassType": "NEVER",                    // Full inspection
  "healthCheckType": "DEFAULT",
  "enabled": true,
  "description": "HR portal - PII data, restrict access"
}`,
            source: 'Zscaler Best Practices - Application Segmentation',
          },
          {
            title: 'CLI: Find Policies Without Posture Requirements',
            language: 'bash',
            code: `# Check for policies without device posture requirements
curl -s -X GET "https://config.private.zscaler.com/mgmtconfig/v1/admin/customers/$CUSTOMER_ID/policySet/rules" \\
  -H "Authorization: Bearer $TOKEN" \\
  | jq '.list[] | select(.conditions | map(.operands[].objectType) | contains(["POSTURE"]) | not) | .name'`,
            source: 'Zscaler API - Zero Trust Audit',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-207: Zero Trust Architecture',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-207/final',
        summary: 'NIST SP 800-207 Abstract: "Zero trust assumes there is no implicit trust granted to assets or user accounts based solely on their physical or network location... Zero trust focuses on protecting resources (assets, services, workflows, network accounts, etc.), not network segments, as the network location is no longer seen as the prime component to the security posture of the resource." §2.1: "Authentication and authorization (both subject and device) are discrete functions performed before a session to an enterprise resource is established." Zscaler implements core ZTA principles through identity-based access controls.',
      },
      {
        type: 'cisa',
        title: 'CISA Zero Trust Maturity Model',
        url: 'https://www.cisa.gov/zero-trust-maturity-model',
        summary: 'Federal zero trust guidance aligned with EO 14028. Zscaler supports CISA maturity pillars: identity, devices, networks, applications, and data.',
      },
      {
        type: 'cis',
        title: 'CIS Controls - Network Infrastructure Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 12 requires secure network infrastructure. Zscaler provides cloud-based segmentation and access control without traditional VPNs.',
        section: 'Control 12',
      },
      {
        type: 'vendor',
        title: 'Zscaler ZIA Policy Leading Practices Guide',
        url: 'https://help.zscaler.com/zscaler-deployments-operations/zia-policy-leading-practices-guide',
        summary: 'Zscaler recommends: "A well-configured policy restricts or permits web content access without disrupting the end users or their experience." URL Filtering, Cloud App Control, File Type Control, and Firewall policies should follow Global > Specific > Global pattern. Block QUIC to force HTTP/2 for full inspection.',
        configExamples: [
          {
            title: 'BAD vs GOOD: URL Filtering Policy Order',
            comparisonTitle: 'URL Filtering Policy Order',
            language: 'json',
            code: `// BAD: Only a default allow-all rule (no filtering)
// Risk: All traffic passes without inspection
{
  "rules": [
    { "name": "Default", "action": "ALLOW", "urlCategories": ["ANY"] }
  ]
}

// GOOD: Global > Specific > Global pattern
// Per Zscaler: "Build policies in order: Global Permit, Global Block,
// Group-specific, Location-specific, then Global Blocks"
{
  "rules": [
    { "name": "Trusted-Exceptions", "action": "ALLOW", "urlCategories": ["Custom-Allow"] },
    { "name": "Critical-Blocks", "action": "BLOCK", "urlCategories": ["Custom-Block"] },
    { "name": "Security-Blocks", "action": "BLOCK", "urlCategories": [
        "Malware", "Phishing", "Botnet", "Spyware", "Anonymizer"
    ]},
    { "name": "User-Specific", "groups": ["Marketing"], "action": "ALLOW", "urlCategories": ["Social-Media"] },
    { "name": "Category-Blocks", "action": "BLOCK", "urlCategories": ["Adult", "Gambling", "P2P"] }
  ]
}`,
            source: 'Zscaler ZIA Policy Leading Practices Guide',
          },
          {
            title: 'GOOD: Block QUIC for Full SSL Inspection',
            language: 'json',
            code: `// Zscaler Best Practice: "Block QUIC and force communications into
// HTTP/2 or HTTPS, which SWG fully manages."
// QUIC bypasses SSL inspection - security risk!
{
  "name": "Block-QUIC-Protocol",
  "action": "BLOCK_ICMP",
  "networkServices": ["QUIC"],
  "description": "Block QUIC to ensure all web traffic goes through SSL inspection",
  "icmpBlock": true
}

// ICMP block sends Type 3 (Destination Unreachable) Code 13
// (Communication Administratively Prohibited) for faster client fallback`,
            source: 'Zscaler ZIA Policy Leading Practices - Firewall',
          },
          {
            title: 'BAD vs GOOD: Advanced Policy Settings',
            comparisonTitle: 'Advanced Policy Settings',
            language: 'json',
            code: `// BAD: Default settings without security hardening
{
  "suspiciousNewDomainsLookup": false,  // Missing threat detection
  "aiMlContentCategorization": false,    // Uncategorized sites pass through
  "embeddedSitesCategorization": false,  // Translation bypass allowed
  "safeSearch": false,                   // Explicit content in search results
  "blockDomainFronting": false           // CDN abuse attacks possible
}

// GOOD: Zscaler recommended hardened settings
{
  "suspiciousNewDomainsLookup": true,    // Block newly registered domains
  "aiMlContentCategorization": true,     // AI categorizes unknown sites
  "embeddedSitesCategorization": true,   // Block translation site bypasses
  "safeSearch": true,                    // Enforce on search engines
  "blockDomainFronting": true,           // Block CDN-based evasion
  "cipaCompliance": false                // Enable only for K-12
}`,
            source: 'Zscaler ZIA Advanced Policy Settings',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Security (CC6.6)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.6: "The entity implements logical access security measures to protect against threats from sources outside its system boundaries." Zscaler Zero Trust Exchange eliminates the network perimeter by enforcing identity-based access policies, providing comprehensive boundary protection through cloud-native security controls that directly implement CC6.6 requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.20 - Network Security',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.20: "Networks and network devices shall be secured, managed and controlled to protect information in systems and applications." Zscaler provides secure network connectivity through its cloud-native Zero Trust Exchange, implementing network security controls including encrypted tunnels, identity-based segmentation, and continuous monitoring as required by A.8.20. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Infrastructure & Virtualization Security (IVS)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IVS-09: "Configure network segmentation to isolate sensitive data and systems." CCM IVS-06: "Implement cryptographic mechanisms to protect the confidentiality and integrity of data traversing public networks." Zscaler implements micro-segmentation through application-level access policies and encrypts all traffic through its Zero Trust Exchange, directly supporting CCM IVS controls for network security. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'List App Connector groups',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/appConnectorGroup',
        type: 'api',
      },
      {
        description: 'Get application segments',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/application',
        type: 'api',
      },
      {
        description: 'List access policies',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/policySet/rules',
        type: 'api',
      },
      {
        description: 'Check connector health',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/connector',
        type: 'api',
      },
      {
        description: 'Get user activity logs',
        command: 'POST /api/v1/userActivity { "startTime": "2024-01-01T00:00:00Z" }',
        type: 'api',
      },
      {
        description: 'List server groups',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/serverGroup',
        type: 'api',
      },
      {
        description: 'Get posture profiles',
        command: 'GET /mgmtconfig/v2/admin/customers/{customerId}/posture',
        type: 'api',
      },
      {
        description: 'List SAML IdP configurations',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/idp',
        type: 'api',
      },
      {
        description: 'Get segment groups',
        command: 'GET /mgmtconfig/v1/admin/customers/{customerId}/segmentGroup',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-3', 'AC-4', 'AC-6', 'AC-17', 'SC-7', 'SC-8', 'SI-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-3', 'AC-4', 'AC-6', 'AC-17', 'SC-7', 'SC-8'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['3.3', '4.4', '12.1', '12.2', '12.3', '12.7', '13.4'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '1.4', '7.1', '7.2'] },
    ],

    relatedTechnologies: ['palo-alto', 'okta', 'crowdstrike'],
  },

  {
    id: 'datadog',
    name: 'Datadog',
    category: 'security-tools',
    vendor: 'Datadog, Inc.',
    description: 'Cloud monitoring and security platform with APM, infrastructure monitoring, and cloud security posture management',
    officialUrl: 'https://docs.datadoghq.com/security/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Datadog Security Documentation',
        url: 'https://docs.datadoghq.com/security/',
        summary: 'Security monitoring capabilities including Cloud SIEM, Cloud Security Management, Application Security, and threat detection with real-time alerts.',
        configExamples: [
          {
            title: 'Security Monitoring Rule - SSH Brute Force',
            language: 'json',
            code: `{
  "name": "SSH Brute Force Detection",
  "type": "log_detection",
  "isEnabled": true,
  "queries": [
    {
      "query": "source:auth @evt.name:authentication @evt.outcome:failure",
      "aggregation": "count",
      "groupByFields": ["@network.client.ip"],
      "distinctFields": []
    }
  ],
  "cases": [
    {
      "name": "High",
      "status": "high",
      "condition": "a > 10"
    }
  ],
  "options": {
    "evaluationWindow": 300,
    "keepAlive": 3600
  }
}`,
            source: 'Datadog Security Monitoring API',
          },
          {
            title: 'Log Pipeline - Security Events',
            language: 'json',
            code: `{
  "name": "Security Log Pipeline",
  "isEnabled": true,
  "filter": {
    "query": "source:(cloudtrail OR auth OR syslog)"
  },
  "processors": [
    {
      "type": "grok-parser",
      "name": "Parse security events",
      "source": "message",
      "samples": [],
      "grok": { "matchRules": "auth_rule %{WORD:action}" }
    },
    {
      "type": "status-remapper",
      "name": "Define log status",
      "sources": ["severity"]
    }
  ]
}`,
            source: 'Datadog Log Pipelines',
          },
          {
            title: 'Cloud Security Posture Rule',
            language: 'json',
            code: `{
  "name": "S3 Bucket Public Access",
  "message": "S3 bucket has public access enabled",
  "isEnabled": true,
  "complianceSignalOptions": {
    "defaultActivationStatus": true,
    "defaultGroupByFields": ["@resource"]
  },
  "filters": [
    { "query": "resource_type:aws_s3_bucket" }
  ],
  "cases": [
    {
      "status": "critical",
      "condition": "@public_access_block_configuration.block_public_acls:false"
    }
  ]
}`,
            source: 'Datadog CSPM Rules',
          },
          {
            title: 'BAD: API Key Without Scoping (AVOID)',
            comparisonTitle: 'API Key Scope',
            language: 'json',
            code: `// BAD: API key with full admin access
// Per principle of least privilege: scope keys to minimal required permissions
{
  "name": "production-api-key",
  "key": "xxxxxxxxxx",
  "scopes": []                        // EMPTY = ALL PERMISSIONS!
  // No restrictions on:
  // - Which metrics/logs can be submitted
  // - Which hosts can use this key
  // - IP allowlist
}

// Risk: Compromised key grants full Datadog tenant access
// Attackers can: exfiltrate logs, disable monitors, hide activity

// GOOD: Scoped API keys
{
  "name": "frontend-metrics-only",
  "key": "xxxxxxxxxx",
  "scopes": ["metrics_write"],
  "tags": ["env:production", "team:frontend"],
  "ip_allowlist": ["10.0.0.0/8"]
}`,
            source: 'Datadog API Key Best Practices',
          },
          {
            title: 'BAD: Security Monitor Without Notification (AVOID)',
            comparisonTitle: 'Security Monitor Alerting',
            language: 'json',
            code: `// BAD: Detection rule without proper alerting
// Per NIST SP 800-61r2: "Incidents should be detected as soon as possible"
{
  "name": "Privilege Escalation Detected",
  "type": "log_detection",
  "isEnabled": true,
  "queries": [{ "query": "@evt.name:sudo" }],
  "cases": [{ "status": "high", "condition": "a > 0" }],
  "options": {
    "notify_audit": false,           // NO AUDIT TRAIL
    "notification_preset_name": ""   // NO NOTIFICATIONS!
  },
  "message": ""                      // NO RUNBOOK OR CONTEXT
}

// Risk: Critical security events detected but no one notified
// Average time to detect breach: 197 days without proper alerting

// GOOD: Proper alerting chain
{
  "options": {
    "notify_audit": true,
    "notification_preset_name": "security-oncall"
  },
  "message": "@slack-security-channel @pagerduty-security"
}`,
            source: 'NIST SP 800-61r2 - Incident Detection',
          },
          {
            title: 'BAD: Log Retention Too Short (AVOID)',
            comparisonTitle: 'Security Log Retention',
            language: 'json',
            code: `// BAD: Security logs deleted before investigation possible
// Per NIST SP 800-92 §4.2: Log retention must meet compliance requirements
{
  "index": "security-logs",
  "filter": { "query": "source:cloudtrail" },
  "retention_days": 7,               // ONLY 7 DAYS!
  "exclusion_filters": []
}

// Risk: Cannot investigate incidents discovered after 7 days
// Average dwell time for APT: 197 days
// PCI DSS requires 1 year, HIPAA requires 6 years

// GOOD: Compliance-aligned retention
{
  "index": "security-logs",
  "filter": { "query": "source:cloudtrail" },
  "retention_days": 400,             // > 1 year for PCI compliance
  "rehydration_max_scan_size_in_gb": 100
}`,
            source: 'NIST SP 800-92 §4.2 - Log Retention',
          },
          {
            title: 'BAD: Sensitive Data in Logs Unmasked (AVOID)',
            comparisonTitle: 'Sensitive Data Log Masking',
            language: 'json',
            code: `// BAD: PII/PHI exposed in log data
// Per GDPR/HIPAA: Personal data must be protected
{
  "pipeline": "application-logs",
  "processors": [
    {
      "type": "grok-parser",
      "source": "message"
      // MISSING: Sensitive data scanner!
      // Credit cards, SSNs, API keys visible in logs
    }
  ]
}

// GOOD: Enable Sensitive Data Scanner
{
  "pipeline": "application-logs",
  "processors": [
    {
      "type": "sensitive-data-scanner",
      "scanning_groups": [
        { "rule": "credit_card", "action": "hash" },
        { "rule": "social_security_number", "action": "redact" },
        { "rule": "api_key", "action": "partial_redact" }
      ]
    }
  ]
}`,
            source: 'Datadog Sensitive Data Scanner',
          },
          {
            title: 'CLI: List API Keys',
            language: 'bash',
            code: `# List API keys with last usage date
curl -s "https://api.datadoghq.com/api/v2/api_keys" \\
  -H "DD-API-KEY: $DD_API_KEY" -H "DD-APPLICATION-KEY: $DD_APP_KEY" | \\
  jq '.data[] | {name: .attributes.name, last_used: .attributes.last_used_at}'`,
            source: 'Datadog API - Key Management',
          },
          {
            title: 'CLI: Check Log Retention',
            language: 'bash',
            code: `# Verify log index retention periods
curl -s "https://api.datadoghq.com/api/v1/logs/config/indexes" \\
  -H "DD-API-KEY: $DD_API_KEY" -H "DD-APPLICATION-KEY: $DD_APP_KEY" | \\
  jq '.indexes[] | {name: .name, retention_days: .num_retention_days}'`,
            source: 'Datadog API - Log Management',
          },
          {
            title: 'CLI: List Security Monitors',
            language: 'bash',
            code: `# List security monitors and their status
curl -s "https://api.datadoghq.com/api/v1/monitor?tags=security" \\
  -H "DD-API-KEY: $DD_API_KEY" -H "DD-APPLICATION-KEY: $DD_APP_KEY" | \\
  jq '.[] | {name: .name, status: .overall_state}'`,
            source: 'Datadog API - Security Monitoring',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-92: Guide to Computer Security Log Management',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-92/final',
        summary: 'NIST SP 800-92 §3.4: "Security information and event management software... has the ability to correlate events among multiple logs." §2.2: "Log management is essential to ensuring that computer security records are stored in sufficient detail for an appropriate period of time. Routine log analysis is beneficial for identifying security incidents, policy violations, fraudulent activity, and operational problems." Datadog Cloud SIEM implements centralized log management aligned with NIST guidance.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-137: Information Security Continuous Monitoring (ISCM)',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-137/final',
        summary: 'NIST SP 800-137 §2.1: "Information security continuous monitoring (ISCM) is defined as maintaining ongoing awareness of information security, vulnerabilities, and threats to support organizational risk management decisions." §3.1: "Through the use of automation, it is possible to monitor a greater number of security metrics with fewer resources, higher frequency." §3.2: "Metrics and dashboards can be useful in assessing, normalizing, communicating, and correlating monitoring activities." Datadog provides ISCM capabilities through automated monitoring, dashboards, and real-time alerting.',
        configExamples: [
          {
            title: 'Security Metric Monitor - Per NIST SP 800-137 §3.1',
            language: 'json',
            code: `// NIST SP 800-137 §3.1: "Through the use of automation, it is possible
// to monitor a greater number of security metrics with fewer resources."
{
  "name": "Failed Authentication Rate",
  "type": "metric alert",
  "query": "sum(last_5m):sum:auth.failures{*}.as_count() > 100",
  "message": "High rate of authentication failures detected",
  "options": {
    "thresholds": { "critical": 100, "warning": 50 },
    "notify_audit": true,
    "include_tags": true
  }
}`,
            source: 'NIST SP 800-137 §3.1 - Automated Monitoring',
          },
          {
            title: 'Security Dashboard - Per NIST SP 800-137 §3.2',
            language: 'json',
            code: `// NIST SP 800-137 §3.2: "Metrics and dashboards can be useful in
// assessing, normalizing, communicating, and correlating monitoring activities."
{
  "title": "Security Posture Dashboard",
  "widgets": [
    {
      "definition": {
        "type": "query_value",
        "title": "Critical Vulnerabilities",
        "requests": [{ "q": "sum:cspm.findings{severity:critical}" }]
      }
    },
    {
      "definition": {
        "type": "timeseries",
        "title": "Security Signals Trend",
        "requests": [{ "q": "sum:security_monitoring.signal{status:high}.as_count()" }]
      }
    }
  ]
}`,
            source: 'NIST SP 800-137 §3.2 - Security Dashboards',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Audit Log Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 8 requires centralized log collection. Datadog Log Management provides collection, processing, and analysis with security-focused dashboards.',
        section: 'Control 8',
      },
      {
        type: 'cisa',
        title: 'CISA Cloud Security Technical Reference Architecture',
        url: 'https://www.cisa.gov/resources-tools/resources/cloud-security-technical-reference-architecture',
        summary: 'Federal cloud security guidance. Datadog Cloud Security Management helps implement CSPM, workload security, and compliance monitoring.',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: System Operations',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC7.2: "The entity monitors system components and the operation of those components for anomalies that are indicative of malicious acts, natural disasters, and errors affecting the ability of the entity to meet its objectives." CC7.1: "The entity uses detection and monitoring procedures." Datadog provides continuous monitoring and anomaly detection supporting SOC 2 System Operations requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.16 - Monitoring Activities',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.16: "Networks, systems and applications shall be monitored for anomalous behaviour and appropriate actions taken to evaluate potential information security incidents." Monitoring should include activities to detect unauthorized processing, inappropriate behavior, and potential security incidents. Datadog provides comprehensive monitoring supporting ISO 27001 requirements. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Logging and Monitoring (LOG)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM LOG-01: "Logging and monitoring policies and procedures shall be established, documented, approved, communicated, applied, evaluated, and maintained." CCM LOG-03: "Security-related events shall be identified and logged." CCM LOG-08: "Automated alerting mechanisms shall be implemented to notify responsible parties of anomalies." Datadog provides unified observability with security monitoring, alerting, and CSPM capabilities directly implementing CCM LOG domain controls. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Get security signals',
        command: 'GET /api/v2/security_monitoring/signals?filter[query]=status:high',
        type: 'api',
      },
      {
        description: 'List security rules',
        command: 'GET /api/v2/security_monitoring/rules',
        type: 'api',
      },
      {
        description: 'Get cloud security findings',
        command: 'GET /api/v2/csm/findings?filter[query]=severity:critical',
        type: 'api',
      },
      {
        description: 'Create security suppression rule',
        command: 'POST /api/v2/security_monitoring/configuration/suppressions { "data": { "type": "suppression" } }',
        type: 'api',
      },
      {
        description: 'Query logs for security events',
        command: 'POST /api/v2/logs/events/search { "filter": { "query": "service:security" } }',
        type: 'api',
      },
      {
        description: 'List log pipelines',
        command: 'GET /api/v1/logs/config/pipelines',
        type: 'api',
      },
      {
        description: 'Get CSPM compliance summary',
        command: 'GET /api/v2/compliance/findings?filter[rule_id]=cis-aws',
        type: 'api',
      },
      {
        description: 'List active monitors',
        command: 'GET /api/v1/monitor?tags=security',
        type: 'api',
      },
      {
        description: 'Get audit trail events',
        command: 'GET /api/v2/audit/events?filter[query]=@action_name:login',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AU-2', 'AU-3', 'AU-6', 'AU-12', 'SI-4', 'CA-7', 'IR-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AU-2', 'AU-3', 'AU-6', 'AU-12', 'SI-4', 'CA-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['8.1', '8.2', '8.5', '8.11', '8.12', '13.1'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['10.2', '10.3', '10.4', '10.5', '10.7', '11.5'] },
    ],

    relatedTechnologies: ['splunk', 'aws', 'azure', 'gcp'],
  },

  {
    id: 'duo-security-hardening',
    name: 'Duo MFA Hardening',
    category: 'identity',
    vendor: 'Cisco Systems, Inc.',
    description: 'Multi-factor authentication and zero trust access platform with device trust and adaptive authentication',
    officialUrl: 'https://duo.com/docs',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Best Practices for Hardening MFA with Duo',
        url: 'https://help.duo.com/s/article/7882',
        summary: 'CISA-aligned guidance on phishing-resistant MFA. Covers FIDO2/WebAuthn, Verified Duo Push, user lockout, fraud reporting, and risk-based authentication.',
        configExamples: [
          {
            title: 'Verified Duo Push Policy',
            language: 'json',
            code: `{
  "policy_name": "Verified Push Required",
  "settings": {
    "authentication_methods": {
      "duo_push": {
        "enabled": true,
        "verified_push": {
          "enabled": true,
          "require_code_match": true
        }
      }
    }
  }
}`,
            source: 'Duo Best Practices - Push Bombing Prevention',
          },
          {
            title: 'User Lockout Settings',
            language: 'json',
            code: `{
  "lockout_threshold": 10,
  "lockout_duration_minutes": 30,
  "lockout_enabled": true,
  "fraud_detection": {
    "enabled": true,
    "require_admin_approval": true
  }
}`,
            source: 'Duo Best Practices - Brute Force Protection',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-63B: Digital Identity Guidelines - Authentication',
        url: 'https://pages.nist.gov/800-63-3/sp800-63b.html',
        summary: 'NIST SP 800-63B §4.2: "AAL2 provides high confidence that the claimant controls authenticator(s) bound to the subscriber\'s account. Proof of possession and control of two different authentication factors is required." §4.3: "AAL3 authentication requires a hardware-based authenticator and an authenticator that provides verifier impersonation resistance." §5.2.5: "Verifiers SHALL NOT prompt subscribers to use a specific type of authenticator." Duo supports AAL2 with push/OTP and AAL3 with FIDO2 security keys.',
        configExamples: [
          {
            title: 'FIDO2/WebAuthn Policy for AAL3 (§4.3)',
            language: 'json',
            code: `// NIST SP 800-63B §4.3: "AAL3 authentication requires a hardware-based
// authenticator and an authenticator that provides verifier impersonation
// resistance." FIDO2/WebAuthn meets both requirements.
{
  "policy_name": "AAL3 Phishing-Resistant",
  "settings": {
    "authentication_methods": {
      "webauthn": {
        "enabled": true,
        "platform_authenticators": true,
        "roaming_authenticators": true
      },
      "duo_push": { "enabled": false },
      "phone_callback": { "enabled": false },
      "sms": { "enabled": false }
    },
    "require_enrollment": true
  }
}`,
            source: 'NIST SP 800-63B §4.3 - AAL3 Requirements',
          },
        ],
      },
      {
        type: 'cisa',
        title: 'CISA Implementing Phishing-Resistant MFA',
        url: 'https://www.cisa.gov/sites/default/files/publications/fact-sheet-implementing-phishing-resistant-mfa-508c.pdf',
        summary: 'Federal guidance on phishing-resistant MFA. Duo implements FIDO2/WebAuthn and Verified Push to combat push bombing and MFA fatigue attacks.',
        configExamples: [
          {
            title: 'Risk-Based Authentication Policy',
            language: 'json',
            code: `{
  "policy_name": "Risk-Based Auth",
  "settings": {
    "risk_based_authentication": {
      "enabled": true,
      "low_risk": "allow_remembered_devices",
      "medium_risk": "require_2fa",
      "high_risk": "require_verified_push"
    },
    "remembered_device_duration_days": 30,
    "anonymous_ip_blocking": true
  }
}`,
            source: 'CISA Phishing-Resistant MFA Guidance',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Account Management',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Controls 5 and 6 require MFA for privileged and remote access. Duo provides universal MFA integration with adaptive policies.',
        section: 'Controls 5-6',
        configExamples: [
          {
            title: 'Trusted Endpoints Policy',
            language: 'json',
            code: `{
  "policy_name": "Device Trust Required",
  "settings": {
    "device_health": {
      "require_screen_lock": true,
      "require_encryption": true,
      "require_firewall": true,
      "block_rooted_jailbroken": true
    },
    "trusted_endpoints": {
      "mode": "require_for_all",
      "allow_unmanaged": false
    }
  }
}`,
            source: 'CIS Control 5.4 - Device Security',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Controls',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.1: "The entity implements logical access security software, infrastructure, and architectures over protected information assets to protect them from security events." CC6.2: "Prior to issuing system credentials and granting system access, the entity registers and authorizes new internal and external users." CC6.3: "The entity authorizes, modifies, or removes access to data, software, functions, and other protected information assets based on roles." Duo MFA provides access controls aligned with SOC 2 requirements. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A - Identity & Authentication',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.5.16: "The full lifecycle of identities shall be managed." A.5.17: "Authentication information shall be controlled through a management process." A.8.5: "Secure authentication procedures shall be implemented in accordance with the information access restriction policy." Duo supports ISO 27001 authentication requirements through adaptive MFA and device trust. Source: ISO/IEC 27001:2022 Annex A.',
      },
    ],

    commands: [
      {
        description: 'List all users',
        command: 'GET /admin/v1/users',
        type: 'api',
      },
      {
        description: 'Get user authentication logs',
        command: 'GET /admin/v2/logs/authentication',
        type: 'api',
      },
      {
        description: 'List all integrations',
        command: 'GET /admin/v1/integrations',
        type: 'api',
      },
      {
        description: 'Check user bypass status',
        command: 'GET /admin/v1/users/{user_id}/bypass_codes',
        type: 'api',
      },
      {
        description: 'Get policy settings',
        command: 'GET /admin/v2/policies',
        type: 'api',
      },
      {
        description: 'List authentication devices',
        command: 'GET /admin/v1/users/{user_id}/phones',
        type: 'api',
      },
      {
        description: 'Get admin activity logs',
        command: 'GET /admin/v1/logs/administrator',
        type: 'api',
      },
      {
        description: 'Check trust monitor events',
        command: 'GET /admin/v1/trust_monitor/events',
        type: 'api',
      },
      {
        description: 'List WebAuthn credentials for user',
        command: 'GET /admin/v1/users/{user_id}/webauthncredentials',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['IA-2', 'IA-2(1)', 'IA-2(2)', 'IA-2(6)', 'IA-5', 'AC-7', 'AC-11'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['IA-2', 'IA-2(1)', 'IA-2(2)', 'IA-5', 'AC-7'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['5.2', '6.3', '6.4', '6.5'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['8.3', '8.4', '8.5'] },
    ],

    relatedTechnologies: ['okta', 'entra-id', 'auth0', 'zscaler'],
  },

  {
    id: 'servicenow',
    name: 'ServiceNow',
    category: 'security-tools',
    vendor: 'ServiceNow, Inc.',
    description: 'Enterprise IT service management and GRC platform with security operations and vulnerability response',
    officialUrl: 'https://www.servicenow.com/docs/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'ServiceNow Security Best Practices Guide',
        url: 'https://www.servicenow.com/content/dam/servicenow-assets/public/en-us/doc-type/resource-center/white-paper/instance-security-best-practice.pdf',
        summary: 'Comprehensive security guide covering instance hardening, shared responsibility, security center settings, and compliance configurations.',
        configExamples: [
          {
            title: 'Security Incident Response Workflow',
            language: 'json',
            code: `{
  "table": "sn_si_incident",
  "workflow": {
    "name": "Security Incident Response",
    "trigger": {
      "condition": "severity >= 2"
    },
    "activities": [
      {
        "type": "notification",
        "recipients": "security_team",
        "template": "security_incident_alert"
      },
      {
        "type": "task",
        "assignment_group": "Security Operations",
        "sla": "P1_SLA"
      }
    ]
  }
}`,
            source: 'ServiceNow Security Incident Response',
          },
          {
            title: 'Instance Security Properties',
            language: 'json',
            code: `{
  "glide.security.use_csrf_token": "true",
  "glide.security.strict.csrf_validation": "true",
  "glide.security.securewebservice.useronly": "true",
  "glide.basicauth.required": "true",
  "glide.security.cookie.samesite": "Strict",
  "glide.security.xss_protection": "1; mode=block",
  "glide.session.timeout": "900"
}`,
            source: 'ServiceNow Instance Hardening',
          },
          {
            title: 'Vulnerability Response Integration',
            language: 'json',
            code: `{
  "integration": "Tenable",
  "table": "sn_vul_vulnerable_item",
  "mapping": {
    "asset": "cmdb_ci",
    "severity": "risk_score",
    "cve": "vulnerability_id",
    "remediation": "remediation_notes"
  },
  "sla": {
    "critical": "72h",
    "high": "168h",
    "medium": "720h"
  }
}`,
            source: 'ServiceNow VR Third-Party Integration',
          },
          {
            title: 'BAD vs GOOD: Instance Security Properties',
            comparisonTitle: 'Instance Security Properties',
            language: 'json',
            code: `// BAD: Weak security properties - common misconfigurations
// Per ServiceNow Best Practices: "Instance hardening is essential"
{
  "glide.security.use_csrf_token": "false",        // CSRF vulnerable!
  "glide.security.strict.csrf_validation": "false",
  "glide.basicauth.required": "false",             // Allows anonymous
  "glide.security.cookie.samesite": "None",        // Cross-site allowed
  "glide.session.timeout": "86400",                // 24 hours - too long!
  "glide.security.xss_protection": "0",            // XSS protection OFF!
  "glide.ui.escape_html_list": "false"             // HTML injection risk
}

// GOOD: Hardened security properties
{
  "glide.security.use_csrf_token": "true",
  "glide.security.strict.csrf_validation": "true",
  "glide.security.securewebservice.useronly": "true",
  "glide.basicauth.required": "true",
  "glide.security.cookie.samesite": "Strict",
  "glide.security.xss_protection": "1; mode=block",
  "glide.session.timeout": "900",                   // 15 min timeout
  "glide.ui.escape_html_list": "true"
}`,
            source: 'ServiceNow Instance Hardening Guide',
          },
          {
            title: 'BAD vs GOOD: Access Control Configuration',
            comparisonTitle: 'Access Control Configuration',
            language: 'json',
            code: `// BAD: Overly permissive ACLs and roles
// Risk: Data exposure, unauthorized access, audit failures
{
  "acl": {
    "table": "incident",
    "operation": "read",
    "script": "return true",                        // ALLOWS ALL!
    "role": null,                                   // No role required
    "admin_overrides": false
  },
  "role_assignment": {
    "user": "new_contractor",
    "roles": ["admin", "security_admin", "itil"]    // EXCESSIVE roles
  }
}

// GOOD: Principle of least privilege
{
  "acl": {
    "table": "incident",
    "operation": "read",
    "script": "return gs.hasRole('itil') || current.assigned_to == gs.getUserID()",
    "role": "itil",
    "admin_overrides": true
  },
  "role_assignment": {
    "user": "new_contractor",
    "roles": ["itil_light"],                        // Minimal role
    "groups": ["IT_Support_L1"],                    // Via group membership
    "expiration": "90 days"                         // Time-limited
  }
}`,
            source: 'ServiceNow ACL Best Practices',
          },
          {
            title: 'CLI: Check CSRF Token Setting',
            language: 'bash',
            code: `# Query system properties for CSRF token security setting
curl -s -u "$SNOW_USER:$SNOW_PASS" \\
  "https://$INSTANCE.service-now.com/api/now/table/sys_properties" \\
  -G --data-urlencode "sysparm_query=name=glide.security.use_csrf_token" \\
  | jq '.result[0].value'`,
            source: 'ServiceNow API - Security Audit',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'ServiceNow Instance Security Hardening',
        url: 'https://www.servicenow.com/docs/bundle/zurich-platform-security/page/administer/security-center/concept/sc-hardening.html',
        summary: 'Official hardening settings including authentication, session management, encryption, access controls, and security properties.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-53 Rev 5 Control Framework',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-53/rev-5/final',
        summary: 'ServiceNow GRC and SecOps modules map to NIST 800-53 controls for risk management, vulnerability response, and compliance tracking.',
      },
      {
        type: 'nist',
        title: 'NIST SP 800-53A Rev. 5: Assessing Security and Privacy Controls',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-53/a/r5/final',
        summary: 'NIST SP 800-53Ar5 Abstract: "This publication provides a methodology and set of procedures for conducting assessments of security and privacy controls employed within systems and organizations within an effective risk management framework. The assessment procedures are customizable and can be easily tailored to provide organizations with the needed flexibility to conduct security and privacy control assessments that support organizational risk management processes." ServiceNow GRC supports automated control assessments aligned with NIST methodology.',
        configExamples: [
          {
            title: 'Control Assessment Record',
            language: 'json',
            code: `// NIST SP 800-53Ar5: "The assessment procedures, executed at
// various phases of the system development life cycle, are consistent
// with the security and privacy controls in NIST SP 800-53."
{
  "table": "sn_compliance_control_assessment",
  "record": {
    "control": "AC-2",
    "framework": "NIST 800-53 Rev 5",
    "assessment_method": "examine,interview,test",
    "assessment_objects": "account_management_policy,system_administrators",
    "expected_results": "compliant",
    "actual_results": "compliant_with_findings",
    "findings": "Minor gaps in account review documentation"
  }
}`,
            source: 'NIST SP 800-53Ar5 - Control Assessment Methodology',
          },
          {
            title: 'Assessment Plan Configuration',
            language: 'json',
            code: `// NIST SP 800-53Ar5: "Information on building effective security
// and privacy assessment plans is also provided with guidance on
// analyzing assessment results."
{
  "table": "sn_compliance_assessment_plan",
  "plan": {
    "name": "Annual NIST 800-53 Assessment",
    "scope": "Production Systems",
    "controls_in_scope": ["AC", "AU", "IA", "SC"],
    "assessment_depth": "comprehensive",
    "schedule": {
      "frequency": "annual",
      "duration_weeks": 8,
      "phases": ["planning", "execution", "reporting"]
    },
    "team": ["assessor", "control_owner", "system_admin"]
  }
}`,
            source: 'NIST SP 800-53Ar5 - Assessment Planning',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-61 Rev. 2: Computer Security Incident Handling Guide',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-61/rev-2/final',
        summary: 'NIST SP 800-61r2 §2.3: "The incident response policy...defines which events are considered incidents, establishes the organizational structure for incident response, defines roles and responsibilities, and lists the requirements for reporting incidents." §3.2.6: "Prioritizing the handling of the incident is perhaps the most critical decision point in the incident handling process." §3.4: "After an incident has been contained and eradicated...organizations should hold a lessons learned meeting to improve security measures and the incident handling process itself."',
        configExamples: [
          {
            title: 'Security Incident Priority Matrix (§3.2.6)',
            language: 'json',
            code: `// NIST SP 800-61r2 §3.2.6: "Prioritizing the handling of the incident
// is perhaps the most critical decision point in the incident handling process."
{
  "table": "sn_si_incident",
  "priority_matrix": {
    "functional_impact": {
      "none": 0, "low": 1, "medium": 2, "high": 3
    },
    "information_impact": {
      "none": 0, "privacy_breach": 3, "proprietary_breach": 2, "integrity_loss": 3
    },
    "recoverability": {
      "regular": 0, "supplemented": 1, "extended": 2, "not_recoverable": 3
    }
  },
  "sla_mapping": {
    "P1": { "response": "15m", "resolution": "4h" },
    "P2": { "response": "1h", "resolution": "24h" },
    "P3": { "response": "4h", "resolution": "72h" }
  }
}`,
            source: 'NIST SP 800-61r2 §3.2.6 - Incident Prioritization',
          },
          {
            title: 'Lessons Learned Workflow (§3.4)',
            language: 'json',
            code: `// NIST SP 800-61r2 §3.4: "After an incident has been contained...
// organizations should hold a lessons learned meeting to improve
// security measures and the incident handling process itself."
{
  "table": "sn_si_incident",
  "workflow": "post_incident_review",
  "trigger": { "state": "resolved", "priority": ["P1", "P2"] },
  "activities": [
    {
      "type": "task",
      "short_description": "Conduct Lessons Learned Meeting",
      "assignment_group": "Security Operations",
      "checklist": [
        "What happened and when?",
        "How well did staff perform?",
        "What could staff do differently?",
        "What additional resources are needed?"
      ]
    },
    {
      "type": "change_request",
      "template": "security_improvement",
      "auto_create": true
    }
  ]
}`,
            source: 'NIST SP 800-61r2 §3.4 - Post-Incident Activity',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Controls - Security Operations',
        url: 'https://www.cisecurity.org/controls/v8',
        summary: 'CIS Control 17 requires incident response management. ServiceNow Security Operations provides SOAR capabilities and incident workflows.',
        section: 'Control 17',
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: System Operations (CC7.1)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC7.1: "The entity implements policies and procedures to prevent, detect, and respond to actual and potential system failures, compromises and other events... The incident response program is updated to reflect changes in the entity\'s environment." ServiceNow provides comprehensive incident response workflows, SOAR playbooks, and continuous improvement processes that directly implement CC7.1 requirements for incident detection and response. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 5.24 - Information Security Incident Management Planning and Preparation',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.5.24: "The organization shall plan and prepare for managing information security incidents by defining, establishing and communicating information security incident management processes, roles and responsibilities." ServiceNow Security Incident Response module provides structured incident workflows, role-based assignments, escalation procedures, and lessons learned processes that implement A.5.24 requirements for incident management. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Security Incident Management (SEF)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM SEF-02: "Establish, document, approve, communicate, apply, evaluate and maintain policies and procedures for incident management." CCM SEF-03: "Create and maintain an incident response plan that includes preparation, detection, response, recovery, and post-incident review." ServiceNow GRC and Security Operations modules provide comprehensive policy management, incident response orchestration, and audit workflows that directly implement CCM SEF controls. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Get security incidents',
        command: 'GET /api/now/table/sn_si_incident?sysparm_limit=10',
        type: 'api',
      },
      {
        description: 'List vulnerability items',
        command: 'GET /api/now/table/sn_vul_vulnerable_item?sysparm_query=state!=6',
        type: 'api',
      },
      {
        description: 'Check security properties',
        command: 'GET /api/now/table/sys_properties?sysparm_query=nameLIKEglide.security',
        type: 'api',
      },
      {
        description: 'Get GRC risks',
        command: 'GET /api/now/table/sn_risk_risk?sysparm_limit=10',
        type: 'api',
      },
      {
        description: 'List active users',
        command: 'GET /api/now/table/sys_user?sysparm_query=active=true&sysparm_fields=user_name,email,roles',
        type: 'api',
      },
      {
        description: 'Get compliance controls',
        command: 'GET /api/now/table/sn_compliance_control?sysparm_query=active=true',
        type: 'api',
      },
      {
        description: 'List audit results',
        command: 'GET /api/now/table/sn_audit_result?sysparm_query=state=open',
        type: 'api',
      },
      {
        description: 'Get CMDB configuration items',
        command: 'GET /api/now/table/cmdb_ci?sysparm_query=sys_class_name=cmdb_ci_server',
        type: 'api',
      },
      {
        description: 'List security incident tasks',
        command: 'GET /api/now/table/sn_si_task?sysparm_query=state!=7',
        type: 'api',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['IR-4', 'IR-5', 'IR-6', 'IR-8', 'CA-5', 'CA-7', 'PM-4', 'RA-5', 'SI-2'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['IR-4', 'IR-5', 'IR-6', 'CA-5', 'CA-7', 'RA-5', 'SI-2'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['7.1', '7.5', '17.1', '17.2', '17.3', '17.4', '17.5', '17.6'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['6.3', '10.7', '11.3', '12.10'] },
    ],

    relatedTechnologies: ['splunk', 'qualys', 'tenable', 'crowdstrike'],
  },

  {
    id: 'palo-alto',
    name: 'Palo Alto Networks',
    category: 'security-tools',
    vendor: 'Palo Alto Networks, Inc.',
    description: 'Next-generation firewall and cloud security platform with advanced threat prevention and zero trust capabilities',
    officialUrl: 'https://docs.paloaltonetworks.com/',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'Palo Alto Networks Best Practices',
        url: 'https://docs.paloaltonetworks.com/best-practices',
        summary: 'Comprehensive security best practices including administrative access, security policy, decryption, DoS protection, zero trust, and Panorama management.',
        configExamples: [
          {
            title: 'Security Policy - Deny Inbound by Default',
            language: 'xml',
            code: `<entry name="deny-all-inbound">
  <from><member>untrust</member></from>
  <to><member>trust</member></to>
  <source><member>any</member></source>
  <destination><member>any</member></destination>
  <application><member>any</member></application>
  <service><member>any</member></service>
  <action>deny</action>
  <log-start>yes</log-start>
  <log-end>yes</log-end>
</entry>`,
            source: 'Palo Alto Best Practices - Security Policy',
          },
          {
            title: 'Management Profile - Restrict Access',
            language: 'xml',
            code: `<entry name="mgmt-restricted">
  <https>yes</https>
  <ssh>yes</ssh>
  <http>no</http>
  <telnet>no</telnet>
  <snmp>no</snmp>
  <permitted-ip>
    <entry name="10.0.0.0/8"/>
  </permitted-ip>
</entry>`,
            source: 'Palo Alto Best Practices - Admin Access',
          },
          {
            title: 'BAD vs GOOD: Security Policy - Application Identification',
            comparisonTitle: 'Application Identification Enforcement',
            language: 'xml',
            code: `<!-- BAD: "Any" application rule bypasses App-ID protection -->
<!-- Per NIST SP 800-41: "Application-aware firewalls can identify
     and control traffic based on the application layer protocol" -->
<entry name="allow-outbound-any">
  <from><member>trust</member></from>
  <to><member>untrust</member></to>
  <source><member>any</member></source>
  <destination><member>any</member></destination>
  <application><member>any</member></application>     <!-- BAD -->
  <service><member>any</member></service>             <!-- BAD -->
  <action>allow</action>
</entry>

<!-- GOOD: Application-specific rules with App-ID enforcement -->
<entry name="allow-web-apps">
  <from><member>trust</member></from>
  <to><member>untrust</member></to>
  <source><member>user-workstations</member></source>
  <destination><member>any</member></destination>
  <application>
    <member>web-browsing</member>
    <member>ssl</member>
    <member>ms-office-web-apps</member>
  </application>
  <service><member>application-default</member></service>  <!-- GOOD -->
  <action>allow</action>
  <profile-setting>
    <group><member>strict</member></group>
  </profile-setting>
</entry>`,
            source: 'NIST SP 800-41 §3.2 - Application-Aware Filtering',
          },
          {
            title: 'BAD vs GOOD: Threat Prevention Profile Assignment',
            comparisonTitle: 'Threat Prevention Profile Assignment',
            language: 'xml',
            code: `<!-- BAD: Security rules without threat prevention profiles -->
<!-- Per DISA STIG PANW-IP-000013: "The Palo Alto Networks security
     platform must apply anti-virus to all traffic." -->
<entry name="allow-servers-no-protection">
  <from><member>dmz</member></from>
  <to><member>internal</member></to>
  <action>allow</action>
  <!-- MISSING: No profile-setting! No threat inspection -->
</entry>

<!-- GOOD: Comprehensive threat prevention with all profiles -->
<entry name="allow-servers-protected">
  <from><member>dmz</member></from>
  <to><member>internal</member></to>
  <action>allow</action>
  <profile-setting>
    <profiles>
      <virus><member>strict</member></virus>
      <spyware><member>strict</member></spyware>
      <vulnerability><member>strict</member></vulnerability>
      <url-filtering><member>default</member></url-filtering>
      <file-blocking><member>strict file blocking</member></file-blocking>
      <wildfire-analysis><member>default</member></wildfire-analysis>
    </profiles>
  </profile-setting>
  <log-start>yes</log-start>
  <log-end>yes</log-end>
</entry>`,
            source: 'DISA PAN-OS STIG V2R2 - PANW-IP-000013',
          },
          {
            title: 'BAD vs GOOD: Decryption Policy',
            comparisonTitle: 'Decryption Policy',
            language: 'xml',
            code: `<!-- BAD: No SSL/TLS decryption - blind to encrypted threats -->
<!-- Per NIST SP 800-41 §5.4: "Organizations should be aware of the
     limitations of stateful inspection when applications encrypt
     their communications." -->
<!-- MISSING: No decryption policy = no visibility into ~80% of traffic -->

<!-- GOOD: Forward proxy decryption for threat inspection -->
<entry name="decrypt-outbound-ssl">
  <from><member>trust</member></from>
  <to><member>untrust</member></to>
  <source><member>any</member></source>
  <destination><member>any</member></destination>
  <category><member>any</member></category>
  <service><member>any</member></service>
  <type>
    <ssl-forward-proxy>
      <decrypt>yes</decrypt>
    </ssl-forward-proxy>
  </type>
  <action>decrypt</action>
</entry>
<!-- Exclude sensitive categories from decryption -->
<entry name="no-decrypt-financial-health">
  <from><member>trust</member></from>
  <to><member>untrust</member></to>
  <category>
    <member>financial-services</member>
    <member>health-and-medicine</member>
  </category>
  <type>
    <ssl-forward-proxy>
      <decrypt>no</decrypt>
    </ssl-forward-proxy>
  </type>
  <action>no-decrypt</action>
</entry>`,
            source: 'NIST SP 800-41 §5.4 - Encrypted Traffic Inspection',
          },
          {
            title: 'CLI: Find Rules with application=any',
            language: 'bash',
            code: `# Find overly permissive rules using application=any
curl -sk "https://$PANOS_HOST/api/?type=config&action=get&xpath=/config/devices/entry/vsys/entry/rulebase/security/rules&key=$API_KEY" \\
  | xmllint --xpath "//entry[application/member='any']/name/text()" - 2>/dev/null`,
            source: 'Palo Alto XML API - Security Audit',
          },
          {
            title: 'CLI: Find Rules Without Security Profiles',
            language: 'bash',
            code: `# Find allow rules missing threat prevention profiles
curl -sk "https://$PANOS_HOST/api/?type=config&action=get&xpath=/config/devices/entry/vsys/entry/rulebase/security/rules&key=$API_KEY" \\
  | xmllint --xpath "//entry[action='allow' and not(profile-setting)]/name/text()" - 2>/dev/null`,
            source: 'Palo Alto XML API - STIG Compliance',
          },
        ],
      },
      {
        type: 'cis',
        title: 'CIS Palo Alto Networks Firewall Benchmark',
        url: 'https://www.cisecurity.org/benchmark/palo_alto_networks',
        summary: 'Security configuration baseline for PAN-OS firewalls. Covers management plane, authentication, logging, threat prevention, and zone protection.',
        configExamples: [
          {
            title: 'Zone Protection Profile - Flood Protection',
            language: 'xml',
            code: `<entry name="strict-zone-protection">
  <flood>
    <tcp-syn>
      <enable>yes</enable>
      <alert-rate>10000</alert-rate>
      <activate-rate>10000</activate-rate>
      <maximal-rate>40000</maximal-rate>
    </tcp-syn>
    <udp>
      <enable>yes</enable>
      <alert-rate>10000</alert-rate>
    </udp>
  </flood>
  <scan>
    <entry name="8001">
      <action><alert/></action>
      <interval>2</interval>
      <threshold>100</threshold>
    </entry>
  </scan>
</entry>`,
            source: 'CIS PAN-OS Benchmark v1.1 - Zone Protection',
          },
          {
            title: 'Logging Settings - Forward All',
            language: 'xml',
            code: `<entry name="forward-all-logs">
  <match-list>
    <entry name="threat-logs">
      <send-to-panorama>yes</send-to-panorama>
      <log-type>threat</log-type>
      <filter>All Logs</filter>
    </entry>
    <entry name="traffic-logs">
      <send-to-panorama>yes</send-to-panorama>
      <log-type>traffic</log-type>
      <filter>All Logs</filter>
    </entry>
  </match-list>
</entry>`,
            source: 'CIS PAN-OS Benchmark v1.1 - Logging',
          },
        ],
      },
      {
        type: 'disa-stig',
        title: 'DISA Palo Alto Networks STIG',
        url: 'https://public.cyber.mil/stigs/',
        summary: 'DoD security requirements for Palo Alto firewalls covering management access, logging, security policies, and threat prevention settings.',
        configExamples: [
          {
            title: 'Threat Prevention Profile - Block Critical',
            language: 'xml',
            code: `<entry name="strict-threat-prevention">
  <virus>
    <member>strict</member>
  </virus>
  <spyware>
    <member>strict</member>
  </spyware>
  <vulnerability>
    <member>strict</member>
  </vulnerability>
  <rules>
    <entry name="block-critical-high">
      <threat-name>any</threat-name>
      <severity>
        <member>critical</member>
        <member>high</member>
      </severity>
      <action>
        <reset-both/>
      </action>
    </entry>
  </rules>
</entry>`,
            source: 'DISA PAN-OS STIG V2R2 - PANW-NM-000062',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-41: Guidelines on Firewalls and Firewall Policy',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-41/rev-1/final',
        summary: 'NIST guidance on firewall deployment and policy. Palo Alto App-ID and User-ID provide application-aware security aligned with NIST recommendations.',
        configExamples: [
          {
            title: 'App-ID Security Rule Example',
            language: 'xml',
            code: `<entry name="allow-web-browsing">
  <from><member>trust</member></from>
  <to><member>untrust</member></to>
  <source><member>any</member></source>
  <destination><member>any</member></destination>
  <application>
    <member>web-browsing</member>
    <member>ssl</member>
  </application>
  <service><member>application-default</member></service>
  <action>allow</action>
  <profile-setting>
    <profiles>
      <url-filtering><member>strict-filtering</member></url-filtering>
      <virus><member>strict</member></virus>
    </profiles>
  </profile-setting>
</entry>`,
            source: 'NIST SP 800-41 - Application-Aware Firewalls',
          },
        ],
      },
      {
        type: 'nist',
        title: 'NIST SP 800-207: Zero Trust Architecture',
        url: 'https://csrc.nist.gov/publications/detail/sp/800-207/final',
        summary: 'NIST SP 800-207 §2: "Zero trust assumes there is no implicit trust granted to assets or user accounts based solely on their physical or network location." §3.1.2: "An enterprise may choose to implement a ZTA based on placing individual or groups of resources on a unique network segment protected by a gateway security component...the enterprise places infrastructure devices such as next generation firewalls (NGFWs) to act as PEPs protecting each resource." Palo Alto NGFWs implement zero trust with User-ID, App-ID, and micro-segmentation capabilities aligned with NIST ZTA tenets.',
        configExamples: [
          {
            title: 'Zero Trust Security Profile - Per NIST SP 800-207 §2.1',
            language: 'xml',
            code: `<!-- NIST SP 800-207 §2.1 Tenet 3: "Access to individual enterprise
     resources is granted on a per-session basis." -->
<entry name="zero-trust-app-access">
  <from><member>any</member></from>
  <to><member>datacenter</member></to>
  <source-user><member>domain\\authorized-users</member></source-user>
  <application>
    <member>ms-sql-server</member>
  </application>
  <service><member>application-default</member></service>
  <action>allow</action>
  <log-start>yes</log-start>
  <log-end>yes</log-end>
  <profile-setting>
    <group><member>strict</member></group>
  </profile-setting>
</entry>`,
            source: 'NIST SP 800-207 §2.1 - Zero Trust Tenets',
          },
          {
            title: 'Micro-Segmentation Policy - Per NIST SP 800-207 §3.1.2',
            language: 'xml',
            code: `<!-- NIST SP 800-207 §3.1.2: "ZTA Using Micro-Segmentation...
     placing infrastructure devices such as NGFWs to act as PEPs" -->
<entry name="microsegment-web-tier">
  <from><member>web-tier</member></from>
  <to><member>app-tier</member></to>
  <source><member>web-servers</member></source>
  <destination><member>app-servers</member></destination>
  <application>
    <member>web-browsing</member>
    <member>ssl</member>
  </application>
  <action>allow</action>
  <log-end>yes</log-end>
</entry>
<entry name="deny-lateral-movement">
  <from><member>web-tier</member></from>
  <to><member>db-tier</member></to>
  <action>deny</action>
  <log-end>yes</log-end>
</entry>`,
            source: 'NIST SP 800-207 §3.1.2 - Micro-Segmentation',
          },
        ],
      },
      {
        type: 'soc2',
        title: 'SOC 2 Trust Services Criteria: Logical Access Security (CC6.6)',
        url: 'https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2',
        summary: 'SOC 2 CC6.6: "The entity implements logical access security measures to protect against threats from sources outside its system boundaries." Palo Alto NGFWs provide comprehensive boundary protection through App-ID-based traffic inspection, threat prevention profiles, and zone-based security policies that directly implement CC6.6 requirements for external threat protection. Source: AICPA Trust Services Criteria.',
      },
      {
        type: 'iso',
        title: 'ISO/IEC 27001:2022 Annex A 8.20 - Network Security',
        url: 'https://www.iso.org/standard/27001',
        summary: 'ISO 27001:2022 A.8.20: "Networks and network devices shall be secured, managed and controlled to protect information in systems and applications." Palo Alto NGFWs implement comprehensive network security controls including application-aware filtering, intrusion prevention, URL filtering, and encrypted traffic inspection as required by A.8.20. Source: ISO/IEC 27001:2022 Annex A.',
      },
      {
        type: 'ccm',
        title: 'CSA Cloud Controls Matrix v4: Infrastructure & Virtualization Security (IVS)',
        url: 'https://cloudsecurityalliance.org/research/cloud-controls-matrix',
        summary: 'CCM IVS-09: "Configure network segmentation to isolate sensitive data and systems." CCM IVS-01: "Establish, document, approve, communicate, apply, evaluate and maintain policies and procedures for infrastructure and virtualization security." Palo Alto micro-segmentation capabilities, zone-based policies, and GlobalProtect VPN directly implement CCM IVS controls for network security and segmentation. Source: CSA Cloud Controls Matrix v4.0.',
      },
    ],

    commands: [
      {
        description: 'Show system info',
        command: 'show system info',
        type: 'cli',
      },
      {
        description: 'Check security policy rules',
        command: 'show running security-policy',
        type: 'cli',
      },
      {
        description: 'View threat logs',
        command: 'show log threat direction equal backward',
        type: 'cli',
      },
      {
        description: 'Check admin sessions',
        command: 'show admins all',
        type: 'cli',
      },
      {
        description: 'View zone protection profiles',
        command: 'show zone-protection zone all',
        type: 'cli',
      },
      {
        description: 'Get config audit diff',
        command: 'show config audit diff',
        type: 'cli',
      },
      {
        description: 'Check GlobalProtect portal status',
        command: 'show global-protect-gateway current-user',
        type: 'cli',
      },
      {
        description: 'View decryption policy',
        command: 'show running ssl-decryption-policy',
        type: 'cli',
      },
      {
        description: 'Check WildFire submissions',
        command: 'show wildfire status',
        type: 'cli',
      },
      {
        description: 'List active sessions by app',
        command: 'show session all filter application web-browsing',
        type: 'cli',
      },
      {
        description: 'Check high availability status',
        command: 'show high-availability all',
        type: 'cli',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-3', 'AC-4', 'AU-3', 'AU-12', 'SC-5', 'SC-7', 'SC-8', 'SI-3', 'SI-4'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['AC-3', 'AC-4', 'AU-3', 'AU-12', 'SC-5', 'SC-7', 'SI-4'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.2', '4.4', '4.5', '12.1', '12.2', '12.3', '13.3', '13.4', '13.6'] },
      { frameworkId: 'pci-dss-v4', controlIds: ['1.2', '1.3', '1.4', '1.5', '5.2', '11.4'] },
    ],

    relatedTechnologies: ['zscaler', 'crowdstrike', 'splunk'],
  },

  // ============================================
  // AI Platforms
  // ============================================
  {
    id: 'bedrock',
    name: 'Amazon Bedrock',
    category: 'ai',
    vendor: 'Amazon Web Services, Inc.',
    description: 'Fully managed foundation model platform with a unified API, agents, knowledge bases, and guardrails',
    officialUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/what-is-bedrock.html',

    authoritativeSources: [
      {
        type: 'vendor',
        title: 'What is Amazon Bedrock?',
        url: 'https://docs.aws.amazon.com/bedrock/latest/userguide/what-is-bedrock.html',
        summary: 'Amazon Bedrock is a fully managed service that provides foundation models from leading AI companies and Amazon through a unified API. It supports building generative AI applications with security, privacy, and responsible AI capabilities, including model evaluation, RAG with knowledge bases, agents, and guardrails. Bedrock offers a serverless experience for experimentation, customization, and deployment without managing infrastructure.',
      },
      {
        type: 'vendor',
        title: 'Security in Amazon Bedrock',
        url: 'https://docs.aws.amazon.com/bedrock/latest/userguide/security.html',
        summary: 'Amazon Bedrock follows the AWS shared responsibility model, outlining security of the cloud vs. security in the cloud. The security guidance covers data protection, IAM configuration, incident response, resilience, and monitoring topics for Bedrock workloads.',
        configExamples: [
          {
            title: 'Least-privilege IAM policy — scope to specific model ARN',
            language: 'json',
            code: `// Deny wildcard Bedrock access; allow InvokeModel only on a specific model.
// Replace REGION, ACCOUNT_ID, and the model identifier as needed.
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyWildcardBedrock",
      "Effect": "Deny",
      "Action": "bedrock:*",
      "Resource": "*"
    },
    {
      "Sid": "AllowSpecificModelInvocation",
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": "arn:aws:bedrock:REGION:ACCOUNT_ID:foundation-model/anthropic.claude-3-5-sonnet-20241022-v2:0"
    }
  ]
}`,
            source: 'AWS Docs — Identity-based policy examples for Amazon Bedrock',
            sourceUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/security_iam_id-based-policy-examples.html',
            discussion: 'By explicitly denying bedrock:* and then allowing only the specific InvokeModel actions on a single model ARN, you prevent accidental access to other Bedrock APIs (CreateModelCustomizationJob, DeleteGuardrail, etc.) and restrict inference to the approved model.',
          },
          {
            title: 'SCP — deny inference on unapproved models',
            language: 'json',
            code: `// Organization SCP: block InvokeModel except for approved model IDs.
// Attach to the OU containing Bedrock workload accounts.
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyUnapprovedModels",
      "Effect": "Deny",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": "*",
      "Condition": {
        "ForAnyValue:StringNotLike": {
          "bedrock:FoundationModelIdentifier": [
            "anthropic.claude-3-5-sonnet-*",
            "anthropic.claude-3-haiku-*"
          ]
        }
      }
    }
  ]
}`,
            source: 'AWS Docs — Condition keys for Amazon Bedrock',
            sourceUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/security_iam_id-based-policy-examples.html',
            discussion: 'Service Control Policies (SCPs) at the AWS Organizations level override any identity-based Allow. Use bedrock:FoundationModelIdentifier to restrict which foundation models can be invoked across all accounts in an OU.',
          },
          {
            title: 'IAM policy — allow provisioned throughput invocation only',
            language: 'json',
            code: `// Only allow inference via a provisioned throughput, not on-demand.
// This ensures cost control and reserved capacity usage.
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowProvisionedModelOnly",
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": "arn:aws:bedrock:us-east-1:123456789012:provisioned-model/*"
    },
    {
      "Sid": "DenyOnDemandInference",
      "Effect": "Deny",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": "arn:aws:bedrock:*::foundation-model/*"
    }
  ]
}`,
            source: 'AWS Docs — Amazon Bedrock Provisioned Throughput',
            sourceUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/prov-throughput.html',
            discussion: 'Restricting invocations to provisioned-model ARNs ensures that all inference goes through reserved capacity. The explicit Deny on foundation-model ARNs prevents fallback to on-demand billing.',
          },
          {
            title: 'Enable model invocation logging to CloudWatch and S3',
            language: 'bash',
            code: `# Enable model invocation logging with both CloudWatch Logs and S3 destinations.
# Prerequisites: CloudWatch log group and S3 bucket must exist with proper policies.

aws bedrock put-model-invocation-logging-configuration \\
  --logging-config '{
    "cloudWatchConfig": {
      "logGroupName": "/aws/bedrock/model-invocations",
      "roleArn": "arn:aws:iam::123456789012:role/BedrockLoggingRole",
      "largeDataDeliveryS3Config": {
        "bucketName": "my-bedrock-logs",
        "keyPrefix": "large-data/"
      }
    },
    "s3Config": {
      "bucketName": "my-bedrock-logs",
      "keyPrefix": "invocations/"
    },
    "textDataDeliveryEnabled": true,
    "imageDataDeliveryEnabled": true,
    "embeddingDataDeliveryEnabled": true
  }'`,
            source: 'AWS CLI Reference — bedrock put-model-invocation-logging-configuration',
            sourceUrl: 'https://docs.aws.amazon.com/cli/latest/reference/bedrock/put-model-invocation-logging-configuration.html',
            discussion: 'Model invocation logging captures prompt inputs and model outputs for audit and compliance. Enable textDataDeliveryEnabled to log prompt/completion text. Use both CloudWatch (real-time monitoring) and S3 (long-term retention) destinations.',
          },
          {
            title: 'Create VPC endpoint for private Bedrock access',
            language: 'bash',
            code: `# Create an interface VPC endpoint for Bedrock Runtime so inference
# traffic stays on the AWS private network (no internet traversal).

aws ec2 create-vpc-endpoint \\
  --vpc-id vpc-0123456789abcdef0 \\
  --vpc-endpoint-type Interface \\
  --service-name com.amazonaws.us-east-1.bedrock-runtime \\
  --subnet-ids subnet-0123456789abcdef0 subnet-abcdef0123456789a \\
  --security-group-ids sg-0123456789abcdef0 \\
  --private-dns-enabled

# Also create an endpoint for the Bedrock control plane if needed:
aws ec2 create-vpc-endpoint \\
  --vpc-id vpc-0123456789abcdef0 \\
  --vpc-endpoint-type Interface \\
  --service-name com.amazonaws.us-east-1.bedrock \\
  --subnet-ids subnet-0123456789abcdef0 subnet-abcdef0123456789a \\
  --security-group-ids sg-0123456789abcdef0 \\
  --private-dns-enabled`,
            source: 'AWS Docs — Use Amazon Bedrock with an interface VPC endpoint',
            sourceUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/usingVPC.html',
            discussion: 'Interface VPC endpoints (AWS PrivateLink) keep Bedrock API traffic within the VPC. Create separate endpoints for bedrock (control plane) and bedrock-runtime (inference). Enable --private-dns-enabled so the standard bedrock-runtime.REGION.amazonaws.com hostname resolves to the endpoint ENIs.',
          },
        ],
      },
      {
        type: 'vendor',
        title: 'Does Amazon Bedrock share data with model providers or use it for training?',
        url: 'https://repost.aws/knowledge-center/amazon-bedrock-model-data-use',
        summary: 'Amazon Bedrock does not store customer input or output data, share data with third-party model providers, or use it to train models. Model invocations stay within the AWS network using dedicated deployment accounts that model providers cannot access.',
      },
      {
        type: 'community',
        title: 'Generative AI with Amazon Bedrock — Network Architecture & Data Flow (Ch. 12)',
        url: 'https://www.packtpub.com/en-us/product/generative-ai-with-amazon-bedrock-9781803247281',
        summary: 'Kwatra & Kaushik (Packt, 2024) detail Bedrock\'s on-demand, provisioned-throughput, and model-customization network architectures. Each model provider gets a dedicated deployment account per region that customers and other vendors cannot access. All internal traffic uses TLS 1.2+, no customer data is persisted in the Bedrock service account, and model providers never see customer prompts, outputs, or training data — even for Amazon\'s own Titan models.',
      },
      {
        type: 'community',
        title: 'Generative AI with Amazon Bedrock — KMS Encryption for Bedrock Resources (Ch. 12)',
        url: 'https://www.packtpub.com/en-us/product/generative-ai-with-amazon-bedrock-9781803247281',
        summary: 'Kwatra & Kaushik (Packt, 2024) cover encrypting Bedrock resources with customer-managed KMS keys across four areas: knowledge-base transient data and vector stores, model customization jobs (with separate builder/user IAM roles), agent resources using encryption context conditions, and guardrails. Each resource type has distinct KMS policy requirements; the chapter provides IAM policy examples for granting Bedrock the necessary Decrypt, GenerateDataKey, and CreateGrant permissions.',
      },
      {
        type: 'community',
        title: 'Generative AI with Amazon Bedrock — IAM Governance & Least Privilege (Ch. 12)',
        url: 'https://www.packtpub.com/en-us/product/generative-ai-with-amazon-bedrock-9781803247281',
        summary: 'Kwatra & Kaushik (Packt, 2024) present an IAM governance checklist for Bedrock: audit access patterns with CloudTrail and IAM Access Analyzer, implement ABAC using resource tags (e.g., Env:Dev), enforce permissions boundaries, restrict models via SCPs at the Organizations level, establish user lifecycle policies to prevent permissions creep, and build a job-role matrix mapping roles to Bedrock actions like InvokeModel and ListFoundationModels.',
      },
      {
        type: 'vendor',
        title: 'Amazon Bedrock Guardrails',
        url: 'https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails.html',
        summary: 'Bedrock Guardrails provides configurable safety and privacy safeguards across models. It supports content filters, denied topics, word filters, sensitive information filters, and grounding checks to help reduce harmful or irrelevant outputs in applications.',
        configExamples: [
          {
            title: 'Create guardrail with content filters and PII detection',
            language: 'bash',
            code: `# Create a guardrail with content filters (block HATE/VIOLENCE at HIGH)
# and PII detection (anonymize SSN, email, phone).

aws bedrock create-guardrail \\
  --name "production-safety-guardrail" \\
  --description "Content safety and PII protection for production workloads" \\
  --blocked-input-messaging "Your request was blocked by our safety policy." \\
  --blocked-outputs-messaging "The model response was blocked by our safety policy." \\
  --content-policy-config '{
    "filtersConfig": [
      { "type": "HATE",       "inputStrength": "HIGH", "outputStrength": "HIGH" },
      { "type": "INSULTS",    "inputStrength": "HIGH", "outputStrength": "HIGH" },
      { "type": "SEXUAL",     "inputStrength": "HIGH", "outputStrength": "HIGH" },
      { "type": "VIOLENCE",   "inputStrength": "HIGH", "outputStrength": "HIGH" },
      { "type": "MISCONDUCT", "inputStrength": "HIGH", "outputStrength": "HIGH" },
      { "type": "PROMPT_ATTACK", "inputStrength": "HIGH", "outputStrength": "NONE" }
    ]
  }' \\
  --sensitive-information-policy-config '{
    "piiEntitiesConfig": [
      { "type": "US_SOCIAL_SECURITY_NUMBER", "action": "ANONYMIZE" },
      { "type": "EMAIL",                     "action": "ANONYMIZE" },
      { "type": "PHONE",                     "action": "ANONYMIZE" },
      { "type": "CREDIT_DEBIT_CARD_NUMBER",  "action": "BLOCK" }
    ]
  }'`,
            source: 'AWS CLI Reference — bedrock create-guardrail',
            sourceUrl: 'https://docs.aws.amazon.com/cli/latest/reference/bedrock/create-guardrail.html',
            discussion: 'Content filters evaluate input/output against built-in categories with configurable strength levels (NONE, LOW, MEDIUM, HIGH). PII filters detect and either ANONYMIZE (replace with placeholder) or BLOCK the response entirely. Set PROMPT_ATTACK outputStrength to NONE since it only applies to inputs.',
          },
          {
            title: 'SCP — require guardrail on every InvokeModel call',
            language: 'json',
            code: `// Organization SCP: deny InvokeModel unless a guardrailIdentifier is present.
// This forces all Bedrock inference calls to go through a guardrail.
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "RequireGuardrailOnInvoke",
      "Effect": "Deny",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": "*",
      "Condition": {
        "StringNotLike": {
          "bedrock:GuardrailIdentifier": "arn:aws:bedrock:*:*:guardrail/*"
        }
      }
    }
  ]
}`,
            source: 'AWS Docs — Amazon Bedrock condition keys',
            sourceUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/security_iam_service-with-iam.html',
            discussion: 'By checking the bedrock:GuardrailIdentifier condition key, this SCP ensures that every model invocation in the organization includes a guardrail. Calls without a guardrail ARN are denied. Combine with the account-level guardrail enforcement API for defense in depth.',
          },
        ],
      },
      {
        type: 'community',
        title: 'Generative AI with Amazon Bedrock — Ethical Practices & Responsible AI (Ch. 12)',
        url: 'https://www.packtpub.com/en-us/product/generative-ai-with-amazon-bedrock-9781803247281',
        summary: 'Kwatra & Kaushik (Packt, 2024) address three categories of ethical risk in Bedrock workloads: veracity (hallucinations mitigated via prompt engineering, RAG, and temperature tuning), intellectual property (training-data provenance, content filtering, and watermarking), and safety/toxicity (guardrails, data curation, and responsible AI policies). The authors recommend combining Bedrock Guardrails with organizational responsible-AI governance frameworks.',
      },
      {
        type: 'vendor',
        title: 'Amazon Bedrock Agents',
        url: 'https://docs.aws.amazon.com/bedrock/latest/userguide/agents.html',
        summary: 'Bedrock Agents orchestrate foundation models, knowledge bases, and action groups to automate multi-step tasks. Agents can collect information, invoke APIs, and use knowledge bases while Bedrock manages prompting, memory, monitoring, and permissions.',
      },
      {
        type: 'vendor',
        title: 'Amazon Bedrock Knowledge Bases',
        url: 'https://docs.aws.amazon.com/bedrock/latest/userguide/knowledge-base.html',
        summary: 'Knowledge Bases enable RAG workflows by connecting proprietary data sources to Bedrock. They retrieve relevant data, can provide citations, support multimodal inputs, and keep content in sync with connected data sources.',
      },
      {
        type: 'vendor',
        title: 'AWS CLI Command Reference: Bedrock',
        url: 'https://docs.aws.amazon.com/cli/latest/reference/bedrock/',
        summary: 'AWS CLI references for all Bedrock service namespaces: control-plane operations (models, guardrails, customization, logging), agent management (agents, action groups, prompts, knowledge bases), agent runtime (invoke agents, sessions, KB queries), and inference runtime (invoke models, apply guardrails, async invocations).',
        additionalUrls: [
          { label: 'bedrock-agent', url: 'https://docs.aws.amazon.com/cli/latest/reference/bedrock-agent/' },
          { label: 'bedrock-agent-runtime', url: 'https://docs.aws.amazon.com/cli/latest/reference/bedrock-agent-runtime/' },
          { label: 'bedrock-runtime', url: 'https://docs.aws.amazon.com/cli/latest/reference/bedrock-runtime/' },
        ],
      },
      {
        type: 'vendor',
        title: 'AWS Bedrock Security Config Rules Pack',
        url: 'https://github.com/aws-samples/sample-bedrock-security-config-rules-pack',
        summary: '21 automated AWS Config security controls for Bedrock deployments covering wildcard permissions, guardrails enforcement, encryption, VPC endpoints, logging, and RAG knowledge base security. MIT-0 licensed.',
        section: 'FMI + RAG Controls',
        configExamples: [
          {
            title: 'Deploy the Bedrock Config Rules Pack',
            language: 'bash',
            code: `# Clone the repo and deploy all 21 security controls via CloudFormation.
# The deploy script handles SSM parameters, S3 bucket creation, Lambda
# packaging, and stack deployment automatically.

git clone https://github.com/aws-samples/sample-bedrock-security-config-rules-pack.git
cd sample-bedrock-security-config-rules-pack

# Edit parameters/ssm-parameters.yaml to enable/disable specific controls,
# then deploy with a unique S3 bucket name for templates:
./scripts/deploy.sh --bucket my-bedrock-configrules-bucket

# Deploy to a specific region with an AWS profile:
./scripts/deploy.sh --bucket my-bedrock-configrules-bucket \\
  --region us-west-2 --profile production`,
            source: 'aws-samples/sample-bedrock-security-config-rules-pack — deploy.sh',
            sourceUrl: 'https://github.com/aws-samples/sample-bedrock-security-config-rules-pack/blob/main/scripts/deploy.sh',
            discussion: 'The deploy script uses a two-stack architecture: an SSM parameters stack for configuration and a main CloudFormation stack for the Config rules. Only enabled controls are packaged and deployed, reducing the blast radius. Use --package-all to override and deploy everything.',
          },
          {
            title: 'Selective control deployment via SSM parameters',
            language: 'yaml',
            code: `# parameters/ssm-parameters.yaml — toggle individual controls on/off.
# Set Value to 'true' to deploy, 'false' to skip.

# Example: deploy only IAM, guardrails, and logging controls
DeployFMI01Param:          # Wildcard permissions check
  Type: AWS::SSM::Parameter
  Properties:
    Name: /bedrock-configrules/global/DeployFMI01
    Type: String
    Value: 'true'

DeployFMI02Param:          # Guardrails enforcement
  Type: AWS::SSM::Parameter
  Properties:
    Name: /bedrock-configrules/global/DeployFMI02
    Type: String
    Value: 'true'

DeployFMI04Param:          # Model invocation logging
  Type: AWS::SSM::Parameter
  Properties:
    Name: /bedrock-configrules/global/DeployFMI04
    Type: String
    Value: 'true'

DeployFMI09Param:          # VPC endpoint check
  Type: AWS::SSM::Parameter
  Properties:
    Name: /bedrock-configrules/global/DeployFMI09
    Type: String
    Value: 'false'

# Global settings
EnableAutoRemediationParam:
  Type: AWS::SSM::Parameter
  Properties:
    Name: /bedrock-configrules/global/EnableAutoRemediation
    Type: String
    Value: 'false'`,
            source: 'aws-samples/sample-bedrock-security-config-rules-pack — ssm-parameters.yaml',
            sourceUrl: 'https://github.com/aws-samples/sample-bedrock-security-config-rules-pack/blob/main/parameters/ssm-parameters.yaml',
            discussion: 'Each control has a Deploy* SSM parameter. Setting it to false causes the deploy script to skip packaging and deploying that control. The EnableAutoRemediation parameter controls whether non-compliant resources are automatically remediated. Start with false and enable after testing.',
          },
          {
            title: 'Check compliance status for a Bedrock Config rule',
            language: 'bash',
            code: `# List all Bedrock security Config rules
aws configservice describe-config-rules \\
  --query "ConfigRules[?starts_with(ConfigRuleName, 'bedrock-security')].ConfigRuleName" \\
  --output table

# Get compliance details for the wildcard permissions rule
aws configservice get-compliance-details-by-config-rule \\
  --config-rule-name bedrock-security-fmi-01-wildcard-permissions \\
  --compliance-types NON_COMPLIANT \\
  --query "EvaluationResults[].{Resource:EvaluationResultIdentifier.EvaluationResultQualifier.ResourceId,Status:ComplianceType,Annotation:Annotation}" \\
  --output table

# Get overall compliance summary across all Bedrock rules
aws configservice describe-compliance-by-config-rule \\
  --config-rule-names \\
    bedrock-security-fmi-01-wildcard-permissions \\
    bedrock-security-fmi-02-guardrails-enforced \\
    bedrock-security-fmi-04-invocation-logging \\
  --output table`,
            source: 'AWS CLI Reference — configservice get-compliance-details-by-config-rule',
            sourceUrl: 'https://docs.aws.amazon.com/cli/latest/reference/configservice/get-compliance-details-by-config-rule.html',
            discussion: 'After deploying the Config rules pack, use these commands to monitor compliance posture. NON_COMPLIANT results include an Annotation field explaining the specific violation (e.g., which role has wildcard bedrock:* permissions). Integrate with AWS Security Hub for centralized compliance dashboards.',
          },
        ],
      },
      {
        type: 'community',
        title: 'AWS IAM Privilege Escalation — iam:PassRole + Bedrock AgentCore Code Interpreter',
        url: 'https://hackingthe.cloud/aws/exploitation/iam_privilege_escalation/#iampassrole-bedrock-agentcorecreatecodeinterpreter-bedrock-agentcoreinvokecodeinterpreter',
        summary: 'With iam:PassRole, bedrock-agentcore:CreateCodeInterpreter, and bedrock-agentcore:InvokeCodeInterpreter permissions, an adversary can create and invoke a Bedrock AgentCore code interpreter with a more privileged role, executing arbitrary code with that role\'s permissions to escalate to administrator privileges.',
        section: 'iam:PassRole + bedrock-agentcore',
      },
    ],

    responsibilities: [
      {
        title: '1. Identity and Access Management (IAM)',
        description: 'Control who can access Bedrock resources and ensure privileged access is constrained.',
        items: [
          {
            title: 'IAM policies for Bedrock actions',
            description: 'Create and attach identity-based policies that restrict Bedrock actions to the minimum required.',
            controls: ['AC-3', 'AC-6'],
          },
          {
            title: 'Service roles for Bedrock access',
            description: 'Create roles that Bedrock can assume to access S3, KMS, or other resources on your behalf.',
            controls: ['AC-3', 'AC-6', 'IA-2'],
          },
          {
            title: 'Least privilege access',
            description: 'Use IAM Identity Center or IAM to grant only necessary permissions per user or role.',
            controls: ['AC-6'],
          },
          {
            title: 'Multi-factor authentication (MFA)',
            description: 'Enforce MFA for privileged and console access.',
            controls: ['IA-2', 'IA-5'],
          },
          {
            title: 'Temporary credentials',
            description: 'Prefer short-lived credentials via AWS STS over long-term access keys.',
            controls: ['IA-2', 'IA-5'],
          },
          {
            title: 'Condition keys and ABAC',
            description: 'Use tag-based conditions and attribute-based access control to scope access.',
            controls: ['AC-3', 'AC-6'],
          },
          {
            title: 'Restrict iam:PassRole for Bedrock AgentCore',
            description: 'Prevent privilege escalation by restricting iam:PassRole combined with bedrock-agentcore:CreateCodeInterpreter and bedrock-agentcore:InvokeCodeInterpreter. An adversary with these permissions can execute arbitrary code under a passed role.',
            controls: ['AC-3', 'AC-6'],
          },
        ],
      },
      {
        title: '2. Data Encryption (KMS Configuration)',
        description: 'Control customer-managed keys for Bedrock resources and connected data stores.',
        items: [
          {
            title: 'Custom model encryption',
            description: 'Set custom model KMS key IDs for model customization jobs.',
            controls: ['SC-12', 'SC-13', 'SC-28'],
          },
          {
            title: 'Agent encryption',
            description: 'Configure customer encryption keys for agents.',
            controls: ['SC-12', 'SC-13'],
          },
          {
            title: 'Knowledge base data source encryption',
            description: 'Provide KMS keys for data source ingestion jobs.',
            controls: ['SC-28'],
          },
          {
            title: 'Vector store encryption',
            description: 'Ensure OpenSearch or other vector stores use encryption at rest.',
            controls: ['SC-28'],
          },
          {
            title: 'Evaluation job encryption',
            description: 'Provide customer-managed keys for evaluation jobs.',
            controls: ['SC-28'],
          },
          {
            title: 'S3 SSE-KMS for datasets and outputs',
            description: 'Encrypt training, validation, and output data stored in S3 with SSE-KMS.',
            controls: ['SC-28'],
          },
          {
            title: 'Secrets Manager encryption',
            description: 'Encrypt vector store credentials stored in Secrets Manager.',
            controls: ['SC-28'],
          },
        ],
      },
      {
        title: '3. Network Security (VPC & PrivateLink)',
        description: 'Limit network exposure for Bedrock jobs and runtime invocations.',
        items: [
          {
            title: 'VPC configuration for jobs',
            description: 'Configure VPC connectivity for customization, batch inference, and knowledge base ingestion.',
            controls: ['SC-7'],
          },
          {
            title: 'PrivateLink interface endpoints',
            description: 'Create VPC interface endpoints for Bedrock and Bedrock Runtime.',
            controls: ['SC-7'],
          },
          {
            title: 'Endpoint policies',
            description: 'Attach endpoint policies to restrict access through PrivateLink endpoints.',
            controls: ['AC-3', 'AC-6'],
          },
          {
            title: 'Security groups',
            description: 'Limit inbound and outbound traffic for Bedrock-related subnets.',
            controls: ['SC-7'],
          },
          {
            title: 'Subnet selection',
            description: 'Use dedicated subnets for Bedrock connectivity when possible.',
            controls: ['SC-7'],
          },
          {
            title: 'S3 gateway endpoints',
            description: 'Use gateway endpoints for S3 data access from VPCs.',
            controls: ['SC-7'],
          },
          {
            title: 'DNS and route tables',
            description: 'Validate route table associations and private DNS resolution for endpoints.',
            controls: ['SC-7'],
          },
        ],
      },
      {
        title: '4. Logging and Monitoring',
        description: 'Capture audit events and operational telemetry for Bedrock usage.',
        items: [
          {
            title: 'CloudTrail API logging',
            description: 'Enable CloudTrail trails and log delivery for Bedrock API calls.',
            controls: ['AU-2', 'AU-12'],
          },
          {
            title: 'CloudWatch Logs for invocation logging',
            description: 'Configure log groups and IAM roles for model invocation logging.',
            controls: ['AU-12', 'AU-6'],
          },
          {
            title: 'S3 log destinations',
            description: 'Provide secure buckets and policies for invocation log delivery.',
            controls: ['AU-9'],
          },
          {
            title: 'VPC Flow Logs',
            description: 'Enable flow logs to monitor network activity to/from Bedrock jobs.',
            controls: ['AU-12'],
          },
          {
            title: 'Metrics visibility',
            description: 'Grant least-privilege access to Bedrock and Guardrails metrics.',
            controls: ['AU-6'],
          },
          {
            title: 'GuardDuty',
            description: 'Enable GuardDuty for threat detection on Bedrock API activity.',
            controls: ['SI-4'],
          },
        ],
      },
      {
        title: '5. Guardrails Configuration',
        description: 'Apply content safety and privacy safeguards to model interactions.',
        items: [
          {
            title: 'Content filters',
            description: 'Configure input/output strength for content categories.',
            controls: ['AI RMF MEASURE-2.1'],
          },
          {
            title: 'Denied topics',
            description: 'Define disallowed topics with definitions and examples.',
            controls: ['AI RMF MEASURE-2.4'],
          },
          {
            title: 'Sensitive information filters',
            description: 'Configure PII detection and custom regex patterns.',
            controls: ['AI RMF MANAGE-2.2'],
          },
          {
            title: 'Word filters',
            description: 'Block specific terms and managed word lists.',
            controls: ['AI RMF MEASURE-2.4'],
          },
          {
            title: 'Contextual grounding',
            description: 'Set grounding and relevance thresholds for RAG outputs.',
            controls: ['AI RMF MEASURE-2.1'],
          },
          {
            title: 'Blocked messaging',
            description: 'Define custom responses for blocked inputs or outputs.',
            controls: ['AI RMF GOVERN-2.2'],
          },
          {
            title: 'Guardrail enforcement',
            description: 'Configure account or organization enforcement of guardrails.',
            controls: ['AI RMF GOVERN-1.2'],
          },
          {
            title: 'Cross-account guardrail sharing',
            description: 'Use resource-based policies to share guardrails across accounts.',
            controls: ['AC-3', 'AC-6'],
          },
        ],
      },
      {
        title: '6. Application Security (Prompt Injection Protection)',
        description: 'Secure your application code and prompt handling around Bedrock.',
        items: [
          {
            title: 'Input validation',
            description: 'Validate and sanitize user input before invoking Bedrock.',
            controls: ['SI-10'],
          },
          {
            title: 'Secure coding practices',
            description: 'Use parameterized queries and avoid unsafe string concatenation.',
            controls: ['SA-11'],
          },
          {
            title: 'Security testing',
            description: 'Perform SAST, DAST, and penetration testing for AI workloads.',
            controls: ['RA-5', 'SA-11'],
          },
          {
            title: 'Agent pre-processing prompts',
            description: 'Tune pre-processing templates to classify and sanitize inputs.',
            controls: ['AI RMF MANAGE-2.2'],
          },
          {
            title: 'System prompts and scope',
            description: 'Define what agents can and cannot do in system prompts.',
            controls: ['AI RMF GOVERN-2.2'],
          },
          {
            title: 'SDK/library updates',
            description: 'Keep Bedrock SDKs and dependencies current with patches.',
            controls: ['SI-2'],
          },
        ],
      },
      {
        title: '7. S3 Bucket Configuration',
        description: 'Secure buckets used for training, validation, and model artifacts.',
        items: [
          {
            title: 'Bucket policies for Bedrock access',
            description: 'Allow Bedrock service access and restrict principals by policy.',
            controls: ['AC-3'],
          },
          {
            title: 'Disable bucket ACLs',
            description: 'Use bucket ownership controls and block public ACLs.',
            controls: ['AC-3', 'CM-7'],
          },
          {
            title: 'Cross-account access',
            description: 'Configure cross-account access for custom model import jobs when required.',
            controls: ['AC-3', 'AC-6'],
          },
          {
            title: 'Data access restrictions',
            description: 'Use VPC-based policy conditions to restrict access paths.',
            controls: ['SC-7'],
          },
        ],
      },
      {
        title: '8. Cross-Service Security',
        description: 'Protect against confused deputy issues and over-privileged roles.',
        items: [
          {
            title: 'Confused deputy prevention',
            description: 'Use aws:SourceAccount and aws:SourceArn in trust policies.',
            controls: ['AC-3', 'AC-6'],
          },
          {
            title: 'Service role permissions',
            description: 'Scope permissions for Bedrock-assumed roles to least privilege.',
            controls: ['AC-6'],
          },
        ],
      },
      {
        title: '9. Incident Response',
        description: 'Prepare for Bedrock-related incidents under your shared responsibility scope.',
        items: [
          {
            title: 'Security baselines',
            description: 'Define expected behavior to detect deviations in AI workloads.',
            controls: ['AU-6', 'IR-4'],
          },
          {
            title: 'Incident response plans',
            description: 'Document and test response procedures for AI incidents.',
            controls: ['IR-4', 'IR-6'],
          },
        ],
      },
      {
        title: '10. Compliance Configuration',
        description: 'Align Bedrock usage with regulatory and data governance requirements.',
        items: [
          {
            title: 'Data sensitivity classification',
            description: 'Classify data and apply handling controls based on sensitivity.',
            controls: ['RA-3'],
          },
          {
            title: 'Regulatory requirements',
            description: 'Configure controls to meet applicable legal or industry requirements.',
            controls: ['PL-2', 'RA-3'],
          },
          {
            title: 'Tagging hygiene',
            description: 'Avoid sensitive data in resource tags or free-form metadata.',
            controls: ['CM-8'],
          },
        ],
      },
    ],

    commands: [
      {
        description: 'List available foundation models',
        command: 'aws bedrock list-foundation-models',
        type: 'cli',
        group: 'Models & Evaluation',
      },
      {
        description: 'Inspect a specific foundation model',
        command: 'aws bedrock get-foundation-model --model-identifier MODEL_ID',
        type: 'cli',
        group: 'Models & Evaluation',
      },
      {
        description: 'List configured guardrails',
        command: 'aws bedrock list-guardrails',
        type: 'cli',
        group: 'Guardrails',
      },
      {
        description: 'Get guardrail configuration by ID',
        command: 'aws bedrock get-guardrail --guardrail-identifier GUARDRAIL_ID',
        type: 'cli',
        group: 'Guardrails',
      },
      {
        description: 'Check model invocation logging configuration',
        command: 'aws bedrock get-model-invocation-logging-configuration',
        type: 'cli',
        group: 'Logging & Monitoring',
      },
      {
        description: 'Invoke a model (runtime inference)',
        command: 'aws bedrock-runtime invoke-model --model-id MODEL_ID --content-type application/json --accept application/json --body file://request.json response.json',
        type: 'cli',
        group: 'Runtime & Sessions',
      },
      {
        description: 'List Bedrock model customization jobs',
        command: 'aws bedrock list-model-customization-jobs',
        type: 'cli',
        group: 'Models & Evaluation',
      },
      {
        description: 'Get model customization job details (KMS key, role, S3 paths)',
        command: 'aws bedrock get-model-customization-job --job-identifier JOB_ID',
        type: 'cli',
        group: 'Models & Evaluation',
      },
      {
        description: 'List Bedrock evaluation jobs',
        command: 'aws bedrock list-evaluation-jobs',
        type: 'cli',
        group: 'Models & Evaluation',
      },
      {
        description: 'Get evaluation job details (KMS key, output locations)',
        command: 'aws bedrock get-evaluation-job --job-identifier JOB_ID',
        type: 'cli',
        group: 'Models & Evaluation',
      },
      {
        description: 'List Bedrock agents',
        command: 'aws bedrock-agent list-agents',
        type: 'cli',
        group: 'Agents & Knowledge Bases',
      },
      {
        description: 'Get agent configuration (encryption key, role, settings)',
        command: 'aws bedrock-agent get-agent --agent-id AGENT_ID',
        type: 'cli',
        group: 'Agents & Knowledge Bases',
      },
      {
        description: 'List Bedrock knowledge bases',
        command: 'aws bedrock-agent list-knowledge-bases',
        type: 'cli',
        group: 'Agents & Knowledge Bases',
      },
      {
        description: 'Get knowledge base configuration',
        command: 'aws bedrock-agent get-knowledge-base --knowledge-base-id KB_ID',
        type: 'cli',
        group: 'Agents & Knowledge Bases',
      },
      {
        description: 'List data sources for a knowledge base',
        command: 'aws bedrock-agent list-data-sources --knowledge-base-id KB_ID',
        type: 'cli',
        group: 'Agents & Knowledge Bases',
      },
      {
        description: 'Get knowledge base data source configuration',
        command: 'aws bedrock-agent get-data-source --knowledge-base-id KB_ID --data-source-id DS_ID',
        type: 'cli',
        group: 'Agents & Knowledge Bases',
      },
      {
        description: 'List Bedrock agent runtime sessions',
        command: 'aws bedrock-agent-runtime list-sessions',
        type: 'cli',
        group: 'Runtime & Sessions',
      },
      {
        description: 'List enforced guardrail configurations',
        command: 'aws bedrock list-enforced-guardrails-configuration',
        type: 'cli',
        group: 'Guardrails',
      },
      {
        description: 'IAM: List roles to audit Bedrock access',
        command: 'aws iam list-roles --query \"Roles[?contains(RoleName, `Bedrock`)].RoleName\" --output table',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'IAM: Inspect role trust policy',
        command: 'aws iam get-role --role-name ROLE_NAME --query \"Role.AssumeRolePolicyDocument\"',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'IAM: List attached role policies',
        command: 'aws iam list-attached-role-policies --role-name ROLE_NAME',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'IAM: List inline role policies',
        command: 'aws iam list-role-policies --role-name ROLE_NAME',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'IAM: Check account MFA status',
        command: 'aws iam get-account-summary --query \"SummaryMap.AccountMFAEnabled\"',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'IAM: Find console users without MFA',
        command: 'aws iam generate-credential-report && sleep 3 && aws iam get-credential-report --query Content --output text | base64 -d | awk -F, \"NR>1 && $4==\\\"true\\\" && $8==\\\"false\\\" {print $1}\"',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'IAM: List role tags (ABAC)',
        command: 'aws iam list-role-tags --role-name ROLE_NAME',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'STS: Verify caller identity (temporary credentials)',
        command: 'aws sts get-caller-identity',
        type: 'cli',
        group: 'IAM & Access',
      },
      {
        description: 'KMS: List KMS key aliases',
        command: 'aws kms list-aliases',
        type: 'cli',
        group: 'Encryption & KMS',
      },
      {
        description: 'KMS: Describe a key (rotation, state)',
        command: 'aws kms describe-key --key-id KEY_ID',
        type: 'cli',
        group: 'Encryption & KMS',
      },
      {
        description: 'S3: Check bucket encryption (SSE-KMS)',
        command: 'aws s3api get-bucket-encryption --bucket BUCKET_NAME',
        type: 'cli',
        group: 'S3 Configuration',
      },
      {
        description: 'S3: Check bucket policy',
        command: 'aws s3api get-bucket-policy --bucket BUCKET_NAME',
        type: 'cli',
        group: 'S3 Configuration',
      },
      {
        description: 'S3: Check bucket ownership controls (ACLs disabled)',
        command: 'aws s3api get-bucket-ownership-controls --bucket BUCKET_NAME',
        type: 'cli',
        group: 'S3 Configuration',
      },
      {
        description: 'S3: Check public access block settings',
        command: 'aws s3api get-bucket-public-access-block --bucket BUCKET_NAME',
        type: 'cli',
        group: 'S3 Configuration',
      },
      {
        description: 'VPC: List Bedrock interface endpoints',
        command: 'aws ec2 describe-vpc-endpoints --filters Name=service-name,Values=com.amazonaws.$REGION.bedrock*',
        type: 'cli',
        group: 'Network & VPC',
      },
      {
        description: 'VPC: List S3 gateway endpoints',
        command: 'aws ec2 describe-vpc-endpoints --filters Name=service-name,Values=com.amazonaws.$REGION.s3',
        type: 'cli',
        group: 'Network & VPC',
      },
      {
        description: 'VPC: Describe security groups for Bedrock jobs',
        command: 'aws ec2 describe-security-groups --group-ids SG_ID',
        type: 'cli',
        group: 'Network & VPC',
      },
      {
        description: 'VPC: Describe subnets for Bedrock connectivity',
        command: 'aws ec2 describe-subnets --subnet-ids SUBNET_ID',
        type: 'cli',
        group: 'Network & VPC',
      },
      {
        description: 'VPC: Describe route tables for endpoint DNS resolution',
        command: 'aws ec2 describe-route-tables --filters Name=vpc-id,Values=VPC_ID',
        type: 'cli',
        group: 'Network & VPC',
      },
      {
        description: 'VPC: Check VPC flow logs',
        command: 'aws ec2 describe-flow-logs --filter Name=resource-id,Values=VPC_ID',
        type: 'cli',
        group: 'Logging & Monitoring',
      },
      {
        description: 'CloudTrail: List trails',
        command: 'aws cloudtrail describe-trails',
        type: 'cli',
        group: 'Logging & Monitoring',
      },
      {
        description: 'CloudTrail: Review event selectors',
        command: 'aws cloudtrail get-event-selectors --trail-name TRAIL_NAME',
        type: 'cli',
        group: 'Logging & Monitoring',
      },
      {
        description: 'CloudWatch Logs: List log groups',
        command: 'aws logs describe-log-groups --log-group-name-prefix /aws/bedrock',
        type: 'cli',
        group: 'Logging & Monitoring',
      },
      {
        description: 'GuardDuty: List detectors',
        command: 'aws guardduty list-detectors',
        type: 'cli',
        group: 'Threat Detection',
      },
      {
        description: 'GuardDuty: Get detector configuration',
        command: 'aws guardduty get-detector --detector-id DETECTOR_ID',
        type: 'cli',
        group: 'Threat Detection',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-ai-rmf', controlIds: ['GOVERN-1.2', 'MAP-2.1', 'MEASURE-2.1', 'MEASURE-2.4', 'MANAGE-2.2'] },
      { frameworkId: 'nist-800-53-r5', controlIds: ['AC-3', 'AC-6', 'AU-2', 'AU-6', 'AU-9', 'AU-12', 'IA-2', 'IA-5', 'IR-4', 'IR-6', 'RA-5', 'SC-7', 'SC-12', 'SC-13', 'SC-28', 'SI-2', 'SI-4'] },
      { frameworkId: 'cis-controls-v8', controlIds: ['4.1', '4.2', '6.1', '8.2', '8.5', '12.1', '13.1', '13.2', '16.7'] },
    ],

    relatedTechnologies: ['aws'],

    sections: [
      {
        id: 'identity-access',
        title: 'Identity & Access Management',
        description: 'IAM policies, least-privilege access, cross-service security, and privilege escalation prevention for Bedrock.',
        sourceIds: ['Security in Amazon Bedrock', 'IAM Governance', 'Privilege Escalation'],
        responsibilityTitles: ['1. Identity and Access Management', '8. Cross-Service Security'],
        commandGroups: ['IAM & Access'],
      },
      {
        id: 'encryption',
        title: 'Data Encryption & KMS',
        description: 'KMS key management, encryption at rest and in transit, and S3 bucket security for Bedrock data.',
        sourceIds: ['KMS Encryption'],
        responsibilityTitles: ['2. Data Encryption', '7. S3 Bucket Configuration'],
        commandGroups: ['Encryption & KMS', 'S3 Configuration'],
      },
      {
        id: 'network',
        title: 'Network Security',
        description: 'VPC endpoints, PrivateLink configuration, and network architecture for private Bedrock access.',
        sourceIds: ['Network Architecture'],
        responsibilityTitles: ['3. Network Security'],
        commandGroups: ['Network & VPC'],
      },
      {
        id: 'guardrails',
        title: 'Guardrails & Responsible AI',
        description: 'Content filtering, PII detection, prompt injection protection, and responsible AI practices.',
        sourceIds: ['Bedrock Guardrails', 'Ethical Practices'],
        responsibilityTitles: ['5. Guardrails Configuration', '6. Application Security'],
        commandGroups: ['Guardrails'],
      },
      {
        id: 'monitoring',
        title: 'Logging, Monitoring & Compliance',
        description: 'CloudWatch logging, Config Rules, threat detection, incident response, and compliance configuration.',
        sourceIds: ['Config Rules Pack'],
        responsibilityTitles: ['4. Logging and Monitoring', '9. Incident Response', '10. Compliance Configuration'],
        commandGroups: ['Logging & Monitoring', 'Threat Detection'],
      },
      {
        id: 'agents-knowledge',
        title: 'Agents & Knowledge Bases',
        description: 'Bedrock Agents, Knowledge Bases, runtime sessions, and model evaluation commands.',
        sourceIds: ['Bedrock Agents', 'Bedrock Knowledge Bases'],
        commandGroups: ['Agents & Knowledge Bases', 'Runtime & Sessions', 'Models & Evaluation'],
      },
    ],
  },
  {
    id: 'nist-cmvp-api',
    name: 'NIST CMVP API',
    category: 'security-tools',
    vendor: 'Ethan Troy',
    description: 'Unofficial static JSON API for NIST CMVP cryptographic module data, with weekly updates, algorithm summaries, OpenAPI, and llms.txt discovery.',
    officialUrl: 'https://ethanolivertroy.github.io/nist-cmvp-api/',
    githubRepos: ['ethanolivertroy/nist-cmvp-api'],

    authoritativeSources: [
      {
        type: 'community',
        title: 'NIST CMVP Data API Documentation',
        url: 'https://ethanolivertroy.github.io/nist-cmvp-api/',
        summary: 'Unofficial static JSON API for CMVP validated, historical, and in-process module data. The docs expose API discovery documents, module datasets, algorithm summaries, an OpenAPI spec, and llms.txt for agent and tool consumption.',
        additionalUrls: [
          {
            label: 'API Index',
            url: 'https://ethanolivertroy.github.io/nist-cmvp-api/api/index.json',
          },
          {
            label: 'Dataset Metadata',
            url: 'https://ethanolivertroy.github.io/nist-cmvp-api/api/metadata.json',
          },
          {
            label: 'OpenAPI Spec',
            url: 'https://ethanolivertroy.github.io/nist-cmvp-api/openapi.json',
          },
          {
            label: 'llms.txt',
            url: 'https://ethanolivertroy.github.io/nist-cmvp-api/llms.txt',
          },
        ],
      },
      {
        type: 'community',
        title: 'NIST-CMVP-API GitHub Repository',
        url: 'https://github.com/ethanolivertroy/nist-cmvp-api',
        summary: 'Source repository for the scraper, generated API artifacts, and automation workflow. Use it to inspect schema generation, scheduled refreshes, validation checks, and change history.',
      },
      {
        type: 'nist',
        title: 'NIST Cryptographic Module Validation Program',
        url: 'https://csrc.nist.gov/projects/cryptographic-module-validation-program',
        summary: 'Official CMVP program and certificate catalog from NIST and CCCS. Use the NIST site as the authoritative source for validation status, certificate details, and security policy documents; the API linked here is a convenience layer, not an official NIST service.',
      },
    ],

    commands: [
      {
        description: 'Fetch the API index to discover all published datasets',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/index.json | jq',
        type: 'cli',
        group: 'Discovery',
      },
      {
        description: 'Check dataset freshness and feature flags',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/metadata.json | jq',
        type: 'cli',
        group: 'Discovery',
      },
      {
        description: 'List active validated modules for a vendor',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/modules.json | jq \'.modules[] | select(."Vendor Name" | test("Microsoft"; "i"))\'',
        type: 'cli',
        group: 'Module Queries',
      },
      {
        description: 'Search validated modules by certificate number',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/modules.json | jq \'.modules[] | select(."Certificate Number" == "5104")\'',
        type: 'cli',
        group: 'Module Queries',
      },
      {
        description: 'Inspect historical or revoked modules',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/historical-modules.json | jq \'.modules[] | select(.status == "Revoked")\'',
        type: 'cli',
        group: 'Module Queries',
      },
      {
        description: 'List modules currently in process',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/modules-in-process.json | jq \'.modules[:20]\'',
        type: 'cli',
        group: 'Module Queries',
      },
      {
        description: 'Inspect algorithm usage statistics across certificates',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/algorithms.json | jq',
        type: 'cli',
        group: 'Algorithm Queries',
      },
      {
        description: 'Look up certificates that reference AES',
        command: 'curl -s https://ethanolivertroy.github.io/nist-cmvp-api/api/algorithms.json | jq \'.algorithms.AES\'',
        type: 'cli',
        group: 'Algorithm Queries',
      },
    ],

    controlMappings: [
      { frameworkId: 'nist-800-53-r5', controlIds: ['SC-12', 'SC-13'] },
      { frameworkId: 'fedramp-rev5', controlIds: ['SC-12', 'SC-13'] },
      { frameworkId: 'nist-800-171-r2', controlIds: ['3.13.11'] },
    ],
  },
];

// ============================================
// Utility Functions
// ============================================

/**
 * Get all technology guides
 */
export function getAllTechnologyGuides(): TechnologyGuide[] {
  return TECHNOLOGY_GUIDES;
}

/**
 * Get a technology guide by its ID
 */
export function getTechnologyById(id: string): TechnologyGuide | undefined {
  return TECHNOLOGY_GUIDES.find((t) => t.id === id);
}

/**
 * Get technologies by category
 */
export function getTechnologiesByCategory(category: TechnologyCategory): TechnologyGuide[] {
  return TECHNOLOGY_GUIDES.filter((t) => t.category === category);
}

/**
 * Get category metadata by ID
 */
export function getCategoryMeta(categoryId: TechnologyCategory): TechnologyCategoryMeta | undefined {
  return TECHNOLOGY_CATEGORIES.find((c) => c.id === categoryId);
}

/**
 * Get the canonical guidance path for a technology guide
 */
export function getTechnologyPath(tech: TechnologyGuide): string {
  const categoryMeta = getCategoryMeta(tech.category);
  if (categoryMeta?.detailPathPrefix) {
    return `${categoryMeta.detailPathPrefix}/${tech.id}`;
  }
  return `/guidance/${tech.id}`;
}

/**
 * Get technologies that map to a specific control
 * Returns technologies that have the given control ID in their mappings for the specified framework
 */
export function getTechnologiesForControl(
  controlId: string,
  frameworkId: string
): TechnologyGuide[] {
  // Normalize the control ID for comparison (handle variations like AC-2 vs ac-2)
  const normalizedControlId = controlId.toUpperCase();

  return TECHNOLOGY_GUIDES.filter((tech) =>
    tech.controlMappings.some(
      (mapping) =>
        mapping.frameworkId === frameworkId &&
        mapping.controlIds.some(
          (id) => id.toUpperCase() === normalizedControlId
        )
    )
  );
}

/**
 * Get all unique framework IDs that have technology mappings
 */
export function getFrameworksWithTechMappings(): string[] {
  const frameworkIds = new Set<string>();
  TECHNOLOGY_GUIDES.forEach((tech) => {
    tech.controlMappings.forEach((mapping) => {
      frameworkIds.add(mapping.frameworkId);
    });
  });
  return Array.from(frameworkIds);
}

/**
 * Get technologies grouped by category
 */
export function getTechnologiesGroupedByCategory(): Map<TechnologyCategory, TechnologyGuide[]> {
  const grouped = new Map<TechnologyCategory, TechnologyGuide[]>();

  for (const category of TECHNOLOGY_CATEGORIES) {
    const techs = getTechnologiesByCategory(category.id);
    if (techs.length > 0) {
      grouped.set(category.id, techs);
    }
  }

  return grouped;
}

// ============================================
// Section / Subpage Helpers
// ============================================

/**
 * Whether a technology guide has subpage sections
 */
export function hasSubpages(tech: TechnologyGuide): boolean {
  return !!tech.sections && tech.sections.length > 0;
}

/**
 * Check if a source matches a section's sourceIds (title substring match)
 */
function sourceMatchesSection(source: AuthoritativeSource, section: TechnologyGuideSection): boolean {
  if (!section.sourceIds || section.sourceIds.length === 0) return false;
  return section.sourceIds.some((id) => source.title.includes(id));
}

/**
 * Check if a responsibility section matches a section's responsibilityTitles (title substring match)
 */
function responsibilityMatchesSection(resp: TechResponsibilitySection, section: TechnologyGuideSection): boolean {
  if (!section.responsibilityTitles || section.responsibilityTitles.length === 0) return false;
  return section.responsibilityTitles.some((t) => resp.title.includes(t));
}

/**
 * Check if a command matches a section's commandGroups
 */
function commandMatchesSection(cmd: TechCommand, section: TechnologyGuideSection): boolean {
  if (!section.commandGroups || section.commandGroups.length === 0) return false;
  const group = cmd.group ?? 'General';
  return section.commandGroups.includes(group);
}

/**
 * Check if a control mapping matches a section's controlMappingFrameworks
 */
function mappingMatchesSection(mapping: ControlMapping, section: TechnologyGuideSection): boolean {
  if (!section.controlMappingFrameworks || section.controlMappingFrameworks.length === 0) return false;
  return section.controlMappingFrameworks.includes(mapping.frameworkId);
}

/**
 * Get filtered content for a specific section of a technology guide
 */
export function getSectionContent(tech: TechnologyGuide, section: TechnologyGuideSection): {
  sources: AuthoritativeSource[];
  responsibilities: TechResponsibilitySection[];
  commands: TechCommand[];
  controlMappings: ControlMapping[];
} {
  return {
    sources: tech.authoritativeSources.filter((s) => sourceMatchesSection(s, section)),
    responsibilities: (tech.responsibilities ?? []).filter((r) => responsibilityMatchesSection(r, section)),
    commands: tech.commands.filter((c) => commandMatchesSection(c, section)),
    controlMappings: tech.controlMappings.filter((m) => mappingMatchesSection(m, section)),
  };
}

/**
 * Get overview content — items NOT claimed by any section (for landing page)
 */
export function getOverviewContent(tech: TechnologyGuide): {
  sources: AuthoritativeSource[];
  responsibilities: TechResponsibilitySection[];
  commands: TechCommand[];
  controlMappings: ControlMapping[];
} {
  const sections = tech.sections ?? [];
  if (sections.length === 0) {
    return {
      sources: tech.authoritativeSources,
      responsibilities: tech.responsibilities ?? [],
      commands: tech.commands,
      controlMappings: tech.controlMappings,
    };
  }

  return {
    sources: tech.authoritativeSources.filter(
      (s) => !sections.some((sec) => sourceMatchesSection(s, sec))
    ),
    responsibilities: (tech.responsibilities ?? []).filter(
      (r) => !sections.some((sec) => responsibilityMatchesSection(r, sec))
    ),
    commands: tech.commands.filter(
      (c) => !sections.some((sec) => commandMatchesSection(c, sec))
    ),
    controlMappings: tech.controlMappings.filter(
      (m) => !sections.some((sec) => mappingMatchesSection(m, sec))
    ),
  };
}

/**
 * Get section badge counts for display on nav cards
 */
export function getSectionCounts(tech: TechnologyGuide, section: TechnologyGuideSection): {
  sources: number;
  responsibilities: number;
  commands: number;
  rscRequirements?: number;
} {
  if (section.rscServiceId) {
    const rsc = AWS_RSC_DATA[section.rscServiceId];
    return {
      sources: 0,
      responsibilities: 0,
      commands: 0,
      rscRequirements: rsc ? rsc.requirements.filter((r) => r.applicable).length : 0,
    };
  }
  const content = getSectionContent(tech, section);
  return {
    sources: content.sources.length,
    responsibilities: content.responsibilities.reduce((sum, r) => sum + r.items.length, 0),
    commands: content.commands.length,
  };
}

/** Re-export RSC data for use in section pages */
export { AWS_RSC_DATA };
