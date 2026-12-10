# GitHub Pages deployment — HRM Management System

## Hosting
This project is configured for a static Next.js export at:

https://nurfitrialn.github.io/hrm-management-system/

The application uses GitHub Pages for static hosting and Supabase for authentication and database services. GitHub Pages does not run Next.js server routes, middleware, API routes, or server-side rendering. The HRM login and module access checks therefore run in the browser through the Supabase public client. Database authorization must remain enforced by Supabase Row Level Security (RLS).

## 1. Add repository Actions secrets
Open the repository on GitHub, then:
Settings → Secrets and variables → Actions → New repository secret.

Create these two secrets:

- `NEXT_PUBLIC_SUPABASE_URL`: the Project URL from Supabase → Project Settings → API.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the publishable/anon key from Supabase → Project Settings → API.

Do not put a Supabase service-role key in a browser application or GitHub Pages build.

## 2. Enable GitHub Pages
Open:
Settings → Pages → Build and deployment → Source → GitHub Actions.

The workflow `.github/workflows/deploy-pages.yml` builds the static site and deploys the `out` directory. Every push to `main` triggers deployment.

## 3. Configure Supabase Auth URLs
In Supabase:
Authentication → URL Configuration.

Set Site URL to:

`https://nurfitrialn.github.io/hrm-management-system/`

Add this Redirect URL:

`https://nurfitrialn.github.io/hrm-management-system/auth/callback/**`

Save the changes. These URLs are required for email verification and password recovery.

## 4. Verify deployment
Open the repository's Actions tab. Wait for both the build and deployment jobs to finish successfully. Then visit:

https://nurfitrialn.github.io/hrm-management-system/

If the workflow fails, open the failed run and inspect the first failed step.

## Important security note
Client-side route checks only control navigation and are not a security boundary. Every table used by HRM must have correct Supabase RLS policies for each role. Never expose a service-role key, SMTP password, or other private secret in frontend environment variables.
