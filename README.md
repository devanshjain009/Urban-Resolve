# Urban Resolve

Urban Resolve helps residents report civic problems and follow repairs. It runs a React client, an Express API and Socket.IO on one origin, backed by MongoDB.

## Local demo administrator

Open [Sign in](http://localhost:5173/login) and use **admin@gmail.com** with password **DemoAdmin123!**. This is an Indore demo account. Open **Officers** to invite an employee. Invitations use your configured mail service.

Run `node scripts/seedDemo.js` from `server` once on a fresh local database. This account skips email verification and authenticator setup only in development with the default localhost origin and urban_resolve_dev database. Keep the demo local and use sample data only. Never reuse this password.

## What people can do

- Residents choose Private (default) or Public when submitting. The city feed lets signed-in residents upvote and comment on local public reports. My reports shows the officer, original deadline, next review and history. Residents can confirm completed work or reopen it.
- Municipal administrators provision officers by service, level and optional ward. Officers see assigned cases. Missed deadlines move responsibility up the roster and generate in-app notifications.
- The anonymous transparency page combines public statistics and coarse public map points across municipalities. It omits reporter identity, text, photos and addresses.
- See [Municipal setup and pilot guide](MUNICIPAL.md) for Chennai's ward importer, officer provisioning, service windows, research, operational limits and AI experiments.

## Local development

Use Node 24, npm and a local MongoDB instance. Install both dependency trees from the repository root.

```sh
npm ci --prefix server
npm ci --prefix client
```

Copy [server/.env.example](server/.env.example) to the ignored `server/.env` and set `MONGODB_URI` for a dedicated development database. Generate two distinct random keys with the command below, once for `JWT_SECRET` and once for `MFA_KEY`. Keep them stable across restarts. Optional `GEMINI_API_KEY` enables photo suggestions when a resident opts in. Without that key, the form runs manually. The local file mailbox works without SMTP credentials.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Run the following commands in separate terminals.

```sh
cd server && npm run dev
```

```sh
cd client && npm run dev
```

Open http://localhost:5173. The Vite proxy forwards the API, downloads and sockets to port 5000. Set `APP_ORIGIN` on the server if you use a different client origin.

## Authentication

- **Test locally** with `NODE_ENV=development` and `MAIL_MODE=file`. After requesting a code or invitation, open the latest matching text file in `server/.dev-mail/`. These private, git-ignored files are never returned by the API. Anyone with file access can read the mail. Keep this mode on a private development computer and remove old messages after testing. The example runs the API on loopback.
- **Send real email** with `MAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT` (587 with STARTTLS or 465 with TLS), `MAIL_FROM` and the credentials `SMTP_USER` and `SMTP_PASS` for your mail provider. Use a verified sender and a deployment that allows SMTP, or configure the Vercel relay below. Invitation links use `APP_ORIGIN`, falling back to the Render service URL.
- **Continue with Google** appears when `GOOGLE_CLIENT_ID` is set on the server. Create a [Google Identity Services web client](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Add each exact browser origin under Authorized JavaScript origins, including the development port. Restart the API. The server checks the ID token and browser nonce. New Gmail and Workspace users choose a home city. Other addresses use email verification. Google sign-in is for residents only. Existing password accounts stay separate and cannot be linked by email alone.
- **Registration and recovery** use single-use six-digit codes with five attempts and five minutes of validity. Resend after 60 seconds. The data store enforces expiration even before MongoDB removes old records. New passwords must be at least 12 characters, contain uppercase and lowercase letters, a number and a symbol, and fit in 72 bytes. Password reset for verified password accounts invalidates old sessions and preserves the authenticator requirement. Google-only users recover through Google.
- **Existing accounts** must sign in again. Unverified users need their existing password and inbox access to verify. Review accounts with inaccessible addresses manually through a trusted operator. The selected home city remains self-declared. Email confirmation cannot establish residency or guarantee one account per person.
- **Officers and administrators** must enrol an authenticator app. See [municipal setup](MUNICIPAL.md#officer-setup-and-escalation). Back up the MFA key securely. A different key cannot read enrolled secrets. Production and Render require a 32-byte base64 `MFA_KEY`. Development derives a fallback from `JWT_SECRET` if omitted.
- **Audit log** shows the latest 100 matching events, with 90-day retention. City admins see only their city. Legacy administrators with no city have platform access and need review before rollout. Flags include denied role checks, five login failures or three authenticator failures in 15 minutes, three exports in 15 minutes, ten votes or comments per minute by one account, and blocked escalations. Review flags before taking action. Ten failed authenticator checks in a rolling 15-minute period temporarily block more checks. API rate limits are per process. Use a shared limiter before scaling to multiple instances.

## Checks

Run a disposable local MongoDB on port 27137 for the integration tests. The suite creates a unique database on loopback and drops only that test database at the end.

```sh
npm test --prefix server
npm run lint --prefix client
npm run build --prefix client
npm audit --prefix server
npm audit --prefix client
```

The suite covers empty data, resident registration, private and local public feeds, municipal staffing, role restrictions, complaint handling, duplicate support, CSV export, SLA escalation, authenticated sockets and attachment privacy.

## Vercel frontend and Render API

The public site is [Urban Resolve](https://urban-resolve-lovat.vercel.app). The browser uses same-origin paths for the API, private downloads and Socket.IO polling. [Vercel rewrites](client/vercel.json) forward these requests to [Render](https://urban-resolve-rdzz.onrender.com/api/health). The host-only session cookie stays on the frontend domain. Users visiting an old page on Render are redirected to the same path on Vercel.

- **Vercel** uses the `client` root directory, Vite, Node 24 and the build command in `client/vercel.json`. The [Deploy frontend workflow](.github/workflows/frontend.yml) deploys pushes to `main` that change `client/` or `.vercelignore`. To redeploy manually, open Actions → Deploy frontend → Run workflow and select `main`. Keep the server folder excluded from uploads.
- **GitHub Actions** requires the repository secrets `URBAN_VERCEL_ORG_ID`, `URBAN_VERCEL_PROJECT_ID` and `URBAN_VERCEL_TOKEN`. Use the identifiers from the linked project's `.vercel/project.json` and a Vercel access token scoped to the `urban-resolve` project. Replace the token secret before it expires. Application secrets stay on the hosting services.
- **Render** uses the repository root, builds with `cd server && npm ci --omit=dev`, starts with `cd server && npm start` and checks `/api/health`. Set `NODE_ENV=production`, `APP_ORIGIN=https://urban-resolve-lovat.vercel.app`, `MONGODB_URI`, `JWT_SECRET` and a separate stable `MFA_KEY`. Keep database, signing and MFA credentials on Render. If Google sign-in is enabled, authorize the exact Vercel origin.
- **Email** uses a server-only [Vercel function](client/api/mail.js) because Render Free blocks standard SMTP ports. Set the same independently generated random `MAIL_RELAY_KEY` on Render and Vercel production. Store `SMTP_USER`, `SMTP_PASS` (Gmail app password) and `MAIL_FROM` as Vercel production secrets. Never prefix secrets with `VITE_`. Render signs each request. A signed check with a null message verifies SMTP without sending email.
- **Verification** should include opening `/login` and `/transparency` directly on Vercel, checking `/api/health` on both hosts, and confirming a direct Render page redirects to Vercel. Set the frontend URL only after the Vercel deployment is ready.

## Optional single-service Render setup

Use one Node web service with the repository root as its working directory. Leave `APP_ORIGIN` and `MAIL_RELAY_KEY` unset. Set `NODE_ENV=production`, the database URI, signing key, MFA key and SMTP settings in the service environment. Add the Google client ID to enable Google sign-in. Render provides the public origin and port. Use HTTPS and keep secrets out of client builds.

**Build command**

```sh
cd client && npm ci --include=dev && npm run build && cd ../server && npm ci --omit=dev
```

**Start command**

```sh
cd server && npm start
```

Check `/api/health`, then open `/transparency` directly to verify single-page routing. The application waits for MongoDB before listening. Do not retain old build-time source edits or the previous inline Node launcher.

## Operational limits

- Confirm SMTP delivery and review privileged accounts before rollout. An officer is eligible for new assignments only after verification and authenticator setup. Existing assignments remain in place.
- New photos use a private MongoDB collection. Each upload is limited to 3 MiB and shares the database storage quota. File signatures are checked but there is no malware scanner. Old files from an ephemeral filesystem are not migrated automatically.
- Status notifications are in-app. The scheduled overdue check runs every 15 minutes while the server is awake. Free hosting can pause this job.
- External map tiles require network access. Use manual coordinates or device location if tiles are unavailable.
