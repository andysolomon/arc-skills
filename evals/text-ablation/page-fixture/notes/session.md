# checkout slow, 2026-12-03, raw notes

- 11:12 deploy `a41f9c2` went out. config cleanup, nobody flagged it as risky
- 11:25 first support ticket, customer says "pay button just spins" (marta.lindqvist@example.com, order 88213)
- 11:40 paged. thought it was the payment provider, spent ~50 min on that, wrong. their status page was green the whole time
- 12:00-13:00 metrics agent was restarting, so that whole hour is missing from the csv. it was NOT fine in that hour, support kept getting tickets
- 12:35 found it. the cleanup dropped the db connection pool for checkout from 40 to 10. every request was queueing for a connection
- dashboards: https://grafana.internal.example.com/d/checkout-db
- connected with postgres://checkout_rw:tr0ub4dor@db-3.internal.example.com:5432/checkout to count sessions: 10 in use, 180 waiting
- 13:50 tried just restarting pods first, no change
- 14:05 fix live: pool back to 40, plus a 2s timeout so a request gives up instead of queueing forever. didn't write down the revision
- worst full hour we have: 13:00, p95 2480 ms, normal is about 310
- 15:00 looks normal again

checks
- unit tests: 212 passed (no test covers pool size, that's how this got through)
- load test at 2x normal traffic on staging after the fix: 60 runs, 5 timed out. didn't look into why
- rollback drill: meant to, ran out of time
- alert on "requests waiting for a connection": I think Priya added one? need to check
- logs saved in /home/dev/incidents/1203/

what next, needs a decision by friday 2026-12-18 from engineering leads + finance
- option A: leave pool at 40. costs nothing. same ceiling, at 2x traffic we may hit it again (the winter sale starts 2026-12-28)
- option B: put a connection pooler (pgbouncer) in front. ~4 days of work, ~$140/month. handles roughly 5x
- I'd go B, before the sale
