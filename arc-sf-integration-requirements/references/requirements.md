# Functional and non-functional requirements

Read this file at steps 3 and 4. Write requirements per flow from the flow table in [inventory.md](inventory.md).

## Functional requirements

A functional requirement says what a flow does for an actor and when. Gather it from end users and process owners. It is mandatory, and it sets the outcome the design must reach.

| Rule | Example |
|---|---|
| Write "actor can outcome when trigger" | A call centre agent can see the current price of each order line when the agent saves the line |
| A system can be the actor | The ERP receives each order created in Salesforce when the agent submits it |
| One requirement belongs to one flow | Split "agents see prices and orders reach the ERP" into two requirements |
| Name the entity and its system of record | Products come from the ERP, which owns them |
| Leave out the mechanism | Write "the ERP receives the order", not "Salesforce posts the order to the ERP REST API" |

## Non-functional requirements

A non-functional requirement says how well one flow must perform. Give each one a number and a unit, or a named regime. A word such as "real time", "fast", "secure", or "scalable" is not a requirement until it carries a value.

| Dimension | Write it as | Example value | Skill that uses it |
|---|---|---|---|
| Frequency | Runs per period, or "on each" event | Once a day at 02:00. On each Closed Won. | `arc-sf-integration-pattern` |
| Volume | Records per run, peak per hour, full or delta, and payload size | 5,000 changed products per run, delta only | `arc-sf-integration-pattern`, `arc-sf-integration-scale` |
| Latency | Seconds from trigger to result, and who waits | Under 5 seconds while the agent waits on the page | `arc-sf-integration-pattern`, `arc-sf-integration-scale` |
| Resilience | What happens while the remote system is down, how long data may wait, and how much may be lost | Orders wait up to 24 hours. No order is lost. | `arc-sf-integration-error-handling` |
| Security and compliance | The data categories that move and the regime that applies | Card numbers under PCI DSS | `arc-sf-integration-security` |
| Retention | How long each side keeps the data, the payloads, and the logs | Payment status kept for 7 years | `arc-sf-integration-security`, `arc-sf-integration-monitoring` |
| Scalability | Expected growth per year, and new markets or systems | Order volume doubles in 2 years | `arc-sf-integration-scale` |
| Maintainability | What must change by configuration only | A new market goes live with no code change | `arc-sf-integration-pattern` |
| Observability | Who must learn about a failure, and within how long | The integration team hears of a failed order within 15 minutes | `arc-sf-integration-monitoring` |

## Typical requirements by data kind

Use these rows as a first draft. Confirm each value with the business.

| Data kind | Usual requirement |
|---|---|
| Master or reference data owned elsewhere, such as products | A scheduled copy into Salesforce, delta only, as often as the data changes |
| A calculation the remote system owns, such as pricing | A request per record at the moment of use, with a latency bound and only the records requested. Don't rebuild the calculation in Salesforce. |
| A transaction created in Salesforce that the remote system must process, such as an order | Sent when it is created, with a latency bound that the business process sets |
| A status that a user needs during a live interaction, such as payment status | Fresh at the moment of use, for the requested records only |
| Slow-changing sensitive data, such as card details | A periodic delta copy with its regime named. Ask whether Salesforce needs the value, or only a token or a masked value. |
