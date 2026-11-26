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
- Node.js 20+
- PostgreSQL database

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

## First-time setup and access
Open the web app and create the first administrator from the setup screen. This one-time setup is only accepted from the local computer. The setup form defaults to username `admin` and password `123`; change the password to a stronger one after creating the account. Passwords must be at least 3 characters. The administrator can then add users and assign roles in **User Management**.

Sessions expire after 12 hours. Use HTTPS, secure deployment configuration, backups, and appropriate network restrictions before exposing the API outside a trusted local environment.

## Production build
```bash
cd frontend
npm run build
```

Then serve `frontend/dist` with a web server while running the backend.
