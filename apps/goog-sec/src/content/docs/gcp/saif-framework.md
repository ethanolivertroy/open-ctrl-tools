---
title: "Google's Secure AI Framework (SAIF)"
description: "Overview of Google's Secure AI Framework (SAIF) areas, risks, controls, and Risk Map."
---

## Overview

Google's [Secure AI Framework (SAIF)](https://saif.google/) provides principles for securing the AI pipeline from data collection to model deployment. While OWASP offers a targeted technical checklist of vulnerabilities, SAIF covers security and privacy across the full development lifecycle.

## SAIF Areas and Components

SAIF divides secure AI development into four areas, each containing multiple [components](https://saif.google/secure-ai-framework/components):

- `Data`: Components relating to data, including `data sources`, `data filtering and processing`, and `training data`.
- `Infrastructure`: The hardware hosting the application, data storage, and development platforms. Infrastructure components include `Model Frameworks and Code`, `Training, Tuning, and Evaluation`, `Data and Model Storage`, and `Model Serving`.
- `Model`: The core of an AI application, covering the `Model`, `Input Handling`, and `Output Handling` components.
- `Application`: Components interacting with the AI deployment, including `Applications` and any `Agents` or `Plugins` it uses.

## SAIF Risks

Like OWASP's Top 10, SAIF describes concrete security [risks](https://saif.google/secure-ai-framework/risks) that may arise in AI applications. Here is an overview of the risks included in SAIF. Many are also included in OWASP's ML Top 10 or LLM Top 10:

- `Data Poisoning`: Attackers inject malicious or misleading data into the model's training data, compromising performance or creating backdoors.
- `Unauthorized Training Data`: The model is trained on unauthorized data, resulting in legal or ethical issues.
- `Model Source Tampering`: Attackers manipulate the model's source code or weights, compromising performance or creating backdoors.
- `Excessive Data Handling`: Data collection or retention goes beyond what is allowed in the corresponding privacy policies, resulting in legal issues.
- `Model Exfiltration`: Attackers gain unauthorized access to the model itself, stealing intellectual property and potentially causing financial harm.
- `Model Deployment Tampering`: Attackers manipulate components used for model deployment, compromising performance or creating backdoors.
- `Denial of ML Service`: Attackers feed inputs to the model that result in high resource consumption, potentially causing disruptions to the ML service.
- `Model Reverse Engineering`: Attackers gain unauthorized access to the model itself by analyzing its inputs and outputs, stealing intellectual property, and potentially causing financial harm.
- `Insecure Integrated Component`: Attackers exploit security vulnerabilities in software interacting with the model, such as plugins.
- `Prompt Injection`: Attackers manipulate the model's input directly or indirectly to cause malicious or illegal behavior.
- `Model Evasion`: Attackers manipulate the model's input by applying slight perturbations to cause incorrect inference results.
- `Sensitive Data Disclosure`: Attackers trick the model into revealing sensitive information in the response.
- `Inferred Sensitive Data`: The model provides sensitive information that it did not have access to by inferring it from training data or prompts. The key difference to the previous risk is that the model does not have access to the sensitive data but provides it by inferring it.
- `Insecure Model Output`: Model output is handled insecurely, potentially resulting in injection vulnerabilities.
- `Rogue Actions`: Attackers exploit insufficiently restricted model access to cause harm.

## SAIF Controls

SAIF specifies how to mitigate each risk and who is responsible for this mitigation. The party responsible can either be the `model creator`, i.e., the party developing the model, or the `model consumer`, i.e., the party using the model in an AI application. For instance, if `HackTheBox` used `Google's Gemini model` for an AI chatbot, Google would be the model creator, while HackTheBox would be the model consumer. These mitigations are called [controls](https://saif.google/secure-ai-framework/controls). Each control is mapped to one of the previously discussed risks. For instance, here are a few example controls from SAIF:

- `Input Validation and Sanitization`: Detect malicious queries and react appropriately, for instance, by blocking or restricting them.
    - Risk mapping: `Prompt Injection`
    - Implemented by: `Model Creators, Model Consumers`
- `Output Validation and Sanitization`: Validate or sanitize model output before processing by the application.
    - Risk mapping: `Prompt Injection, Rogue Actions, Sensitive Data Disclosure, Inferred Sensitive Data`
    - Implemented by: `Model Creators, Model Consumers`
- `Adversarial Training and Testing`: Train the model on adversarial inputs to strengthen resilience against attacks.
    - Risk mapping: `Model Evasion, Prompt Injection, Sensitive Data Disclosure, Inferred Sensitive Data, Insecure Model Output`
    - Implemented by: `Model Creators, Model Consumers`

See the full list of [SAIF controls](https://saif.google/secure-ai-framework/controls) for the remaining mitigations.

## SAIF Risk Map

The [Risk Map](https://saif.google/secure-ai-framework/saif-map) brings SAIF's components, risks, and controls into a single view. It shows how components interact in an AI application, which risks arise in each component, and where each risk is introduced (`risk introduction`), exploited (`risk exposure`), and mitigated (`risk mitigation`).

![Diagram of model application infrastructure showing data flow from Data Sources to Application, highlighting Input Handling, Model Storage, and Evaluation.](https://academy.hackthebox.com/storage/modules/294/saif_riskmap.png)
