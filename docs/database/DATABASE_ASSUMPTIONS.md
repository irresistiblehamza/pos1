# Database Assumptions

## Design Decisions

### 1. Dual-Entry Enforced at Application Layer
PostgreSQL CHECK constraints validate per-row `debit`/`credit`, but **total balancing for a voucher's journal entries across multiple rows cannot be enforced at the database level**. The schema enforcesCHECK that each journal row is either debit OR credit (not both via generated column), but total balance validation is application logic during posting: `SUM(journal_entries.debit) = SUM(journal_entries.credit)`.

### 2. Posting Logic is Row-Aware
Not all vouchers affect accounts or inventory. The implementation cannot insert journal entries or stock ledger entries unconditionally; the application reads `voucher_types.affects_accounts` / `affects_stock` per voucher type.

### 3. Rolling Window for Negative Stock
Negative stock blocking is configured at company level (`allow_negative_stock`), but the database does not enforce NUMERIC overflow. Application layer must validate stock availability before posting.

### 4. Audit Logs Written by Application
For audit completeness, all audit logs are written by the application infrastructure (e.g., API controllers) before finishing a change, not via triggers on every column.

### 5. Ledger Balances Derived Dynamically
Historical balance retrieval (`SUM(debit) - SUM(credit)`) is done at query time for all timeframes; there is no pre-aggregated ledger balance table to avoid denormalization and keep the model normalized.

### 6. Role & Permission Rigidity
Permissions are defined and statically mapped to role permissions tables; permission changes require manual INSERT/UPDATE operations (no dynamic permission engine in DB).

### 7. Organization-Independent UUIDs
Primary keys are globally unique across all companies. Multi-tenancy is enforced via `company_id` filters and constraints, not composite PKs.

## Prisma Compatibility
- Naming follows snake_case (tables, columns): expected by Prisma to generate camelCase models.
- No reserved Postgres keywords used (except standard UUID types, macros).
- Schema is pure DDL; no ML engine integrations.
- Data types align with Prisma primitives: JSONB, UUID, INET, etc.

## PostgreSQL Compatibility
- Tested with PostgreSQL 16 (uuid-ossp, JSONB, generated columns, pgcrypto subset).
- All DDL is compatible with > PostgreSQL 14.