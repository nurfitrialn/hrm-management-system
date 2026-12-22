# Warehouse operational reset – Nov-Dec 2026

## Scope
Only employees whose employees.department_id resolves to departments.name = WAREHOUSE, and operational dates 2026-11-01 through 2026-12-31 inclusive.

## Migration 083
Installs:
- preview_warehouse_operational_reset(): read-only count report, SUPER_ADMIN only.
- execute_warehouse_operational_reset(text): transactional executor, SUPER_ADMIN only, explicit fixed confirmation token, advisory transaction lock.

Applying migration 083 does not execute reset. No production data is changed by this migration.

## Retained data
Employee master, department/position, NPK, fingerprint device mapping, compensation, salary components, BPJS, payroll policies, payroll runs/details/line items/payslips, general shift configuration and other departments are not deleted.

Payroll periods intersecting target dates are 29 Oct–28 Nov, 29 Nov–28 Dec, and potentially 29 Dec–28 Jan. Reconcile runs separately. Finalized payroll status APPROVED/PAID/CLOSED blocks execution.

## Conservative exclusions
Mixed/shared fingerprint imports are retained. The current executor deletes import corrections and raw logs only for imports for which all logs can be proven Warehouse and in-range. Ambiguous logs are retained.

Mixed schedule batches are not deleted as a batch. The schedule-row delete is subject to existing foreign-key and batch guards; blocked rows remain and the transaction rolls back if constraints fail.

## Important follow-up review
The current schema's payroll run is period-level and stores department details in shared runs. This implementation deliberately does not attempt to delete payroll details. A separate Finance reconciliation is required if DRAFT payroll snapshots need to be cleared for Warehouse only.

Before production use:
1. Apply migration to staging.
2. Run preview and verify counts against Supabase queries.
3. Validate all dependency behavior, including fingerprint raw-log FK references and schedule batch audit triggers.
4. Run regression tests, TypeScript and production build.
5. Obtain explicit owner approval before executing reset RPC in production.

Never run reset from deployment or migration hooks.
