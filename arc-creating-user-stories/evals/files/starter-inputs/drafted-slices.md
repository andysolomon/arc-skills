# Drafted slices: CSV import onboarding

Parent spec: #12. Every slice carries the `ready-for-agent` label.

## 01 — Empty dashboard points to import

**What to build:** As a first-time user, I want an empty dashboard state, so that I know what to do next.

**Blocked by:** None — can start immediately

- [ ] Empty dashboard shows an Import Transactions button

## 02 — Import a valid CSV

**What to build:** As a user, I want to import a CSV of transactions, so that I can start tracking spending.

**Blocked by:** 01

- [ ] A CSV with date, description, amount and category columns imports
- [ ] After import the user lands back on the dashboard

## 03 — Row-level import errors

**What to build:** As a user, I want import validation errors, so that I can fix malformed CSV files.

**Blocked by:** 02

- [ ] Invalid rows show an error naming the row and the column
