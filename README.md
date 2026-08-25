# Urban-Resolve

**Urban-Resolve** is a full-stack civic complaint management platform that enables citizens to report, track, and upvote urban infrastructure issues, while giving administrators and verified contractors (Builders) the tools to manage, assign, and resolve those complaints efficiently.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
  - [Frontend](#frontend)
  - [Backend](#backend)
  - [Database](#database)
  - [Real-Time Communication](#real-time-communication)
  - [AI Integration](#ai-integration)
  - [File Handling](#file-handling)
  - [Scheduled Jobs & SLA Monitoring](#scheduled-jobs--sla-monitoring)
  - [Authentication & Security](#authentication--security)
  - [Developer Tools](#developer-tools)
- [Architecture Overview](#architecture-overview)
- [Data Models](#data-models)
- [API Endpoints](#api-endpoints)
- [Role System](#role-system)
- [Builder Registration & Approval Flow](#builder-registration--approval-flow)
- [Complaint Lifecycle](#complaint-lifecycle)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Project Structure](#project-structure)

---

## Features

- **Citizen Portal** — Register, log in, submit geo-tagged complaints with photo attachments, upvote existing complaints, and track real-time status updates.
- **Duplicate Complaint Detection** — When filing a complaint at a location where one already exists, users are shown the existing report and offered the option to upvote it or register a new one.
- **Admin Dashboard** — Full complaint management with multi-filter support (status, priority, type, city), geospatial heatmap, analytics charts, CSV export, and city-scoped Builder assignment.
- **Builder (Contractor) System** — Builders register with company details, years of experience, service categories, and an uploaded certificate. Admin must approve before they can log in or be assigned to complaints.
- **SLA Monitoring** — Automated background cron job that detects overdue complaints and escalates them with email notifications.
- **Real-Time Notifications** — Socket.IO pushes live updates to connected clients when complaints change status or get assigned.
- **AI-Powered Insights** — Google Gemini API integration for intelligent complaint categorisation and resolution suggestions.
- **Geospatial Heatmaps** — MongoDB `2dsphere` indexes power location-aware queries and a visual complaint density heatmap.

---

## Tech Stack

### Frontend

| Technology | Version | Purpose |
|---|---|---|
| **React** | 19.x | Component-based UI framework with concurrent rendering |
| **Vite** | 6.x | Next-generation build tool with instant HMR |
| **React Router DOM** | 7.x | Client-side routing and navigation |
| **Tailwind CSS** | 4.x | Utility-first CSS framework (Oxide/Rust engine) |
| **Recharts** | 3.x | Declarative charting library for analytics dashboards |
| **Axios** | 1.x | HTTP client with interceptors for API communication |
| **Socket.IO Client** | 4.x | WebSocket client for real-time UI updates |
| **jsonwebtoken** | 9.x | Client-side JWT decoding for auth state |

**React 19** brings concurrent rendering by default, improving perceived responsiveness for data-heavy views. **Vite 6** replaces webpack with ES module-native bundling for sub-100ms HMR. **Tailwind CSS v4** uses the new Oxide engine compiled in Rust, providing dramatically faster utility generation and a CSS-first configuration approach without a `tailwind.config.js`.

---

### Backend

| Technology | Version | Purpose |
|---|---|---|
| **Node.js** | LTS | JavaScript runtime environment |
| **Express.js** | 4.x | Minimal, unopinionated HTTP server framework |
| **Morgan** | 1.x | HTTP request/response logging middleware |
| **CORS** | 2.x | Cross-Origin Resource Sharing header management |
| **express-session** | 1.x | Server-side session state management |
| **Multer** | 1.x | `multipart/form-data` parsing for file uploads |
| **json2csv** | 5.x | Converts MongoDB documents to CSV for data export |
| **node-cron** | 3.x | Cron-style task scheduler for SLA monitoring |
| **Nodemailer** | 7.x | Transactional email (escalation alerts, Builder approvals) |

The Express server follows a **layered architecture**: `routes/ → controller/ → models/ → services/`. The Socket.IO server instance (`io`) is injected into `req` via a global middleware, making it available in all route handlers without tight coupling to the socket module.

---

### Database

| Technology | Version | Purpose |
|---|---|---|
| **MongoDB** | Latest | NoSQL document database |
| **Mongoose** | 7.x | ODM with schema validation, lifecycle hooks, and virtuals |

**Why MongoDB?**

- Complaints are naturally document-shaped with nested sub-documents (location object, embedded `statusHistory[]` and `assignmentHistory[]` arrays) — no foreign-key joins needed.
- **`2dsphere` geospatial index** on `location.coordinates` enables `$near` and `$geoWithin` queries, powering the heatmap and proximity-based duplicate detection.
- A **compound index** on `{ status, priority, type, "location.city" }` optimises the most frequent admin filter queries to near-constant time.
- A schema-level **`pre("save")` hook** automatically computes `dueAt` from `slaHours` at insert time, guaranteeing SLA deadlines are always set without application-layer logic.

**Collections:**

| Collection | Description |
|---|---|
| `users` | Citizens, Builders, and Admins with role-specific fields |
| `complaints` | Core complaint documents with embedded audit history |
| `notifications` | Per-user notification documents pushed via Socket.IO |

---

### Real-Time Communication

| Technology | Version | Purpose |
|---|---|---|
| **Socket.IO** | 4.x | Bidirectional event-based WebSocket communication |

The server creates an `http.Server` wrapping Express and passes it to `initSocket()`. Clients join personal **rooms** keyed by their MongoDB `_id` on connection. When a complaint status changes or a Builder is assigned, the controller calls `socket.to(room).emit(event, data)` — delivering targeted updates only to the relevant user, eliminating polling entirely.

---

### AI Integration

| Technology | Purpose |
|---|---|
| **Google Gemini API** (`@google/generative-ai`) | AI-assisted complaint analysis, smart categorisation, and resolution suggestion generation |

The Gemini integration lives in `server/services/geminiService.js` and is called from complaint controllers as needed. Keeping it in a dedicated service layer means the AI provider can be swapped (e.g., to OpenAI) without touching route or model code.

---

### File Handling

| Technology | Purpose |
|---|---|
| **Multer** | Parses `multipart/form-data` requests, writes files to `server/uploads/` |
| **Express static** | Serves `uploads/` at `/uploads/*` so clients can render images and documents directly |

Both Builder registration certificate documents and complaint photo attachments flow through Multer middleware, with per-route destination and filename configuration.

---

### Scheduled Jobs & SLA Monitoring

| Technology | Purpose |
|---|---|
| **node-cron** | Triggers the SLA monitor on a configurable cron schedule |
| **Nodemailer** | Sends escalation alert emails when SLA deadlines are breached |

`server/jobs/slaMonitor.js` performs a MongoDB query for complaints where `dueAt < now` and status is still `OPEN` or `IN_PROGRESS`. For each match it sets `status: ESCALATED`, increments `escalationLevel`, appends a `statusHistory` entry, and fires an email alert to admins. The job registers itself with `node-cron` during server startup via `scheduleSlaMonitoring()`.

---

### Authentication & Security

| Technology | Purpose |
|---|---|
| **bcryptjs** | Salted password hashing (salt rounds: 10) before persisting in MongoDB |
| **jsonwebtoken** | Stateless HS256-signed JWT tokens, 24-hour expiry |
| **express-session** | Server-side session store for supplementary state |
| **dotenv** | `.env` file injection into `process.env` at startup |

**JWT Payload fields:** `id`, `email`, `role`, `city`, `profession`, `companyName`, `approvalStatus`.

Auth middleware on protected routes verifies the token signature with `JWT_SECRET`, decodes the payload, and attaches it to `req.user`. Role-based guards (`isAdmin`, `isBuilder`) are composed as middleware on individual routes. Builder tokens additionally carry `approvalStatus` — requests from `PENDING` or `REJECTED` Builders are rejected with `403 Forbidden` even if the token is cryptographically valid.

---

### Developer Tools

| Technology | Purpose |
|---|---|
| **Vite** | Frontend dev server with instant HMR and native ES module bundling |
| **Nodemon** | Backend auto-restart on source file changes |
| **ESLint** | JavaScript/JSX linting with `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh` |

---

## Architecture Overview

```
┌────────────────────────────────────────────┐
│               React (Vite)                 │
│  React Router DOM  │  Axios  │  Socket.IO  │
│  Recharts          │  Tailwind CSS v4       │
└──────────────────┬─────────────────────────┘
                   │  HTTP REST + WebSocket
┌──────────────────▼─────────────────────────┐
│            Express.js Server               │
│                                            │
│  Routes      → Controllers → Models        │
│  /api/auth        auth.js                  │
│  /api/complaints  complaint.js             │
│  /api/users       user.js                  │
│  /api/staff       staff.js                 │
│  /api/public      publicRoutes.js          │
│  /api/notif.      notifications.js         │
│                                            │
│  Services                                  │
│  geminiService.js  (Google Gemini AI)      │
│  notificationService.js                    │
│                                            │
│  Jobs                                      │
│  slaMonitor.js  (node-cron)                │
│                                            │
│  Socket.IO  (real-time event bus)          │
└──────────────────┬─────────────────────────┘
                   │  Mongoose ODM
┌──────────────────▼─────────────────────────┐
│                MongoDB                      │
│  users, complaints, notifications           │
│  Indexes: 2dsphere, compound                │
└─────────────────────────────────────────────┘
```

---

## Data Models

### User

| Field | Type | Notes |
|---|---|---|
| `fullName` | String | Required |
| `email` | String | Unique, lowercase |
| `password` | String | bcrypt hashed (never returned in API) |
| `city` | String | Drives city-scoped assignment |
| `role` | Enum | `User`, `Builder`, `Admin` |
| `approvalStatus` | Enum | `PENDING`, `APPROVED`, `REJECTED` — Builder only |
| `companyName` | String | Builder only |
| `certificate` | String | File path to uploaded certificate — Builder only |
| `experienceYears` | Number | Builder only |
| `categories` | [String] | Service categories offered — Builder only |
| `contactPhone` | String | Builder only |
| `profession` | String | Optional citizen profession |

### Complaint

| Field | Type | Notes |
|---|---|---|
| `title` | String | Required |
| `description` | String | Required |
| `type` | Enum | 30+ civic categories (Road Damage, Water Leakage, etc.) |
| `priority` | Enum | `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` |
| `status` | Enum | `OPEN`, `IN_PROGRESS`, `RESOLVED`, `COMPLETED`, `ESCALATED` |
| `location.coordinates` | GeoJSON Point | `2dsphere` indexed for geo queries |
| `location.city` | String | Required — drives Builder assignment scoping |
| `assignedTo` | ObjectId → User | Current assignee |
| `assignmentHistory[]` | Embedded docs | Full assignment audit trail |
| `statusHistory[]` | Embedded docs | Full status change audit trail |
| `slaHours` | Number | Default 48 hours |
| `dueAt` | Date | Auto-computed by `pre("save")` hook |
| `supporters[]` | [ObjectId] | Users who upvoted the complaint |
| `escalationLevel` | Number | Incremented on each SLA breach |
| `citizenFeedback` | Embedded | Rating and comments after resolution |

---

## API Endpoints

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register a new citizen account |
| POST | `/api/auth/register-builder` | Public | Submit Builder registration (pending admin approval) |
| POST | `/api/auth/login` | Public | Authenticate and receive JWT |
| GET | `/api/complaints` | Auth | List complaints with filters (status, priority, type, city, page) |
| POST | `/api/complaints` | Auth | File a new complaint |
| PATCH | `/api/complaints/:id/status` | Admin/Builder | Update complaint status |
| PATCH | `/api/complaints/:id/assign` | Admin | Assign complaint to a Builder |
| POST | `/api/complaints/:id/support` | Auth | Upvote an existing complaint |
| GET | `/api/complaints/stats` | Admin | Aggregated statistics |
| GET | `/api/complaints/export` | Admin | Export complaints as CSV |
| GET | `/api/complaints/heatmap` | Auth | GeoJSON points for heatmap rendering |
| GET | `/api/staff` | Admin | List approved Builders (city-filtered) |
| GET | `/api/staff/pending` | Admin | List Builder applications awaiting approval |
| PATCH | `/api/staff/:id/approve` | Admin | Approve a pending Builder |
| PATCH | `/api/staff/:id/reject` | Admin | Reject a Builder application |
| GET | `/api/notifications` | Auth | Retrieve user notifications |
| GET | `/api/public/complaints` | Public | Read-only public complaint feed |

---

## Role System

| Role | Capabilities |
|---|---|
| **User (Citizen)** | Register, submit complaints, upvote existing reports, track own complaint status in real time |
| **Builder (Contractor)** | View complaints assigned to them, update status, mark as resolved — requires Admin approval to activate |
| **Admin** | Full access: manage all complaints, approve/reject Builders, assign Builders by city, export data, view analytics and heatmap |

---

## Builder Registration & Approval Flow

1. Builder submits registration via the dedicated Builder Registration form with: company name, certificate document upload, years of experience, service categories, contact phone, and city.
2. Account is created in MongoDB with `role: "Builder"` and `approvalStatus: "PENDING"`.
3. Admin reviews pending applications in the Admin Dashboard under the **Pending Builders** tab.
4. Admin clicks **Approve** or **Reject** — `approvalStatus` is updated in MongoDB and Nodemailer sends an email notification to the Builder.
5. Approved Builders can log in and appear in the city-scoped assignment dropdown on complaints that match their city.

---

## Complaint Lifecycle

```
[OPEN] ──► [IN_PROGRESS] ──► [RESOLVED] ──► [COMPLETED]
               │
               ▼  (SLA breach detected by node-cron)
          [ESCALATED]
```

Every status transition appends an entry to `statusHistory[]` with the timestamp and the actor's user ID, providing a complete immutable audit trail stored within the complaint document itself.

---

## Getting Started

### Prerequisites

- Node.js >= 18.x
- MongoDB (local instance or MongoDB Atlas)
- npm >= 9.x

### Installation

```bash
# Clone the repository
git clone https://github.com/devanshjain009/Urban-Resolve.git
cd Urban-Resolve

# Install server dependencies
cd server
npm install

# Install client dependencies
cd ../client
npm install
```

### Running Locally

```bash
# Terminal 1 — Backend (port 5000)
cd server
npm run dev

# Terminal 2 — Frontend (port 5173)
cd client
npm run dev
```

Open `http://localhost:5173` in your browser.

### Admin Login

The admin account is seeded via `server/seed.js`. Run it once:

```bash
cd server
node seed.js
```

Default admin credentials are configured inside `seed.js`.

---

## Environment Variables

### `server/.env`

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/UrbanResolve
JWT_SECRET=your_super_secret_jwt_key
GEMINI_API_KEY=your_google_gemini_api_key
EMAIL_HOST=smtp.example.com
EMAIL_PORT=587
EMAIL_USER=your@email.com
EMAIL_PASS=yourpassword
```

### `client/.env`

```env
VITE_API_BASE_URL=http://localhost:5000
```

---

## Project Structure

```
Urban-Resolve/
├── client/                        # React + Vite SPA
│   ├── index.html
│   ├── vite.config.js
│   └── src/
│       ├── api/                   # Axios API service layer (apiService.js)
│       ├── components/
│       │   ├── complaints/        # ComplaintTable, ComplaintCard
│       │   ├── dashboard/         # DashboardFilters, stat charts
│       │   └── layout/            # Layout wrapper, Navbar
│       ├── context/               # React Context (UserContext)
│       ├── hooks/                 # Custom React hooks
│       ├── pages/
│       │   ├── LoginPage.jsx
│       │   ├── RegisterPage.jsx   # Citizen + Builder registration
│       │   ├── HomePage.jsx
│       │   ├── ComplaintForm.jsx
│       │   └── dashboard/
│       │       └── AdminDashboard.jsx
│       ├── MapComponent.jsx       # Leaflet map for complaint locations
│       └── MapPicker.jsx          # Interactive location picker
│
└── server/                        # Node.js + Express API
    ├── server.js                  # Entry point — Express + Socket.IO init
    ├── socket.js                  # Socket.IO server initialisation
    ├── seed.js                    # Database seeder (admin account)
    ├── auth/                      # JWT verification middleware
    ├── controller/
    │   ├── complaint.js           # Complaint CRUD, filtering, SLA, assignment
    │   └── user.js                # User/Builder CRUD and approval
    ├── jobs/
    │   └── slaMonitor.js          # node-cron SLA breach detection & escalation
    ├── middleware/                # Role guards and request validators
    ├── models/
    │   ├── Complaint.js           # Complaint schema with geospatial indexes
    │   ├── user.model.js          # User/Builder schema with JWT method
    │   └── notification.model.js
    ├── routes/                    # Express Router definitions
    ├── services/
    │   ├── geminiService.js       # Google Gemini AI integration
    │   └── notificationService.js
    └── utils/                     # Utility scripts
```

---

## License

MIT
