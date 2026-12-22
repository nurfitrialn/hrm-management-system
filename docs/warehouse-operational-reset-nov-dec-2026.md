# Warehouse operational reset – Nov-Dec 2026

## Scope
Only operational records tied by `employees.department_id -> departments.id` to department WAREHOUSE and operational dates 2026-11-01 through 2026-12-31 inclusive.

## Migration 083
Installs two SUPER_ADMIN-only RPCs:
- `preview_warehouse_operational_reset()`: read-only counts by scope/status, payroll snapshot evidence, schedule batch scope, and blocking reasons.
- `execute_warehouse_operational_reset(text)`: transactional execution guarded by fixed date scope, role check, transaction advisory lock, and a second server-side dependency check.

Applying this migration only installs functions and revokes the unbounded legacy reset RPC. It does not execute a reset.

## Data reset when preview has no blockers
- Warehouse `overtime_records` with `work_date` inside the target range, all workflow statuses.
- Warehouse `attendance_records` with `attendance_date` inside the target range.
- Warehouse `plant1_absence_decisions` and `fingerprint_off_day_reviews` inside the target range. OFF review rows are archived in `audit_logs` before deletion.
- Warehouse `work_schedules`, including `SCHEDULED`, `DAY_OFF`, and `HOLIDAY`, but only when the entire `work_schedule_batches` batch belongs to Warehouse and every row date is inside the target range. The existing Migration 081 `cancel_work_schedule_batch` RPC is called first; then schedule rows are deleted, and Migration 077/081 row triggers retain old values and reason in `work_schedule_audit_logs`. Batch history is retained with status CANCELLED.
- Fingerprint raw logs/corrections only when the entire import batch is proven to contain Warehouse scans inside the target range. Import metadata is retained.

## Automatic blockers
The preview sets `can_execute=false` and the execution RPC independently raises an exception before deleting anything if it finds:
- any mixed/shared fingerprint import containing both target Warehouse rows and out-of-scope rows;
- any Warehouse schedule in range without a batch;
- any schedule batch containing another department or a date outside the target range;
- any Warehouse payroll detail in an intersecting payroll period whose run is not REJECTED, or any payment evidence (`payment_reference`, `payment_recorded_at`, `payment_recorded_by`).

These blockers intentionally stop the entire transaction. They must be reconciled rather than partially resetting a department or invalidating source data.

## Payroll audit / protection
Payroll cycles use 29th–28th. The target operational dates intersect:
- 2026-10-29 to 2026-11-28
- 2026-11-29 to 2026-12-28
- 2026-12-29 to 2027-01-28

Preview reports Warehouse payroll details, runs by status, payment evidence and blocking run count. Any non-rejected Warehouse payroll snapshot in an intersecting cycle blocks reset, including DRAFT/CALCULATED/REVIEWED; APPROVED/PAID/CLOSED runs and actual payment evidence are never modified. Payroll runs, details, line items and payslips are never deleted or updated by this reset.

## Always retained
Employee master, NPK/device fingerprint mapping, compensation, salary components, policies, import metadata, schedule batch history, payroll snapshots and payslips.

## Staging verification required
1. Create/use an isolated Supabase staging/preview branch, never production.
2. Apply migration 083 to that staging branch through the repository migration workflow.
3. Confirm migration history and function grants; verify only authenticated can invoke RPC and non-SUPER_ADMIN receives permission error.
4. Call `preview_warehouse_operational_reset()` as SUPER_ADMIN. It must be read-only and return the target date scope, all counts and blockers.
5. Reconcile the returned counts with direct read-only SQL queries for each table.
6. If blockers exist, verify execute is disabled in UI and server RPC rejects execution without changing any row.
7. In a disposable staging dataset only, verify the full eligible reset, schedule/OFF audit rows, cancelled batch history, and retained payroll/master data.
8. Run `npm test`, `npx tsc --noEmit`, and `npm run build`.

No production reset is performed by migration, deployment, or PR merge. A separate explicit owner approval is required after reviewing a staging preview.
