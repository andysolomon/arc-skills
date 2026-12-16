---
name: arc-sf-layered-apex
description: Designs layered Apex without requiring fflib.
disable-model-invocation: true
---

# Modern Layered Apex

Design, build, and refactor Salesforce Apex with clear architectural boundaries inspired by Enterprise Patterns (`fflib`), using modern native Apex features and no required third-party framework.

## 1. Right-Size Before Writing Code

Match the number of layers to the scope of the change so small features stay lean:

- **Small feature (single object, simple read/write):** Selector + Service. Skip Domain and custom Unit of Work; run a single bulk DML statement at the service boundary.
- **Object with trigger logic or reusable record rules:** Thin one-line Trigger + Domain + Selector + Service.
- **Multi-object workflow, core domain, or managed package:** Full four layers (Selector, Domain, Service, Unit of Work) plus an interface/factory seam for database-free unit tests.

## 2. Layer Rules

### Selector Layer (`<Objects>Selector`, e.g., `OpportunitiesSelector`)
- One selector class per SObject, declared `public inherited sharing class`.
- All SOQL for that object lives in its selector; no inline SOQL in controllers, domains, or helpers.
- Maintain a consistent base field list so callers do not hit `SObjectException` for unqueried fields.
- Default to `WITH USER_MODE` (or `AccessLevel.USER_MODE` for dynamic SOQL). Document any intentional `SYSTEM_MODE` exception.
- Expose bulkified methods (`Set<Id>`, `Set<String>`), never single-Id query helpers meant to be called in loops.

### Domain Layer (`<Objects>` or `<Objects>Domain`, e.g., `Opportunities`)
- Wraps `List<SObject>` in its constructor so every operation is bulk-first by design.
- Triggers are one-line entry points that delegate directly to the domain/handler.
- Owns field defaults, record validation (`addError`), and object-specific state transitions.
- **Never executes SOQL or DML directly.** Accept needed related data and a Unit of Work (or return mutated records) from the caller.

### Service Layer (`<Area>Service`, e.g., `OpportunitiesService`)
- Stateless, bulk-oriented entry points for business operations.
- LWC `@AuraEnabled` controllers, Flow `@InvocableMethod`s, Batch/Queueable jobs, and `@RestResource` endpoints stay thin: parse/validate inputs, call a Service method, and format the response.
- Standard flow inside a service method:
  1. Create a Unit of Work (when writing across objects).
  2. Query required records through Selectors.
  3. Pass records and Unit of Work to Domain methods.
  4. Commit once at the service boundary (`uow.commitWork()`).

### Unit of Work (`IUnitOfWork` / `UnitOfWork`)
- Collects inserts, updates, deletes, and parent-child relationships (`registerNew`, `registerDirty`, `registerDeleted`, `registerRelationship`) and commits them once in dependency order.
- Wraps `commitWork()` in `Database.setSavepoint()` and rolls back on exception so partial writes never leak.
- Uses `AccessLevel.USER_MODE` by default (`Database.insert/update/delete`).
- Ensures at most one DML statement per SObject type per transaction.

## 3. Testing and Dependency Seams

- Hide Selectors and Unit of Work behind small interfaces (`IOpportunitiesSelector`, `IUnitOfWork`) with a lightweight factory or `@TestVisible` static override on the service/application class.
- Write fast, database-free unit tests for Service and Domain logic using native `System.StubProvider` (`Test.createStub(...)`) so tests verify behavior without inserting records.
- Pair unit tests with focused integration tests that hit the real database to verify SOQL syntax, triggers, sharing/FLS (`USER_MODE`), and bulk behavior (200+ records).

## 4. Note for `fflib`-Native Repositories

If the target repository already uses `fflib-apex-common` and `fflib-apex-mocks`, keep these same layer boundaries and use the repo's existing `fflib_SObjectSelector`, `fflib_SObjectDomain`, `fflib_SObjectUnitOfWork`, `fflib_Application`, and `fflib_ApexMocks` base classes instead of introducing parallel custom abstractions.

## 5. Review Checklist

- [ ] No SOQL or DML inside loops or Domain classes.
- [ ] All SOQL is centralized in Selectors with `inherited sharing` and `WITH USER_MODE` (unless documented otherwise).
- [ ] Triggers are one-liners; controllers, invocables, and REST classes hold no business logic.
- [ ] Multi-object writes commit once via a Unit of Work with savepoint rollback.
- [ ] Service and Domain logic have fast database-free unit tests, plus integration tests for queries, security, and bulk limits.

Done when every item in the review checklist passes.
