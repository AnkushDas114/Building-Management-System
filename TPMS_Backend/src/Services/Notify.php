<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\{Db, Mailer};

final class Notify
{
    public const DEFAULTS = [
        'reminder_days' => '15,7,1,0,-3,-7,-15',
        'generate_ahead_days' => '10',
        'invoice_subject' => 'New invoice {invoice}',
        'invoice_body' => "Hello {name},\n\nInvoice {invoice} for {amount} has been issued. It is due on {due_date}.\n\n{building}",
        'reminder_subject' => 'Payment reminder: {invoice} due {due_date}',
        'reminder_body' => "Hello {name},\n\n{amount} is still open on invoice {invoice}. The due date is {due_date}.\n\n{building}",
        'overdue_subject' => 'Overdue: {invoice}',
        'overdue_body' => "Hello {name},\n\n{amount} on invoice {invoice} was due on {due_date} and is now overdue. Please pay as soon as possible.\n\n{building}",
    ];

    public static function setting(string $name): string
    {
        return (string) (Db::value('SELECT value FROM settings WHERE name = ?', [$name]) ?? self::DEFAULTS[$name] ?? '');
    }

    public static function render(string $template, array $vars): string
    {
        return strtr($template, array_combine(array_map(fn ($k) => '{' . $k . '}', array_keys($vars)), array_map('strval', $vars)));
    }

    /** In-app notification plus queued email. */
    public static function user(int $userId, string $title, string $body, ?string $link = null, bool $email = true): void
    {
        $user = Db::one("SELECT id, email, status FROM users WHERE id = ? AND status <> 'disabled'", [$userId]);
        if (!$user) return;
        Db::insert('notifications', ['user_id' => $userId, 'title' => mb_substr($title, 0, 190), 'body' => $body, 'link' => $link]);
        if ($email) self::email($user['email'], $title, $body);
    }

    public static function email(string $to, string $subject, string $body): void
    {
        Db::insert('email_queue', ['to_email' => $to, 'subject' => mb_substr($subject, 0, 190), 'body' => $body]);
    }

    public static function tenant(int $tenantId, string $title, string $body, ?string $link = null, bool $billing = false): void
    {
        $sql = "SELECT id FROM users WHERE tenant_id = ? AND status <> 'disabled'";
        if ($billing) $sql .= " AND (role = 'tenant_admin' OR can_view_bills = 1)";
        $users = Db::all($sql, [$tenantId]);
        foreach ($users as $u) self::user((int) $u['id'], $title, $body, $link);
        if (!$users) {
            // No login yet: still reach the tenant's contact address.
            $email = Db::value('SELECT email FROM tenants WHERE id = ?', [$tenantId]);
            if ($email) self::email((string) $email, $title, $body);
        }
    }

    /** Super admins plus the managers of a building. */
    public static function staff(int $buildingId, string $title, string $body, ?string $link = null): void
    {
        $rows = Db::all(
            "SELECT id FROM users WHERE role = 'super_admin'
             UNION SELECT u.id FROM users u JOIN building_staff s ON s.user_id = u.id WHERE s.building_id = ? AND u.role = 'manager'
             UNION SELECT owner_id FROM buildings WHERE id = ? AND owner_id IS NOT NULL",
            [$buildingId, $buildingId]
        );
        foreach ($rows as $r) self::user((int) $r['id'], $title, $body, $link);
    }

    public static function flushEmails(int $limit = 50): int
    {
        // One sender at a time, so no email goes out twice.
        return Db::locked('emails', 0, fn () => self::sendPending($limit)) ?? 0;
    }

    private static function sendPending(int $limit): int
    {
        $sent = 0;
        foreach (Db::all("SELECT * FROM email_queue WHERE status = 'pending' AND (retry_at IS NULL OR retry_at <= NOW()) ORDER BY id LIMIT " . $limit) as $mail) {
            try {
                Mailer::send($mail['to_email'], $mail['subject'], $mail['body']);
                Db::run("UPDATE email_queue SET status = 'sent', sent_at = NOW(), body = IF(body LIKE '%/invite?token=%', '(sign-in link removed after sending)', body) WHERE id = ?", [$mail['id']]);
                $sent++;
            } catch (\Throwable $e) {
                Db::run(
                    // Wait longer each time (1, 4, 9 ... minutes), so a mail server outage of a few hours loses nothing.
                    "UPDATE email_queue SET attempts = attempts + 1, error = ?, retry_at = NOW() + INTERVAL attempts * attempts MINUTE, status = IF(attempts >= 10, 'failed', 'pending') WHERE id = ?",
                    [mb_substr($e->getMessage(), 0, 255), $mail['id']]
                );
            }
        }
        return $sent;
    }
}
