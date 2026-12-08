# SmartSeat — Automated Examination Seating Arrangement System

SmartSeat automates allocation of eligible students to examination halls and individual seats, validates arrangements, and provides visual seating plans and reports.

## Modules
- Admin authentication and dashboard
- Student management: create, search, edit, delete and bulk CSV import
- Classroom management: hall dimensions, calculated capacity and unavailable seats
- Examination management: subject, date, session, time, eligible students and selected halls
- Seating engine: sequential register-number allocation with capacity validation
- Visual room grid, student lookup and CSV report export

## Technology
React, TypeScript, Vite, CSS; Node.js, Express, TypeScript; PostgreSQL, Prisma; Zod; csv-parse; JWT and bcrypt.

## Allocation policy
Only sequential register-number allocation is implemented initially. Department separation and horizontal, vertical or diagonal adjacency restrictions are not assumed requirements; confirm these with the internship mentor before implementation. Unavailable seats are excluded. Insufficient capacity is reported before writing any allocation. Database uniqueness constraints prevent duplicate student and seat assignments per exam. Allocation creation uses a database transaction. Existing plans are not silently overwritten.

## Setup
Requirements: Node.js 20+, npm 10+, PostgreSQL 14+.

```bash
git clone https://github.com/shivvani1606/SmartSeat.git
cd SmartSeat
npm install
```
Create a PostgreSQL database named `smartseat`. Copy `.env.example` to `backend/.env`, set `DATABASE_URL` and a strong `JWT_SECRET`.

```bash
npm run db:generate
npm run db:migrate -- --name init
npm run db:seed
npm run dev
```
Frontend: http://localhost:5173 · API health: http://localhost:4000/api/health

Local development seed defaults: `admin@smartseat.com` / `SmartSeat@123`, configurable with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Change credentials and JWT secret before deployment.

## CSV format
Headers: `registerNo,name,department,year`.

```csv
registerNo,name,department,year
IT001,Student One,IT,2
CS001,Student Two,CSE,2
EC001,Student Three,ECE,2
```

## API overview
- Auth: `POST /api/auth/login`, `GET /api/auth/me`
- Students: `GET|POST /api/students`, `POST /api/students/import`, `PATCH|DELETE /api/students/:id`
- Rooms: `GET|POST /api/rooms`, `PUT /api/rooms/:id/unavailable`
- Exams: `GET|POST /api/exams`, `PUT /api/exams/:id/eligibility`
- Allocations: `POST /api/allocations/generate/:examId`, `GET /api/allocations/exam/:examId`, `GET /api/allocations/lookup/:registerNo`, `GET /api/allocations/report/:examId`

All endpoints except health and login require a bearer token.

## Confirm with internship mentor
1. Allocation order: register number, department, subject or another rule?
2. Should same-department students be separated? Which adjacency directions apply?
3. Can one hall host multiple exams in the same session?
4. Are halls selected manually or assigned automatically?
5. Are the users administrators only, or also invigilators and students?

PDF/Excel export, advanced constraint solving, audit logs and production deployment hardening remain future milestones.
