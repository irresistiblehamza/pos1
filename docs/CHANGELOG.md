# Changelog

## 2026-12-05 — Created isolated test database `pos_schema_test_20261205`

**Purpose**: Isolated POS migration replay testing database.

**Details**:
- Database name: `pos_schema_test_20261205`
- Created via: `npx prisma db execute` with `CREATE DATABASE pos_schema_test_20261205;`
- Separation from `pos_schema_test_20261129`: Completely independent database instance
- No production data copied: Database created empty (verified: 0 tables in public schema)
- Migrations not yet applied: All 5 migrations pending (`a-baseline-before-user-roles`, `create-user-role-table`, `d-add-party-columns`, `e-add-price-category-code`, `f-normalize-item-types`)
- Purpose: Clean baseline for testing migration replay, schema validation, and drift detection without affecting existing test database