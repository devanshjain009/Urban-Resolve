# Municipal setup and pilot guide

## Home city and GPS

Use **Register → Use my location** over HTTPS or localhost. The browser asks for location permission on demand. Review the suggestion and select **Use [city]**, or enter a different home city when travelling. Your selection sets your city feed. The lookup is optional and does not verify residence.

The browser sends one coordinate pair in GeoJSON order, longitude first, to `POST /api/public/cities/detect`. The server performs the lookup locally and returns the suggested city and any available district, state and ward. The application does not save sign-up coordinates or use them as the location of a later complaint. Keep request bodies out of infrastructure logs.

- **Manual entry** works with or without a boundary edition. Type a name to see suggestions from the [local GeoNames extract](server/data/README.md) and imported municipalities. You can enter a city missing from the suggestions. Case and extra spaces are normalized. Use a distinct label for same-named towns because unmapped feeds use the city name as their key.
- **GPS suggestions** use an imported polygon when one area matches. Outside coverage the closest included place within 10 km can be suggested, with an approximate label. Overlapping areas return no suggestion. A nearby place centre cannot override a known municipal border.
- **Incident pins** for mapped cities must match the registered Urban Local Body (ULB). The matching ward governs dispatch. Unmapped cities accept self-declared locations outside known boundaries. They cannot claim a point inside another mapped city. The city name alone cannot verify a pin outside coverage.

## Chennai pilot

Configure a dedicated development database as described in the [README](README.md). In the server directory, use Node 24 and a new file and edition name.

```sh
node scripts/fetchChennai.js chennai.geojson
node scripts/importBoundaries.js chennai-v1 chennai.geojson
```

The downloader checks for 200 unique wards from the [Greater Chennai Corporation boundary layer](https://gisgcc.chennaicorporation.gov.in/server/rest/services/GCCPublic/GCC_AdminBoundary/MapServer/4). Confirm the current operational boundaries with the municipality before deployment. Check the imported coverage, then set `BOUNDARY_SET=chennai-v1` in the server environment and restart the server. A test point at latitude 13.0827 and longitude 80.2707 mapped to ward 058 in the tested edition.

For multiple municipalities, combine the supported areas into one GeoJSON FeatureCollection before importing. Use WGS84 Polygon or MultiPolygon features with string properties `city`, `ulb`, `ward`, `district` and `state`. Preserve leading zeros. Choose unique city labels and verify local codes against the [Local Government Directory](https://www.data.gov.in/resource/local-government-directory-lgd-local-bodies). Use non-overlapping operational wards or a city polygon where no wards are available. Avoid stacking whole-city shapes on top of wards.

Before activating an edition on an existing database, reconcile city labels, old staff assignments and report keys. Switching from manual keys to ULB keys does not migrate old reports. Previously private reports should remain private.

## Officer setup and escalation

From a trusted operator shell in the server directory, supply a unique strong password via the temporary environment variable `URBAN_ADMIN_PASSWORD`. Run `node scripts/createAdmin.js Chennai manager@example.invalid "Municipal Manager"` with the correct details, then clear the variable. Verify the email at first sign-in. Scan the QR code in an authenticator app and enter its six-digit code. Each code can be used once. If you sign in again immediately, wait for the next code.

Open **Officers** and invite an employee using their official email. Verify their appointment independently before assigning a department and post. A blank ward gives citywide responsibility within that department and level. A ward code requires imported ward boundaries. The recipient follows the single-use link within 24 hours, sets a password and enrols their own authenticator. To replace a pending invitation, the same administrator can submit it again after 60 seconds. If enrolment was interrupted after setting the password, sign in again to verify the inbox and restart setup.

The **Audit log** tab shows sign-ins, failed attempts, invitations, roster activation, complaint actions and escalations. An officer's current assignment, level, city, department and any ward restriction apply to lists, detail views, status updates and evidence downloads. The final executive handles escalated cases across departments.

For a lost authenticator, a trusted operator must first confirm the employee's identity and appointment through an independent municipal channel. In the server directory, run `node scripts/resetAuthenticator.js officer@example.invalid Chennai CASE-123` with the approved recovery reference and correct email and city. This revokes API sessions and requires password, inbox verification and new enrolment. Existing socket connections end on disconnect or expiry. A flagged audit event records the recovery reference.

The default example windows are 24 hours for water and sanitation, 48 for lighting and grievance triage, and 72 for roads and parks. Senior reviews default to 24 hours. The scheduler runs every 15 minutes while the server is awake. A vacancy can skip a level. If no eligible senior is available, the system flags the case and retries. The executive is the final level.

The [Surat complaint workflow](https://www.suratmunicipal.gov.in/OnlineServices/Content/help/SMCComplaintMgtSystemWorkflow.pdf?ver=3924) informed this design. Check each local charter for responsible posts and deadlines. Example configuration for a council using a Chief Officer follows.

```json
{"example town":{"head":"Chief Officer","reviewHours":24,"services":{"Roads":{"hours":48,"posts":["Junior Engineer","Assistant Engineer","Municipal Engineer"]}}}}
```

Set `MUNICIPAL_POLICIES` to the JSON with the lowercase municipal label. Restart before creating the roster. Existing account titles and report deadlines do not change automatically.

## AI experiments

Compare multilingual duplicate detection against the current text and distance search. Measure recall among the first five results and false matches on unrelated nearby issues. Use only authorized, anonymized examples. For an overdue prediction pilot, split cases by filing date and exclude information recorded after prediction time. Keep assignments and escalation deadlines under the configured policy.
