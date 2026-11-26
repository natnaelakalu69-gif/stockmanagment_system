# Construction Inventory Management System

A full-stack stock/material control system for construction projects.

## Features
- Dashboard, current stock valuation, and automatic low-stock alerts
- Material catalogue with search, editing, safe archiving, and pagination
- Stock receiving/issues, warehouse transfers, adjustments, and returns
- Project/site and supplier management
- Purchase orders and Goods Received Notes (including partial receipts)
- Material requests, approvals, and warehouse issues
- Transaction history, daily consumption, and period reports
- Role-based access, user administration, and audit log
- Neon PostgreSQL database, REST API, and responsive React frontend

## Requirements
- Node.js 20.19+
- PostgreSQL database (the production deployment can use Neon)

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
1. Push this repository to GitHub and import it into Vercel. Keep the project root directory set to `.`.
2. Set `DATABASE_URL` in the Vercel project environment variables to the Neon connection string. Use the pooled connection string and keep it private.
3. Generate a long, random one-time setup key and set it as `INITIAL_ADMIN_SETUP_KEY` in Vercel. Do not commit either value. Add the variables to the environments you intend to deploy.
4. Deploy. Vercel uses `vercel.json` to build the Vite frontend and route `/api/*` to the serverless Express function.
5. Open the deployed site and create the first administrator. Enter the `INITIAL_ADMIN_SETUP_KEY` in the deployment setup-key field and choose a strong username and password. Production setup does not prefill the development credentials.
6. After administrator creation, remove `INITIAL_ADMIN_SETUP_KEY` from Vercel and redeploy. The one-time setup endpoint will remain closed because the database already has a user.

The API initializes its schema and sample inventory on first use. Vercel functions share the external PostgreSQL database; the local SQLite files are not used in deployment.

## First-time setup and access
In local development, open the web app and create the first administrator from the setup screen. For convenience, local development pre-fills `admin` / `123`; change this to a strong password. Passwords must be at least 3 characters. The administrator can then add users and assign roles in **User Management**.

Sessions expire after 12 hours. Use HTTPS, secure deployment configuration, backups, and appropriate network restrictions before exposing the API outside a trusted local environment.

## Production build
```bash
npm run build
```

The output is in `frontend/dist`.
