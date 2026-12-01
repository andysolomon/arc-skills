# Page load and UI telemetry

Read this file only when the need is how fast a Lightning page loads or responds, such as a page that shows data from a Request and Reply callout or a Salesforce Connect external object. These events rarely answer an integration question on their own. Pair them with the callout or Salesforce Connect event types in [event-types.md](event-types.md).

| Need | Source | Fields |
|---|---|---|
| Time until a Lightning page is usable | `LightningUriEvent` stored event, or `LightningUriEventStream` | `EffectivePageTime` in ms, `EffectivePageTimeDeviationReason`, `EffectivePageTimeDeviationErrorType`, `PageUrl`, `RecordId`, `ConnectionType`, `DeviceModel` |
| Page views over time | Lightning Page View Event Log File | Effective page time, page URL, browser, device, user |
| Component and page performance | Lightning Performance and Lightning Interaction Event Log Files | Timing and interaction columns per page and component |
| Client-side errors | Lightning Error Event Log File | Error message and component columns |
| Browser network timing | UI Telemetry Navigation Timing and UI Telemetry Resource Timing Event Log Files | Navigation and resource load timings, including Fetch and XMLHttpRequest requests |

`EffectivePageTimeDeviationReason` explains a slow or skipped measurement. `PageInDom` means a cached page. `PageHasError` means a load error, and `EffectivePageTimeDeviationErrorType` then says Custom or System. `PageNotLoaded`, `PreviousPageNotLoaded`, `InteractionsBeforePageLoaded`, and `PageInBackgroundBeforeLoaded` mark measurements that don't reflect a normal load.

When the slow part is the callout, the `ApexCallout` `TIME` column or the `ExternalODataCallout` `TOTAL_MS` column shows it. When the slow part is the page itself, the work belongs to `arc-salesforce-engineering`.

## Sources

- LightningUriEvent fields: https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-lightningurievent.html
- Lightning and UI telemetry event types: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/object_reference.pdf
