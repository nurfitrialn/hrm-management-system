# Warehouse operational reset – Nov-Dec 2026

## Scope
Only operational records tied by `employees.department_id -> departments.id` to department WAREHOUSE and operational dates 2026-11-01 through 2026-12-31 inclusive.

## Migration 083
Installs two SUPER_ADMIN-only RPCs:
- `preview_warehouse_operational_reset()`: read-only counts by scope/status.
- `execute_warehouse_operational_reset(text)`: transactional execution guarded by fixed scope token and transaction advisory lock.

Applying the migration does not execute a reset. It also revokes EXECUTE on the unbounded legacy `reset_department_overtime(text)` RPC from PUBLIC and AUTHENTICATED; the old unbounded UI control is removed.

## Data handled by the current implementation
The current execution RPC removes:
- Warehouse `overtime_records` whose `work_date` is inside the target range, all workflow statuses;
- Warehouse `attendance_records` whose `attendance_date` is inside the target range;
- Warehouse `plant1_absence_decisions` whose `work_date` is inside the target range;
- `attendance_import_corrections` and `attendance_raw_logs` only for an entire import batch where every raw row is proven to belong to an employee currently in Warehouse and every scan timestamp (Asia/Jakarta) falls inside the target range.

Mixed/shared fingerprint import batches are retained. Import metadata rows are retained as history. Fingerprint mapping, employee master, compensation, policies and general configuration are retained.

## Explicitly retained / not yet reset
- `work_schedules`, including `DAY_OFF` and `HOLIDAY`, and `work_schedule_batches` are not deleted or cancelled by this migration.
- Rationale: Migration 081 guards batches with attendance/overtime/payroll dependencies; migration 077 writes audit history that references employee identities with ON DELETE RESTRICT. A broader schedule reset needs a reviewed, dependency-aware schedule reconciliation using the existing batch RPCs and must not bypass these guards.
- Payroll runs, payroll details, line items and payslips are never deleted or modified. Payroll snapshots are period-level and may contain multiple departments.

Therefore this PR is an operational-data reset foundation, not proof that the complete schedule/OFF/payroll reset is finished. Schedule and OFF reconciliation remains an explicitly reported exception pending a safe implementation.

## Payroll windows
The operational range intersects the payroll cycles:
- 2026-10-29 to 2026-11-28
- 2026-11-29 to 2026-12-28
- 2026-12-29 to 2027-01-28 (if operational dates in December were included in this cycle)

No payroll snapshots are removed. Finalized payroll is also checked before the reset; if any Warehouse payroll detail in an intersecting period is APPROVED/PAID/CLOSED at run or period level, execution is blocked pending reconciliation.

## Before production
1. Apply migration 083 only to staging first.
2. Run preview and reconcile counts against direct Supabase queries.
3. Validate import/FK behavior and audit logs.
4. Run `npm test`, `npx tsc --noEmit`, and `npm run build`.
5. Obtain separate explicit owner approval after reviewing the preview.
6. Never call execute RPC from deployment/migration hooks.
