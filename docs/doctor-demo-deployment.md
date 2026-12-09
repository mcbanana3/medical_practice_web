# Doctor demo: Vercel frontend with the current database entries

This is a demo deployment, not the public patient launch. Keep indexing off and
use a separate cloud copy of the local database. Local development keeps its
existing database and credentials. The cloud database has its own credentials.

Recommended layout:

| Service | Host | Purpose |
| --- | --- | --- |
| Frontend | Vercel | Website, patient portal, staff/admin screens |
| API | Railway | Express application |
| Appointment worker | Railway | Expiration, appointment and staff emails |
| Account worker | Railway | Patient account emails |
| MySQL | Aiven | TLS-enabled copy of the current MySQL database |
| Email sandbox | Hosted SMTP test inbox | Capture demo messages without sending to patients |

Create accounts yourself and review provider billing before creating paid services.
Use a private Git repository. No provider credentials belong in Git or chat.

## 1. Create the online database

Create an Aiven MySQL service compatible with the local MySQL 8.4 database.
Create a dedicated empty database for this demo. Download its CA certificate and
save the host, port, database, user and password in the hosting dashboard.
The target must be empty: a SQL restore may replace tables with matching names.

## 2. Copy the current database

Pause local bookings and local email workers while taking the snapshot.
Run these commands from the repository root in PowerShell, with Docker running:

```powershell
docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump --user=root --single-transaction --no-tablespaces --set-gtid-purged=OFF --result-file=/tmp/doctor-demo.sql medical_booking_dev'
docker compose cp mysql:/tmp/doctor-demo.sql ./local-test-data/doctor-demo.sql
```

The file is ignored by Git. Do not upload it to Vercel or commit it. The dump
contains the application tables, including accounts, appointments, reviews,
availability, staff grants, audit records and schema migration records.

Use MySQL Workbench's Data Import / Restore option to import this self-contained
SQL file into the dedicated empty cloud database. Configure the connection with
SSL certificate verification using the downloaded provider CA. If using a MySQL
CLI instead, connect with `--ssl-mode=VERIFY_IDENTITY --ssl-ca=...` and use the
interactive `source` command; do not put a password on the command line.

Preserve the exact current `DATA_ENCRYPTION_KEY` and `HMAC_KEY` from the local
server environment in all three cloud services. Replacing these keys makes
encrypted records or hashed lookup identities unreadable. Existing account
password hashes are included in the dump, so those passwords continue working.
Sign in again on the demo domain; browser cookies are not transferred.

## 3. Configure hosted demo email

Railway disables outbound SMTP on Free, Trial and Hobby plans. Use the included
Mailtrap Sandbox HTTPS transport on these plans, not an SMTP connection:

```text
MAIL_PROVIDER=mailtrap-sandbox
MAILTRAP_API_TOKEN=<sandbox API token, entered only in Railway>
MAILTRAP_INBOX_ID=<numeric sandbox ID>
```

Create a free Mailtrap Email Sandbox, select its API integration, and obtain the
token and sandbox ID. No SMTP_URL is required for this provider. Keep EMAIL_FROM,
ADMIN_NOTIFICATION_EMAIL and MESSAGE_ID_DOMAIN configured. Remove any old
EMAIL_ENABLED variable; delivery is no longer optional. Configure the provider
variables identically on the API and both workers. Messages appear in Mailtrap's
test inbox, not in the recipient's real email account. The free plan has quotas;
review the current plan and existing queued demo mail before starting workers.

References: [Railway outbound networking](https://docs.railway.com/networking/outbound-networking),
[Mailtrap Sandbox API](https://docs.mailtrap.io/api-docs/email-sandbox),
[Mailtrap free-plan limits](https://mailtrap.io/pricing/?tab=email-sandbox).

The following SMTP instructions apply only to a host/plan permitting SMTP:

The Mailpit running on your PC cannot be reached by a cloud worker. For the
online demo, use a hosted SMTP testing inbox and copy its SMTP connection details
into `SMTP_URL`. Choose an endpoint supporting authenticated STARTTLS or SMTPS
with a trusted certificate. Production mode requires verified TLS.

Keep all demo messages in the sandbox; do not connect real delivery yet. The
copied database may contain pending outbox jobs, and starting workers can process
them. Keep local Mailpit for local development.

If you specifically want hosted Mailpit, it must be deployed separately with
verified SMTP TLS and authenticated access to its web UI; do not expose a public
unauthenticated inbox or SMTP port.

## 4. Create the Vercel project and choose its stable demo URL

Import the private repository into Vercel. Root directory: repository root.
Framework: Vite. Build: `npm run build`. Output: `dist`. Node: 22.x.

Use the stable project URL for the demo rather than the real practice domain.
Save that exact HTTPS origin for `FRONTEND_ORIGIN` below. An initial frontend
deployment will not have working API calls until step 6.

Set frontend variables in Vercel:

| Variable | Value |
| --- | --- |
| `VITE_SITE_URL` | Stable HTTPS demo origin |
| `VITE_PUBLIC_INDEXING` | `false` |
| `VITE_API_BASE_URL` | Empty; the browser uses the Vercel `/api` proxy |
| `VITE_RECAPTCHA_SITE_KEY` | Real reCAPTCHA v2 checkbox site key allowed on the demo hostname |

Only public build variables belong here. Never add database passwords, SMTP
credentials, encryption keys or the CAPTCHA secret as `VITE_` variables.

## 5. Create the Railway services

Create three services from the same repository, using its **root** as the build
context. The included root Dockerfile installs only backend dependencies and
copies the required `server` and `shared` code. Do not set the root to `server`,
because imports also depend on `shared`.

| Service | Start command | Public domain |
| --- | --- | --- |
| API | `node src/index.mjs` | Yes, HTTPS; health check `/api/health` |
| Appointment worker | `node src/worker.mjs` | No |
| Account worker | `node src/auth/worker.mjs` | No |

Keep workers stopped until the database import and environment configuration are
complete. Configure runtime variables from your local `server/.env`,
`server/.env.auth` and `server/.env.staff` in each service's dashboard, with these
cloud-specific changes:

- `NODE_ENV=production`, `DEV_FIXTURES=false`.
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`: cloud database values.
- `DB_TLS=true`, `DB_CA_PEM`: complete CA certificate text including PEM markers.
  Leave `DB_CA_FILE` empty when using `DB_CA_PEM`.
- `DB_POOL_SIZE=5` initially; account for the total across API and both workers.
- `FRONTEND_ORIGIN`: exact stable Vercel demo origin, without a trailing path.
- `PORT`: use Railway's supplied value for the API; workers still need a valid
  value because configuration validates it, for example `3001`.
- `TRUST_PROXY_HOPS`: configure for the actual Railway/Vercel proxy chain and
  verify client-IP rate limiting after deployment; do not blindly trust arbitrary
  forwarded headers.
- `RECAPTCHA_ALLOWED_HOSTS`: the demo frontend hostname, without `https://`.
- `RECAPTCHA_SECRET`: matching real CAPTCHA secret, only in backend variables.
- `SMTP_URL`: hosted sandbox connection details with TLS.
- `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL`: valid non-`.test` addresses accepted
  by the sandbox. Messages must still be captured rather than delivered.
- `MESSAGE_ID_DOMAIN`: your valid domain, for example `harikathummalamd.com`.
- `STAFF_LOCAL_ENABLED=true` to retain staff/admin password login.

Keep other session, recovery, booking and clinic settings consistent with the
current application. Production requires `PRACTICE_CONFIG_VERIFIED`,
`MINIMUM_IDENTITY_FIELDS_APPROVED` and `PATIENT_RECOVERY_POLICY_APPROVED` to be
true; verify their corresponding configuration instead of disabling the guards.
Optional Google sign-in also requires its configured OAuth client to allow the
demo origin.

After importing the database, run `node scripts/migrate.mjs` once in the backend
environment. Do not run seed/generate scripts against the copied database.
Then start the API and both workers. If staff accounts already exist, use the
existing administrator's Team access screen to invite another account; do not
rerun the first-administrator bootstrap script.

## 6. Connect Vercel to the API

Once Railway provides the real public API origin, run locally:

```powershell
node scripts/configure-vercel.mjs https://YOUR-ACTUAL-API-HOST
```

Replace the argument with the actual host. This generates a demo `vercel.json`
with `/api` proxying, staff/admin/portal deep links, no-store API headers, and
noindex headers. Commit the generated configuration and redeploy Vercel.
Do not use this demo noindex configuration for the eventual public launch.

The proxy preserves a single browser origin for session cookies and CSRF checks.
Pointing the browser straight at a different provider domain can break the
existing SameSite=Lax login flow.

## 7. Verify before sharing with the doctor

- Open `/api/health` through the Vercel demo URL and confirm healthy JSON.
- Reload direct links to `/staff/login`, `/admin/login`, and `/portal/login`.
- Sign in with existing accounts and compare patient, review and appointment
  totals to the local snapshot. Check that encrypted details are readable.
- Make a synthetic appointment, approve/decline it, and confirm slot availability.
- Confirm registration and appointment messages arrive in the hosted inbox.
- Check review moderation, custom calendar ranges and availability settings.
- Confirm CAPTCHA works for the exact demo hostname and indexing stays disabled.

Hosting account creation, the cloud database restore, and publishing the services
are not performed by these files. They require your provider accounts and the
real hostnames. No local database entries have been changed by this setup.

References: [Vercel rewrites](https://vercel.com/docs/routing/rewrites),
[Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles),
[Aiven MySQL connections](https://aiven.io/docs/products/mysql/howto/connect-from-cli),
[Mailpit SMTP TLS](https://mailpit.axllent.org/docs/configuration/smtp-authentication/).
