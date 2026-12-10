# Initial administrator provisioning

The HRM app uses Supabase Auth and the `public.user_profiles` table.
Roles are privileged application data and must never be self-selected in a public sign-up form.

## Recommended first-user setup

1. In Supabase Dashboard, open Authentication → Users and create/invite the first administrator.
2. Copy that user's Auth UID.
3. In SQL Editor, run the following statement after replacing the UID and name:

```sql
insert into public.user_profiles (id, full_name, role, is_active)
values ('PASTE_AUTH_USER_UUID_HERE', 'Administrator', 'SUPER_ADMIN', true);
```

4. Sign in at `/login` using that invited user's credentials.

The first administrator should provision HRD and other users through a trusted administrative process. Do not expose the Supabase service-role key in browser code or commit it to GitHub.

## Environment

Set these variables in the local environment or hosting provider:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Use the project's public/anon key only. The service-role key must remain server-side and is not required by the browser authentication client.
