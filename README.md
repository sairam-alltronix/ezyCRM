# EzyCRM

EzyCRM is a multi-tenant customer operations platform with a React/TypeScript frontend, a FastAPI backend, and MongoDB persistence. Each company workspace can configure its own company name for workspace screens and customer documents. The platform includes lead and contact management, projects, quotations, customer proforma invoices, OEM purchase orders, deliveries, follow-up reminders, and company settings.

## Requirements

- Python 3.11 or newer
- Node.js 20 or newer and npm
- MongoDB Community Server running locally, or another MongoDB URL

## Configure the backend

Copy `backend/.env.example` to `backend/.env` and set `MONGO_URL` and `DB_NAME`. The backend creates its indexes at startup. The demo seed is optional and is never run automatically.

On Windows PowerShell:

```powershell
cd backend
py -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8001 --reload
```

The API docs are available at `http://127.0.0.1:8001/docs`.

## Run the frontend

In a second PowerShell window:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` calls to the backend on port 8001, so browser requests use the same origin during development.

## Login and user access

On first open, the CRM asks you to create the first administrator. Use a unique email and a password of at least 12 characters. After that, sign in through the login screen. Administrators can add, edit, disable, delete, and reset accounts from **User management**. Staff accounts can use CRM features but cannot manage accounts. Passwords are stored as bcrypt hashes; browser sessions use revocable, `HttpOnly` cookies. CRM API routes require an active account.

For any internet-accessible deployment, use HTTPS and set `APP_ENV=production` and `COOKIE_SECURE=true`. Set `CORS_ORIGINS` to the exact browser origin(s); the backend refuses wildcard origins and refuses production startup without secure cookies and explicit origins. Keep the environment file and backups private. Disabling the last active administrator is blocked.

For a production deployment, serve `frontend/dist` from a web server and proxy `/api` to FastAPI on the same origin. Set `CORS_ORIGINS` in `backend/.env` to the exact frontend origins if the frontend and API are served separately.

## Isolated production test deployment

Use a staging hostname and a **separate MongoDB database** for production testing. Do not point a test deployment at the live CRM database. Configure its own `MONGO_URL`, `DB_NAME`, SMTP credentials, and exact `CORS_ORIGINS`; set `APP_ENV=production` and `COOKIE_SECURE=true`. Terminate HTTPS at a trusted reverse proxy and keep FastAPI bound to a private interface. Build the frontend with `npm run build`, serve `frontend/dist`, and proxy `/api` to the backend. The unauthenticated `/healthz` readiness endpoint returns success only when MongoDB responds to a ping.

Settings can export and restore a versioned JSON data backup, including attachments. Restore validates the file and record counts first; an administrator must type the confirmation phrase before current CRM records, settings, counters, and audit history are replaced. It preserves the current user accounts and sessions, because portable exports intentionally omit password hashes. To verify recovery safely, restore into a **different test database**. For a complete environment recovery copy, including user credentials, sessions, and MongoDB metadata, use MongoDB Database Tools and keep the dump private:

```powershell
mongodump --uri "<MONGO_URL>" --db "<DB_NAME>" --out ".\backup"
mongorestore --uri "<MONGO_URL>" --nsFrom "<DB_NAME>.*" --nsTo "<RESTORE_TEST_DB>.*" ".\backup\<DB_NAME>"
```

Replace the placeholders locally. Use a new name for `RESTORE_TEST_DB` so the restore check cannot overwrite the source database. Never commit connection strings or backup files.

## Email configuration

The application does not use Emergent services. Email delivery uses SMTP and is optional. To enable delivery notifications and reminder digests, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM_ADDRESS`, and, when required, `SMTP_USERNAME` and `SMTP_PASSWORD`. Set `SMTP_USE_SSL=true` for implicit TLS, or leave it false for STARTTLS. `EMAIL_FROM_NAME` and `EMAIL_REPLY_TO` are optional. Administrators can set the reminder digest recipient in **Settings**; `NOTIFY_EMAIL` remains an optional server-side fallback for installations that have not saved a recipient in Settings. Until SMTP is configured, email endpoints return HTTP 503 with a configuration message while the rest of the CRM remains available.

## Google Calendar reminder notifications

Reminders can sync to each employee's own Google Calendar. The CRM creates a 15-minute calendar event at the reminder's selected time and requests a mobile popup 10 minutes before it. Set `APP_TZ=Asia/Kolkata` (or the IANA timezone used by your team) so reminder times and calendar events agree.

To enable the connection:

1. In Google Cloud Console, create/select a project, enable the Google Calendar API, configure the OAuth consent screen, and create a **Web application** OAuth client. During testing, add each employee's Google account as a test user.
2. Add the exact callback URL `https://<your-crm-domain>/api/calendar/google/callback` to the OAuth client's authorized redirect URIs. For local development, use a localhost callback URL and configure the same URL in `GOOGLE_REDIRECT_URI`.
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and the matching `GOOGLE_REDIRECT_URI` in `backend/.env`. Generate `GOOGLE_TOKEN_ENCRYPTION_KEY` with the Python command in `backend/.env.example`. Keep this key private and stable; changing it requires employees to reconnect.
4. Restart the backend. Each employee opens **Reminders → Connect Google Calendar** and authorizes EzyCRM. Open reminders assigned to that CRM user are synced too. Older reminders are assigned to their workspace owner because the previous CRM version did not record which employee created them.
5. On each phone, sign in to Google Calendar with the connected account, enable Calendar notifications, and set a notification sound/vibration. Google Calendar notification preferences are personal to the account/device.

The app requests the `calendar.events` OAuth scope. Disconnecting removes CRM-created events where possible and deletes the CRM's stored refresh token. Calendar sync failures do not block saving a reminder; they appear on the reminder for follow-up. OAuth tokens are encrypted in MongoDB and excluded from portable backups, so reconnect accounts after restoring one.

## Optional AI assistant

EzyCRM’s CRM recommendations, reminders, analytics, and pricing calculations continue to work without an AI provider. Provider-powered assistance is optional and is managed from **Settings → AI assistance** by a Director. The Director can leave AI off, configure one company OpenAI key and select employee accounts that may use it, or enable personal-key mode so each employee may save their own key. The AI copilot is read-only and sends a limited, role-scoped CRM snapshot to OpenAI only when that user submits a request.

Company and personal API keys are encrypted in MongoDB with the server-side `APP_CONFIG_ENCRYPTION_KEY`; they are never returned to the browser. Before enabling key storage, configure a valid Fernet key as described in `backend/.env.example` and keep it backed up securely. Losing or changing this key prevents decryption of saved provider secrets. Personal API keys are private to their account; in company-key mode the Director controls who can use the shared key. Director-configured rolling daily request limits cap usage per employee and, for a shared company key, across the workspace. Provider usage may incur charges on the account that owns the selected key. Disable provider AI from the same Settings panel at any time; built-in CRM intelligence remains available.

## Tests and checks

```powershell
cd frontend
npm run build

cd ..\backend
.\venv\Scripts\python.exe -m pytest
```

Backend tests cover the protected backup export and MongoDB readiness endpoint using mocked database connections. The frontend Playwright workspace still has no end-to-end specs, so the full customer-to-delivery workflow needs a manual staging smoke test.
