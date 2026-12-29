# Building Management

Multi-building property management: floors, units, tenants, leases, rent and electricity billing, payments, maintenance, notifications and analytics.

| Part | Technology | Folder |
|---|---|---|
| Frontend | React (JavaScript), Vite, Tailwind, shadcn/ui, served by nginx | `frontend/` |
| Backend | Core PHP 8.3, no framework, no Composer packages | `backend/` |
| Mobile app | React Native with Expo (same screens, same backend) | `mobile/` |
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

`kirti@example.test` is the owner of a sample tenant company (Kirti Solar Power) with paid, overdue and upcoming bills. To add it to existing data: `docker compose exec backend php /var/www/app/src/bin/demo_company.php`.

For an empty system, set `SEED_DEMO=false` before the first start; only `admin@example.test` is created.

## Data
Data lives in the Docker volumes `db_data` (database), `uploads` (documents, photos) and `mail_data` (captured email) and survives restarts and rebuilds.

```bash
docker compose down        # stop, keep data
docker compose down -v     # stop and DELETE all data
```

## Tests

```bash
docker compose exec backend sh /var/www/tests/run.sh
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
backend/  index.php               entry point (web root)
          config/                 settings (config.example.php for hosting without Docker)
          src/routes.php          every endpoint and the roles allowed
          src/Controllers/        request handling
          src/Services/           billing, electricity, notifications, access rules
          src/database/migrations/  schema
          src/bin/                migrate, seed, scheduler
          storage/                logs
          uploads/                uploaded files (outside Docker)
frontend/ src/pages/              web screens
mobile/   src/pages/              the same screens in React Native, same file names
downloads/                        put building-management.apk here to offer it on the web home page
docker/   tests/  docker-compose.yml
```

## Mobile app
On the Android emulator, with Docker running:
```bash
docker compose --profile mobile up -d mobile
adb reverse tcp:8081 tcp:8081 && adb reverse tcp:8080 tcp:8080
adb shell am start -a android.intent.action.VIEW -d exp://localhost:8081 host.exp.exponent
```
The last command opens it in Expo Go.

**Building the APK** (needs Node 22, Java 17 and the Android SDK with NDK):
```bash
cd mobile && npm ci && npx expo prebuild -p android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
cp app/build/outputs/apk/release/app-release.apk ../../downloads/building-management.apk
```
The web Dashboard shows **Download app** once that file exists. The APK is signed with a debug key: fine for
installing directly, not for the Play Store. On a phone, open **Server settings** on the sign-in screen and type the
address of your deployed web app; `localhost` only works on the emulator.

## Deploying the backend without Docker
Upload the contents of `backend/` to the folder the domain serves `/api` from (Apache with `mod_rewrite`, PHP 8.3,
`pdo_mysql`), copy `config/config.example.php` to `config/config.local.php` and fill it in, run
`php src/bin/migrate.php` and `php src/bin/seed.php` once, and add a cron job every minute:
`php src/bin/scheduler.php --once`. Build the web app with `npm run build` in `frontend/` and serve `dist/` on the
same domain. On servers other than Apache, block web access to `config`, `src`, `storage` and `uploads`.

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
