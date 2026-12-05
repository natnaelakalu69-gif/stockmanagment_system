# Construction Inventory Management System

A full-stack stock/material control system for construction projects.

## Features
- Dashboard, current stock valuation, and automatic low-stock alerts
- Material catalogue with search, editing, safe archiving, and pagination
- Tools & equipment register with assignment, return, maintenance, and overdue monitoring
- Stock receiving/issues, warehouse transfers, adjustments, and returns
- Project/site and supplier management
- Purchase orders and Goods Received Notes (including partial receipts)
- Material requests, approvals, and warehouse issues
- Transaction history, daily consumption, and period reports
- One-click in-app refresh and print-friendly output for any page
- Role-based access, user administration, and audit log
- Neon PostgreSQL database, REST API, and responsive React frontend

## Requirements
- Node.js 20.19+
- PostgreSQL database (the production deployment can use Neon)

## Run everything from the repository root
The backend and frontend are independent npm packages so that Vercel can build them as separate services. From this folder, install both and start them together:

```bash
npm run setup
npm run dev
```

This starts the API on http://localhost:4000 and the web app on http://localhost:5173 together. Other root scripts: `npm run build` (frontend production build), `npm run start` (API only), `npm run dev:backend`, and `npm run dev:frontend`. If you prefer separate terminals, run `npm install` and `npm run dev` inside `backend` and `frontend`.

## Run backend
Create `backend/.env` from `.env.example` and set `DATABASE_URL` to your PostgreSQL connection string. Keep `.env` private; it is ignored by Git.

```bash
cd backend
npm install
npm run dev
```

API: http://localhost:4000

## Run frontend
With the backend running, open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Web: http://localhost:5173. Vite proxies `/api` requests to the backend at `http://localhost:4000`. For a deployed frontend, set `VITE_API_URL` to the backend API base URL before building.

## Deploy to Vercel
1. Push this repository to GitHub and import it into Vercel. **Keep the project Root Directory set to the repository root (`.` or empty).** Do not set it to `frontend` or `backend`; the root `vercel.json` deploys both services together.
2. Set `DATABASE_URL` in the Vercel project environment variables to the Neon connection string. Use the pooled connection string and keep it private.
3. Generate a long, random one-time setup key and set it as `INITIAL_ADMIN_SETUP_KEY` in Vercel. Do not commit either value. Add the variables to the environments you intend to deploy.
4. Deploy. `vercel.json` defines separate Express (`backend/`) and Vite (`frontend/`) services. Each service installs and builds from its own folder, so the frontend build cannot pick up the backend's install command. `/api/*` is routed to the backend and all other paths to the frontend. The backend function allows 30 seconds so the first request can create the database schema.
5. Open the deployed site and create the first administrator. Enter the `INITIAL_ADMIN_SETUP_KEY` in the deployment setup-key field and choose a strong username and password. Production setup does not prefill the development credentials.
6. After administrator creation, remove `INITIAL_ADMIN_SETUP_KEY` from Vercel and redeploy. The one-time setup endpoint will remain closed because the database already has a user.

If the deployed dashboard loads but API calls fail, confirm that the project Root Directory is the repository root and open `https://your-project.vercel.app/api/health`. It should return `{"ok":true,"database":"configured"}`.

The API initializes its schema and sample inventory on first request. The Vercel services share the project's environment variables and external PostgreSQL database; local SQLite files are not used in deployment. The frontend calls the public same-origin `/api` route, so the two services do not need an internal service binding.

If the API reports that `DATABASE_URL` is not configured, add the Neon connection string to the Vercel project environment variables and redeploy. Open `/api/health` to confirm the backend sees the database configuration. Connection and schema errors are now returned in the API response instead of a generic message; the Vercel function logs contain the full stack trace.

To run the services together locally with Vercel's routing, install the Vercel CLI and run `vercel dev` from the repository root.

## First-time setup and access
In local development, open the web app and create the first administrator from the setup screen. For convenience, local development pre-fills `admin` / `123`; change this to a strong password. Passwords must be at least 3 characters. The administrator can then add users and assign roles in **User Management**.

Sessions expire after 12 hours. Use HTTPS, secure deployment configuration, backups, and appropriate network restrictions before exposing the API outside a trusted local environment.

## Production build
```bash
cd frontend
npm run build
```

The output is in `frontend/dist`. In Vercel services mode, each service installs from its own lockfile and the frontend service runs this build command automatically.
