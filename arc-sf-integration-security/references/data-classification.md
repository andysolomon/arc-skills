# Data classification

Read this at step 2 for every field that crosses the integration boundary in either direction. Row counts and file sizes are in [limits.md](limits.md).

## Field metadata

Most standard and custom fields carry four data classification attributes. On User fields, Object Manager doesn't show Data Owner, Data Sensitivity Level, or Field Usage.

| Attribute | Records | Values | API name |
|---|---|---|---|
| Data Sensitivity Level | The impact if the data is lost or exposed | Public, Internal, Confidential, Restricted, Mission Critical. The API value of the last is `MissionCritical`. | `securityClassification` on `CustomField`, `SecurityClassification` on the Tooling API `FieldDefinition` |
| Compliance Categorization | The laws or definitions that apply to the field | Multi-select. Defaults are CCPA, COPPA, GDPR, HIPAA, PCI, PII, and PersonalInfo. | `complianceGroup` |
| Field Usage | The lifecycle state of the field | Active, DeprecateCandidate, Hidden | `businessStatus` |
| Data Owner | The user or public group accountable for the field | Lookup | `businessOwnerUser` or `businessOwnerGroup` |

PersonalInfo works with Enhanced Personal Information Management. The Metadata API reference lists the other six categories.

## Sensitivity level

Pick the lowest level that fits.

| Level | Who may see it | Examples |
|---|---|---|
| Public | Anyone | Product details, a course catalogue, a hospital's name and business phone |
| Internal | Employees and contractors. Customers and partners only under a non-disclosure agreement. | Internal memos, budgets, revenue forecasts |
| Confidential | An approved subset of employees and contractors | Donor records, driver's licence details |
| Restricted | Approved staff only, because a law, regulation, or contract restricts it | Government ID numbers, payment card data, tax data, health data |
| Mission Critical | A small approved group. Third parties with access can face stricter contract terms. A law, regulation, or contract almost always restricts it. | Bulk health or card records, trade secrets, unreleased financial results |

Choose Mission Critical over Restricted when only a small group may see the data and any third party needs stricter contract terms. Availability isn't part of either level. Record it as a separate need.

## Compliance category

| Data in the field | Category |
|---|---|
| Personal data of people in the EU, including health, ethnicity, beliefs, and biometrics | GDPR |
| Personal data of California consumers | CCPA |
| Health information about an identifiable US patient | HIPAA |
| Data collected from US children under 13 | COPPA |
| Card numbers and other cardholder data | PCI |
| Anything that identifies a person, such as a government ID, passport, personal phone, home address, or personal email | PII |
| An external Experience Cloud user's personal fields that other external users must not see | PersonalInfo |
| Organisation data such as company names, registration numbers, and business phones | None. Usually Public. |

A field can carry several categories. A patient's home address is PII, GDPR for EU patients, and HIPAA when it sits with health data.

## How to set the values

| Need | Tool |
|---|---|
| One field by hand | Object Manager field edit. Not every attribute is editable there. |
| Many fields | Setup, **Data Classification Upload**, a CSV of object, field, and sensitivity level. Start from **Data Classification Download**. Split a file that exceeds `data-classification-upload-rows`. |
| Fields in source control | `CustomField` metadata with the API names above, deployed through `arc-salesforce-engineering` |
| Fields Object Manager doesn't show | `CustomField` metadata or Data Classification Upload |
| Change the Data Sensitivity Level or Compliance Categorization values, or apply Salesforce's default levels | Setup, **Data Classification Settings**. Field Usage values change only through the `StandardValueSet` metadata type. |
| Report on classification | A custom report type with Entity Definition as the primary object |

## Controls that follow

| Classification | Control to record | Where it is decided |
|---|---|---|
| Any level above Public | Field-level security grants only the integration's fields | [integration-user.md](integration-user.md) |
| Restricted, Mission Critical, HIPAA, or PCI | Shield Platform Encryption at rest, and a tool that can carry encrypted data | [encryption.md](encryption.md) |
| Restricted or PCI in transit over a public network | TLS at `tls-minimum-version` or later. Add mutual TLS or Private Connect when policy asks. | [component-security.md](component-security.md) |
| Any regulated category | Alert on export or bulk reads of these fields | `arc-sf-integration-monitoring` |
| Data stored outside Salesforce | The remote store meets the same obligation. For HIPAA data on Heroku, that means a Shield Private Space and a Business Associate Addendum. | `arc-sf-integration-requirements` |
| Any field the business must always reach, whatever its level | Backup priority and a recovery path when the remote side is down | `arc-sf-integration-error-handling` |

## Sources

- Data classification metadata fields: https://help.salesforce.com/s/articleView?id=platform.data_classification_metadata_fields.htm&language=en_US&type=5
- Set up data classification: https://help.salesforce.com/s/articleView?id=sf.data_classification_set_up.htm&language=en_US
- CustomField metadata: https://developer.salesforce.com/docs/platform/api-metadata/references/meta-types/metadata-customfield.html
- FieldSecurityClassification object: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_fieldsecurityclassification.htm
- Heroku Shield Private Spaces: https://devcenter.heroku.com/articles/shield-private-space
