# Growth, regulation, and data residency

Read this file at step 6. Record what the company's growth plans and its regulators require of the integrations. Design to the company's own legal interpretation. This file lists the questions. Legal gives the answers.

## Growth factors

| Factor | Effect on integration | Requirement to record |
|---|---|---|
| A new business unit, country office, or acquisition | New systems to connect, and possibly a new org | Whether the new unit shares the org, and which of its systems stay. When more acquisitions are planned, a middleware hub, so each new system connects to the middleware instead of to Salesforce. |
| Customer base growth | Volume grows on every flow | A scalability requirement with the growth rate per flow. Hand it to `arc-sf-integration-scale`. |
| New markets rolled out on a schedule | Each market repeats the same integration | A maintainability requirement, such as "a market goes live by configuration only" |

## Regulations and standards

| Regulation or standard | Applies to | Integration effect to record |
|---|---|---|
| GDPR | Personal data of people in the EU and EEA | A deletion path in every system that holds a copy. Portability exports. Consent stored and passed to downstream systems. Only the fields a purpose needs leave Salesforce. |
| LGPD | Personal data of people in Brazil | Treat like GDPR until legal says otherwise |
| PIPL | Personal information of people in mainland China | Storage in mainland China and rules on transfer out. Treat it as a residency requirement. |
| PCI DSS | Card data in any country | Keep card numbers out of Salesforce and out of middleware logs. Store a token or the last four digits. |
| HIPAA | Health data of US patients | Confirm with legal which Salesforce services the contract covers before health data enters a flow |

Salesforce features that meet privacy requirements:

- [Privacy Center](https://trailhead.salesforce.com/content/learn/modules/privacy-center/get-to-know-privacy-center) runs right-to-be-forgotten policies that delete or mask a person's data, and portability policies that compile a copy of it.
- The Individual object and the consent data model store consent per purpose. Integrations read consent before they send personal data.
- A deletion in Salesforce doesn't delete the remote copies. Each flow that copies personal data out needs its own deletion requirement, such as a Change Data Capture delete event the remote system acts on.

## Data residency

Work down this list. Record the first option that meets legal's interpretation, and why each earlier option fails.

| Order | Option | When it fits | Integration effect |
|---|---|---|---|
| 1 | [Hyperforce](https://www.salesforce.com/platform/public-cloud-infrastructure/) region | The products in use run on Hyperforce in the required country. Salesforce stores customer data in the country of the org when those services run there. | Check each product and add-on, because some have components in other countries |
| 2 | [Hyperforce EU Operating Zone](https://www.salesforce.com/platform/data-residence-eu-oz/) | Data must stay in the EU and Switzerland, with EU-based support. It is a paid offering for a set of authorized products. | Every integrated product must be authorized for the Operating Zone |
| 3 | Separate org in the region | Hyperforce doesn't cover the country or the products, or the law requires a local instance | Org-to-org flows, a list of the fields that may cross, hashing or redaction of the rest, and replication in one or both directions |
| 4 | [Salesforce on Alibaba Cloud](https://www.salesforce.com/partners/alibaba/) | Mainland China. Alibaba Cloud sells and operates Salesforce in Greater China and hosts it in mainland China. It requires a multi-org architecture. | A separate China org, an org-split and migration plan, and cross-border flows that legal approves. Global services aren't available inside mainland China. |

Residency covers more than the org. Middleware that stores payloads, integration logs, backups, and the remote systems hold the data too. Record a location for each of them.

## Inputs to get from legal

- Which data counts as regulated, and any sector rules or thresholds
- Where the data may be stored and where it may be processed
- Which flows may send personal data across a border
- How long each system may keep the data

The requirements record documents the data flows, systems of record, outbound interfaces, and keys that a privacy review asks for.
