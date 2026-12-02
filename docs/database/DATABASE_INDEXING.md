# Indexing Strategy

## Performance Optimization

### Company & Tenant Isolation
All queries filter by `company_id`. The index directly supports this:

- `idx_companies_id`: `companies(id)`
- `idx_user_companies_company`: `user_companies(company_id)`
- `idx_parties_company`: `parties(company_id)`
- `idx_items_company`: `items(company_id)`
- `idx_vouchers_company`: `vouchers(company_id)`

### Time-Series Transaction Logs
For vouchers, stock, and journal entries, queries often filter by date. Indexes:

- `idx_vouchers_date`: `vouchers(date)`
- `idx_stock_ledger_date`: `stock_ledger(created_at)`
- `idx_journal_entries_date`: `journal_entries(entry_date)`
- `idx_audit_logs_created`: `audit_logs(created_at)`

### Unique Document Numbering
This prevents customer collisions across tenants and vouchers:

- `idx_vouchers_number`: `vouchers(company_id, financial_year_id, voucher_type_id, voucher_number)`

### Foreign Key Lookups
Direct foreign key index lookups:

- `idx_vouchers_party`: `vouchers(party_id)`
- `idx_vouchers_created_by`: `vouchers(created_by)`
- `idx_voucher_lines_item`: `voucher_lines(item_id)`
- `idx_journal_entries_ledger`: `journal_entries(ledger_id)`

### Multi-Tenant Report Aggregates
Composite indexes for the fastest group-by-per-company:

- `idx_parties_group`: `parties(group_id, type)`
- `idx_vouchers_type`: `vouchers(voucher_type_id)`
- `idx_stock_balances_item_wh`: `stock_balances(item_id, warehouse_id)`

### Audit Trail Scans
For admin table exports / reconciliation:

- `idx_audit_logs_entity` (entity_type, entity_id)
- `idx_audit_logs_user` (user_id)
- `idx_audit_logs_company` (company_id)

### Notification Delivery
For inbox reading:

- `idx_notifications_user`: `notifications(user_id)`
- `idx_notifications_read`: `notifications(is_read) WHERE NOT is_read`

### Performance Notes
- Reserved: 64 indexes managed manually.
- Automatic: All FKs and PKs automatically indexed by Postgres.
- Unused: Avoid selective boolean indexes outside low-frequency ops; they increase write cost.
- Routine: Reports and export exports are `ORDER BY created_at DESC` or `WHERE created_at >= x`.