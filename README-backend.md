# DH Associates — Backend

Backend API for **DH Associates**, a full-stack statutory-compliance and HR consultancy platform built for a real business. This repository contains the REST API, authentication, authorization, and database layer.

> **Frontend repository:** [DH-Associates-Frontend](https://github.com/Harsh-Salunkhe/DH-Associates-Frontend) — the React client that consumes this API.

---

## Overview

DH Associates is a two-sided platform for a statutory-compliance consultancy:

- **Clients** log in to submit compliance requests, upload their documents, and download the acknowledgement the firm issues once work is complete.
- **Staff** (admins and employees) manage all incoming requests, download client documents, advance request status through a workflow, and deliver the final acknowledgement.

This backend powers the entire workflow with a secure, role-aware REST API.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js |
| Framework | Express.js |
| Language | TypeScript |
| ORM | Prisma |
| Database | PostgreSQL (Neon) |
| Auth | JWT + bcrypt |
| File uploads | Multer |

---

## Key Features

- **JWT authentication** with bcrypt-hashed passwords and anti-enumeration login handling.
- **Three-tier role-based access control** — `ADMIN`, `EMPLOYEE`, and `CLIENT` — enforced by layered middleware (`authenticate` → `requireStaff` → `requireAdmin`).
- **Per-user data ownership**: every protected route derives the acting user from the verified token, so clients can only ever access their own requests and documents.
- **Secure file handling**: uploads are validated by type and size, stored with randomly generated filenames, and every download verifies ownership server-side.
- **Service-request workflow**: requests move through `PENDING → DOCUMENTS_RECEIVED → IN_PROGRESS → COMPLETED`, with an acknowledgement delivered on completion.
- **Admin-controlled provisioning**: no public signup — staff and client accounts are created server-side with roles assigned at creation.

---

## Data Model

A normalized relational schema with cascade deletes and unique constraints:

- **User** — accounts across all three roles.
- **EmployeeProfile** — staff details (one-to-one with User).
- **Client** — client organisation records.
- **ServiceRequest** — a compliance engagement (belongs to a client).
- **Document** — files uploaded by a client to a request.
- **Acknowledgement** — the completion document issued by staff (one per request).

---

## API Overview

| Area | Endpoints |
|------|-----------|
| Auth | `POST /api/auth/signup`, `POST /api/auth/login` |
| Employees | `GET/POST /api/employees`, `GET/PATCH /api/employees/:id`, `PATCH /api/employees/:id/deactivate` |
| Clients | `POST /api/clients` |
| Service Requests | `POST /api/service-requests`, `GET /api/service-requests` (staff), `GET /api/service-requests/mine` (client), `PATCH /api/service-requests/:id/status` |
| Documents | `POST /api/service-requests/:id/documents`, `GET /api/service-requests/documents/:docId/download` |
| Acknowledgements | `POST /api/service-requests/:id/acknowledgement`, `GET /api/service-requests/:id/acknowledgement/download` |

---

## Getting Started

### Prerequisites
- Node.js (v18+)
- A PostgreSQL database (this project uses [Neon](https://neon.tech))

### Setup

```bash
# 1. Clone the repo
git clone https://github.com/Harsh-Salunkhe/DH-Associates.git
cd DH-Associates

# 2. Install dependencies
npm install

# 3. Set up environment variables (see below)
#    Create a .env file in the root

# 4. Run database migrations
npx prisma migrate dev

# 5. Start the dev server
npm run dev
```

The server runs on `http://localhost:4000`.

### Environment Variables

Create a `.env` file in the project root:

```
DATABASE_URL="your-postgresql-connection-string"
JWT_SECRET="your-secret-key"
```

---

## Project Status

**In active development.** The core consultancy workflow (authentication, role-based portals, document upload/download, and acknowledgement delivery) is complete and functional. Planned enhancements include a self-service (DIY) compliance path, payment integration, and public act-information pages.

---

## Author

**Harsh Salunkhe**
[GitHub](https://github.com/Harsh-Salunkhe) · [LinkedIn](https://linkedin.com/in/harsh-salunkhe-136638337)
