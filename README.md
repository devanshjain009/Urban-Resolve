# Urban Resolve

Urban Resolve helps residents report civic problems and follow repairs. It runs a React client, an Express API and Socket.IO on one origin, backed by MongoDB.

## What people can do

- Residents can place a pin, use device location or enter coordinates, attach a photo, support a nearby report, and confirm a repair or request more work.
- Contractors submit a certificate and wait for approval. Approved builders and staff see their assignments and can mark work complete.
- Administrators review builders, assign work by city, update reports and export filtered CSV data. Admin accounts are provisioned separately by the database operator. There is no public admin sign-up.
- The public dashboard shows aggregate counts and the ten latest categories, cities, dates and statuses. It does not publish names, complaint text, photos or street addresses. Public map coordinates are rounded to two decimals. Completed and resolved work both contribute to the resolution metrics. Missing timing data displays as a dash.

## Local development

Use Node 24, npm and a local MongoDB instance. Install both dependency trees from the repository root.

```sh
npm ci --prefix server
npm ci --prefix client
```

Create an ignored `server/.env` with `MONGODB_URI` and a strong, random `JWT_SECRET`. Use a dedicated development database. Optional `GEMINI_API_KEY` enables photo suggestions when a resident opts in. Without that key, the form runs manually. No external email service is configured.

Run the following commands in separate terminals.

```sh
cd server && npm run dev
```

```sh
cd client && npm run dev
```

Open http://localhost:5173. The Vite proxy forwards the API, downloads and sockets to port 5000. Set `APP_ORIGIN` on the server if you use a different client origin.

## Checks

Run a disposable local MongoDB on port 27137 for the integration tests. The suite creates a unique database on loopback and drops only that test database at the end.

```sh
npm test --prefix server
npm run lint --prefix client
npm run build --prefix client
npm audit --prefix server
npm audit --prefix client
```

The suite covers empty data, account registration and approval, role restrictions, complaint handling, duplicate support, CSV export, SLA escalation, authenticated sockets and attachment privacy.

## Render

Use one Node web service with the repository root as its working directory. Set the database URI and signing key in the service environment. Render provides the public origin and port. Use HTTPS and keep secrets out of client builds.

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

- Existing browser users must sign in again after the cookie migration. Review existing privileged accounts before opening registration to a wider audience.
- New photos and certificates use a private MongoDB collection. Each upload is limited to 3 MiB and shares the database storage quota. File signatures are checked but there is no malware scanner. Old files from an ephemeral filesystem are not migrated automatically.
- Status notifications are in-app. The scheduled overdue check runs every 15 minutes while the server is awake. Free hosting can pause this job.
- External map tiles require network access. Use manual coordinates or device location if tiles are unavailable.
