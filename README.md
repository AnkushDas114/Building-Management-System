# Building Management

Multi-building property management: floors, units, tenants, leases, rent and electricity billing, payments, maintenance, notifications and analytics.

| Folder | What it is |
|---|---|
| `TPMS_Backend/` | Core PHP REST API (PHP 8.1+, 8.3 recommended), MySQL. This whole folder goes to the web server. |
| `TPMS_Backend/config/config.php` | Server settings and secrets: database login, first administrator, mail. Never committed. |
| `TPMS_Backend/src/schema.php` | The only place where tables are defined. |
| `frontend/` | Website (React, Vite, Tailwind, shadcn/ui). |
| `mobile/` | App for Android and iOS (React Native, Expo). |

## Put the API on your server (FTP)

> `https://talentshapersorbit.com/TPMS_Backend` has so far been the address of the older "Tenant & Property Management
> System" with its own desktop and mobile apps. Those apps stop working when this folder replaces it.
> Back up the old folder (especially `config/config.php` and `storage/uploads`) and its database first.

1. In the hosting control panel choose PHP 8.1 or newer and create a MySQL database with a user (or use the one of the old TPMS, see below).
2. Copy `TPMS_Backend/config/config.sample.php` to `config.php` in the same folder and replace every `CHANGE_ME`.
3. Upload the whole `TPMS_Backend` folder (for an update: everything except `config/config.php` and `storage/`), including the hidden files `.htaccess` and `.user.ini`.
4. Open `https://talentshapersorbit.com/TPMS_Backend/api/health`. This creates all tables and the administrator. `"needs_setup":false` means it is done.
5. Sign in, then remove the `admin` block from `config.php` on the server.

**Automatic database setup:** missing tables, columns, indexes and foreign keys are created on the first request, after every
change of `src/schema.php`, once an hour, and whenever `/api/health` is opened. If somebody deletes a table or column, the
structure comes back, the lost data does not. Nothing of this application is ever dropped, renamed or retyped automatically. Tables of
another application may be in the same database only if none has the same name.

**Database of the old TPMS:** its tables are **deleted with all their data** on the first request, so this application starts
empty. Export the database first if anybody still needs the old data. Tables of other applications are not touched.

Errors are written to `TPMS_Backend/storage/logs/php.log` on the server. Uploaded documents are in `TPMS_Backend/storage/uploads`.

Optional cron job, so that rent invoices, reminders and emails also run while nobody uses the app:
`*/5 * * * * php /path/to/TPMS_Backend/cron.php`. Without it, visits trigger the same work.

## Put the website online

`cd frontend && npm install && npm run build` (Node 22), then one of:

- **Vercel** (root directory `frontend`): nothing else to set, `vercel.json` passes `/api` on to the backend.
- **A subdomain such as `https://pms.talentshapersorbit.com`**: upload the contents of `dist` into the folder of that
  subdomain, including `.htaccess`. Not into the folder of the TSO website: it would replace that website.

The address of the website is not configured anywhere: the backend remembers where the Super Admin last signed in and uses
it in invitation and password links. So sign in on the website once before inviting anybody from the mobile app. To fix
the address, add `'app_url' => 'https://...'` to `config.php`.

## Mobile app

It uses `https://talentshapersorbit.com/TPMS_Backend` by itself: `cd mobile && npm install && npm start`.
For another server open **Server settings** on the sign-in screen.

Building the APK (Node 22, Java 17 and the Android SDK with NDK):

```bash
cd mobile && npm ci && npx expo prebuild -p android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
mkdir -p ../../frontend/public/downloads
cp app/build/outputs/apk/release/app-release.apk ../../frontend/public/downloads/building-management.apk
```
Once that file is online with the website, the Dashboard shows **Download app**. The APK is signed with a debug key:
fine for installing directly, not for the Play Store.

## Run it on this computer

1. Start MySQL and fill in `TPMS_Backend/config/config.php`.
2. `cd TPMS_Backend && php -S localhost:8081 index.php`
3. `cd frontend && npm install && npm run dev`, then open http://localhost:5173

## Rules the system follows
- Rent invoices are created a few days before each period (Settings).
- Electricity: on the **Electricity** page, add a company to a floor with your price per unit, enter its meter reading each day (units used are the difference from the previous reading), then press **Create bill** or **Bill all**. It needs no unit or lease. A new price applies to everything not billed yet.
- Partial months are charged by day. Yearly increases apply from each lease anniversary.
- Payments go to the chosen invoice (if any), then the oldest due. Extra money is kept as advance credit.
- Issued invoices are never edited: use a credit note, or void one with no payments.
- A late fee is added once per rent invoice, after the grace days. Electricity never gets a late fee.
- Once an hour: rent invoices, late fees, reminders, lease expiry, scheduled work, email.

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
