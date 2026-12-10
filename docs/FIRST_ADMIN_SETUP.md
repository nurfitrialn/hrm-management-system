# First Administrator Setup

## 1. Create the Auth account
In Supabase Dashboard, select the **HRM-MANAGEMENT** project (not WAREHOUSE-APP).
Open **Authentication → Users → Add user → Create new user**.
Enter the company administrator email and a strong temporary password. Enable email confirmation only if the organization intends to use email verification. Save the user.

## 2. Copy the Auth user ID
In Authentication → Users, open the new user and copy its UUID (User UID / ID).

## 3. Create the application profile
Open **SQL Editor → New query**. Paste the SQL below after replacing the UUID and display name. Run it.

```sql
-- Bootstrap the first HRM administrator profile after creating the auth user.
-- Run this in Supabase SQL Editor only AFTER creating that user in Authentication > Users.
-- Replace the UUID and display name with the exact Auth user ID and administrator name.
-- Run once; this does not create an Auth user or set/reset its password.

insert into public.user_profiles (id, full_name, role, is_active)
values (
  'REPLACE-WITH-AUTH-USER-UUID'::uuid,
  'HRM Administrator',
  'SUPER_ADMIN',
  true
)
on conflict (id) do update
set full_name = excluded.full_name,
    role = 'SUPER_ADMIN',
    is_active = true;
```

This works with the current schema, where `user_profiles.id` references `auth.users.id` and the allowed role is `SUPER_ADMIN`.

## 4. Sign in
Open the deployed HRM website and sign in with the Auth email and password from step 1.

## Important
- Do not create an Auth user by inserting into `auth.users` manually.
- Do not place a Supabase service-role key in the browser, Vercel client variables, or GitHub repository.
- The current initial migration enables RLS on `user_profiles` but has no role-scoped policies yet. This means the website may authenticate successfully but still be unable to read its profile or HR data. Implement and test controlled RLS policies before using real employee/payroll information.
- Do not expose the temporary password in chat or commit it to GitHub.
