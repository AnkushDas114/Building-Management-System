<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\{Db, Money, Setup};
use DateTimeImmutable as Date;

/** Daily housekeeping. Every step is idempotent so it can run many times a day. */
final class Jobs
{
    public static function run(?string $today = null): array
    {
        $today ??= date('Y-m-d');
        // Invoices first, so a lease that ends today is still billed correctly.
        $result = ['invoices' => Billing::generateRent($today), 'late_fees' => Billing::lateFees($today), 'electricity' => Electricity::autoBill($today)];
        Db::run("UPDATE leases SET status = 'expired' WHERE status = 'active' AND end_date < ?", [$today]);
        $result['reminders'] = self::reminders($today);
        self::leaseExpiry($today);
        self::preventive($today);
        Db::run('DELETE FROM sessions WHERE expires_at < NOW()');
        Db::run('DELETE FROM login_attempts WHERE created_at < NOW() - INTERVAL 1 DAY');
        return $result;
    }

    /** Waiting emails now, housekeeping once an hour. Safe to call at any time and from several requests at once. */
    public static function tick(int $emails): array
    {
        $result = [];
        if (time() - (int) Db::value("SELECT value FROM settings WHERE name = 'last_jobs_run'") >= 3600) {
            $result = Db::locked('jobs', 0, function () {
                if (time() - (int) Db::value("SELECT value FROM settings WHERE name = 'last_jobs_run'") < 3600) return [];
                Db::run("REPLACE INTO settings (name, value) VALUES ('last_jobs_run', ?)", [(string) time()]);
                Setup::provision();   // creates again what was removed from the database by hand
                return self::run();
            }) ?? [];
        }
        return $result + ['emails_sent' => Notify::flushEmails($emails)];
    }

    private static function once(string $ref): bool
    {
        return Db::run('INSERT IGNORE INTO reminder_log (ref) VALUES (?)', [$ref])->rowCount() === 1;
    }

    /**
     * reminder_days are "days before the due date" (negative = overdue). For each invoice only the
     * most recent step already reached is sent, so a missed day never causes a burst of emails.
     */
    public static function reminders(string $today): int
    {
        $offsets = array_map('intval', array_filter(explode(',', Notify::setting('reminder_days')), 'is_numeric'));
        $count = 0;
        foreach (Db::all("SELECT * FROM invoices WHERE status IN ('issued','partial')") as $i) {
            $days = (int) (new Date($today))->diff(new Date($i['due_date']))->format('%r%a');
            $reached = array_filter($offsets, fn ($o) => $days <= $o);
            // Not on the day the invoice itself is sent.
            if (!$reached || ($i['issue_date'] >= $today && $days >= 0)) continue;
            $step = min($reached);
            if (!self::once("inv:{$i['id']}:$step")) continue;
            self::sendReminder($i, $days < 0);
            $count++;
        }
        return $count;
    }

    public static function sendReminder(array $invoice, bool $overdue): void
    {
        $vars = Billing::vars($invoice);
        $type = $overdue ? 'overdue' : 'reminder';
        Notify::tenant((int) $invoice['tenant_id'], Notify::render(Notify::setting($type . '_subject'), $vars), Notify::render(Notify::setting($type . '_body'), $vars), "/invoices/{$invoice['id']}", true);
    }

    private static function leaseExpiry(string $today): void
    {
        $leases = Db::all("SELECT l.*, t.name, u.number FROM leases l JOIN tenants t ON t.id = l.tenant_id JOIN units u ON u.id = l.unit_id WHERE l.status = 'active'");
        foreach ($leases as $l) {
            $days = (int) (new Date($today))->diff(new Date($l['end_date']))->format('%r%a');
            $reached = array_filter([90, 60, 30], fn ($o) => $days <= $o);
            if ($days < 0 || !$reached || !self::once("lease:{$l['id']}:" . min($reached))) continue;
            $body = "The lease of {$l['name']} for unit {$l['number']} ends on {$l['end_date']}.";
            Notify::staff((int) $l['building_id'], 'Lease ending soon', $body, '/leases');
            Notify::tenant((int) $l['tenant_id'], 'Your lease is ending soon', $body, '/leases');
        }
    }

    private static function preventive(string $today): void
    {
        foreach (Db::all('SELECT * FROM preventive_tasks WHERE next_due <= ?', [$today]) as $task) {
            if (!self::once("prev:{$task['id']}:{$task['next_due']}")) continue;
            Notify::staff((int) $task['building_id'], 'Scheduled maintenance due', "{$task['title']} is due on {$task['next_due']}.", '/preventive');
        }
    }
}
