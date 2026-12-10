# HRM Management System

Web-based Human Resources, Attendance & Payroll Management System.

## Technology
- Next.js App Router, TypeScript, Tailwind CSS
- Supabase PostgreSQL and Authentication
- GitHub for source control
- Vercel for deployment (planned)

## Business rules
- Fingerprint source: Solution machine, imported from Excel.
- Shift 1: 08:00–16:00; Shift 2: 16:00–00:00 (overnight).
- Break: 50 minutes per shift, within the scheduled shift window.
- Late tolerance: 0 minutes.
- Shift assignments may change by employee and work date.
- Payroll cut-off: 29th through 28th; if the previous month has no 29th, start on day 1 of the current month.
- Payroll payment date: 5th of the following month.
- Operator and Leader: daily wage basis.
- Management: fixed monthly salary basis.
- Annual leave: 12 days after 12 months of continuous service.
- Special leave: marriage (3 days), parent death (2 days), wife giving birth (3 days).
- Disaster-related special leave is not configured.
- Sick leave requires verified SKD; statutory sick-pay rights must be respected.

## Getting started
1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env.local`.
3. Add Supabase URL and anon key to `.env.local`.
4. Run `npm install`, then `npm run dev`.

## Database
Initial migration: `supabase/migrations/001_initial_schema.sql`.
Review the migration before applying it through Supabase SQL Editor or Supabase CLI. RLS is enabled, but role-specific policies and private Storage policies must be added before production use.

## Security
Never commit `.env.local`, service-role keys, employee personal information, attendance exports, or payroll data. The repository is public; all application data must remain in Supabase with strict Row Level Security.
