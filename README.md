# Building Management

Multi-building property management: floors, units, tenants, leases, rent and electricity billing, payments, maintenance, notifications and analytics.

| Part | Technology | Folder |
|---|---|---|
| Frontend | React (JavaScript), Vite, Tailwind, shadcn/ui, served by nginx | `frontend/` |
| Backend | Core PHP 8.3, no framework, no Composer packages | `backend/` |
| Database | MySQL 8.4 | volume `db_data` |
| Local email | Mailpit (catches all mail, nothing leaves your machine) | |

## Run

Docker Desktop must be running.

```bash
cp .env.example .env    # first time only; then set the passwords
docker compose up -d --build
```

| Address | What |
|---|---|
| http://localhost:8080 | The application |
| http://localhost:8025 | Mailpit: invitations, reminders, password links |
| 127.0.0.1:3307 | MySQL (3307 so it does not clash with a local MySQL) |

### Demo accounts
With `SEED_DEMO=true`, the first start creates sample data. All accounts use `DEMO_PASSWORD` from `.env`.

| Email | Role |
|---|---|
| admin@example.test | Super Admin |
| owner@example.test | Building Owner |
| manager@example.test | Building Manager |
| technician@example.test | Technician |
| tenant@example.test | Tenant Admin |
| staff@example.test | Tenant User |

`kirti@example.test` is the owner of a sample tenant company (Kirti Solar Power) with paid, overdue and upcoming bills. To add it to existing data: `docker compose exec backend php /var/www/app/bin/demo_company.php`.

For an empty system, set `SEED_DEMO=false` before the first start; only `admin@example.test` is created.

## Data
Data lives in the Docker volumes `db_data` (database), `uploads` (documents, photos) and `mail_data` (captured email) and survives restarts and rebuilds.

```bash
docker compose down        # stop, keep data
docker compose down -v     # stop and DELETE all data
```

## Tests

```bash
docker compose exec backend sh /var/www/app/tests/run.sh
```
Covers billing and electricity calculations, the API, and access rules between roles and tenants. Uses the separate database `bms_test`.

## Rules the system follows
- Rent invoices are created a few days before each period (Settings).
- Electricity: on the **Electricity** page, add a company to a floor with your price per unit, enter its meter reading each day (units used are the difference from the previous reading), then press **Create bill** or **Bill all**. It needs no unit or lease. A new price applies to everything not billed yet.
- Partial months are charged by day. Yearly increases apply from each lease anniversary.
- Payments go to the chosen invoice (if any), then the oldest due. Extra money is kept as advance credit.
- Issued invoices are never edited: use a credit note, or void one with no payments.
- A late fee is added once per rent invoice, after the grace days. Electricity never gets a late fee.
- The scheduler runs hourly: rent invoices, late fees, reminders, lease expiry, scheduled work, email.

## Layout
```
backend/  public/index.php        entry point
          src/routes.php          every endpoint and the roles allowed
          src/Controllers/        request handling
          src/Services/           billing, electricity, notifications, access rules
          database/migrations/    schema (add 002_*.sql for changes)
          bin/                    migrate, seed, scheduler
frontend/ src/pages/              screens
          src/components/         layout, tables, forms, charts, shadcn/ui
docker-compose.yml
```

## Before putting it on a real server
This setup is for local use. Going live needs HTTPS (`APP_URL=https://…`), a real mail provider (the mail sender has no TLS or login yet), database backups, `SEED_DEMO=false`, and a check of tax, invoice and electricity resale rules for your country.

## Changing who rents a unit
Open a building, press the pencil on a unit and choose the tenant (or "Vacant"). The old lease ends the day before,
the new tenant is billed monthly from the chosen date, and rent already billed for later days is credited.
If it was already paid, it becomes credit on the old tenant's account. **Leases → New lease** does the same.

## Building Owner
An owner can do everything a manager can, in their own buildings only, plus edit the building, assign managers and
technicians, manage electricity companies and prices, and reverse payments. Only the Super Admin can create
buildings, change the owner, create staff accounts and open Settings, Email log and Audit log.

## Deleting
Only the Super Admin and the building's Owner see delete buttons, and each asks you to tick "Yes, I am sure".
Anything with a live bill or a payment is kept: void the bill (or reverse the payment) first. Invoices are voided,
never deleted.
