<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, HttpError, Request, Setup};
use App\Services\{Access, Audit, Jobs, Notify};

final class Office
{
    /** Also checks every table and column. "database" tells what was missing and has just been created. */
    public static function health(Request $r): array
    {
        $created = Setup::provision();
        return ['ok' => !preg_grep('/^FAILED/', $created), 'needs_setup' => !Db::value('SELECT 1 FROM users LIMIT 1'), 'database' => $created ? count($created) . ' missing parts created' : 'complete'];
    }

    public static function expenses(Request $r): array
    {
        [$where, $params] = Access::scope($r->user, 'e', $r->int('building_id'), false);
        return Db::all("SELECT e.*, b.name AS building_name, b.currency FROM expenses e JOIN buildings b ON b.id = e.building_id WHERE $where ORDER BY e.spent_on DESC, e.id DESC LIMIT 1000", $params);
    }

    public static function createExpense(Request $r): array
    {
        $in = $r->validate(['building_id' => 'required|int', 'category' => 'required|in:utility,repair,cleaning,security,tax,insurance,salary,other', 'description' => 'required|string:255', 'amount' => 'required|number:0.01', 'spent_on' => 'required|date']);
        Access::building($r->user, (int) $in['building_id']);
        $id = Db::insert('expenses', $in);
        Audit::log($r->user, 'create', 'expense', $id, $in);
        return ['id' => $id];
    }

    public static function deleteExpense(Request $r): array
    {
        $e = Db::find('expenses', $r->id, 'Expense');
        Access::row($r->user, $e, 'Expense');
        Db::run('DELETE FROM expenses WHERE id = ?', [$r->id]);
        Audit::log($r->user, 'delete', 'expense', $r->id, $e);
        return ['ok' => true];
    }

    public static function announcements(Request $r): array
    {
        $ids = implode(',', Access::buildingIds($r->user) ?: [0]);
        $where = "(a.building_id IS NULL OR a.building_id IN ($ids))";
        $params = [];
        if (Access::isTenant($r->user)) {
            $where .= ' AND (a.floor_id IS NULL OR a.floor_id IN (SELECT u.floor_id FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.tenant_id = ? AND ' . Property::current('l') . '))';
            $params[] = $r->user['tenant_id'];
        }
        return Db::all("SELECT a.*, b.name AS building_name, f.name AS floor_name, u.name AS author FROM announcements a
                        LEFT JOIN buildings b ON b.id = a.building_id LEFT JOIN floors f ON f.id = a.floor_id JOIN users u ON u.id = a.created_by
                        WHERE $where ORDER BY a.id DESC LIMIT 100", $params);
    }

    public static function announce(Request $r): array
    {
        $in = $r->validate(['building_id' => 'int', 'floor_id' => 'int', 'title' => 'required|string:160', 'body' => 'required|string:4000']);
        $building = $in['building_id'] ?? null;
        $floor = $in['floor_id'] ?? null;
        if ($building) Access::building($r->user, (int) $building);
        elseif ($r->user['role'] !== 'super_admin') throw HttpError::invalid('Choose a building.', ['building_id' => 'Required.']);
        if ($floor && !Db::value('SELECT 1 FROM floors WHERE id = ? AND building_id = ?', [$floor, $building])) {
            throw HttpError::invalid('That floor is not in this building.', ['floor_id' => 'Invalid floor.']);
        }
        $id = Db::insert('announcements', ['building_id' => $building, 'floor_id' => $floor, 'title' => $in['title'], 'body' => $in['body'], 'created_by' => $r->user['id']]);

        $sql = 'SELECT DISTINCT l.tenant_id FROM leases l JOIN units u ON u.id = l.unit_id WHERE ' . Property::current('l');
        $params = [];
        if ($building) { $sql .= ' AND l.building_id = ?'; $params[] = $building; }
        if ($floor) { $sql .= ' AND u.floor_id = ?'; $params[] = $floor; }
        $tenants = Db::all($sql, $params);
        foreach ($tenants as $t) Notify::tenant((int) $t['tenant_id'], $in['title'], $in['body'], '/announcements');
        Audit::log($r->user, 'create', 'announcement', $id, $in);
        return ['id' => $id, 'tenants_notified' => count($tenants)];
    }

    public static function notifications(Request $r): array
    {
        return [
            'unread' => (int) Db::value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', [$r->user['id']]),
            'items' => Db::all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', [$r->user['id']]),
        ];
    }

    public static function markRead(Request $r): array
    {
        Db::run('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [$r->user['id']]);
        return ['ok' => true];
    }

    public static function settings(Request $r): array
    {
        $out = [];
        foreach (array_keys(Notify::DEFAULTS) as $k) $out[$k] = Notify::setting($k);
        return $out;
    }

    public static function saveSettings(Request $r): array
    {
        foreach (array_keys(Notify::DEFAULTS) as $k) {
            if (!isset($r->body[$k]) || !is_string($r->body[$k])) continue;
            $v = trim($r->body[$k]);
            if ($v === '' || mb_strlen($v) > 3000) throw HttpError::invalid('Settings cannot be empty or longer than 3000 characters.', [$k => 'Invalid.']);
            if ($k === 'reminder_days' && !preg_match('/^-?\d{1,3}(\s*,\s*-?\d{1,3})*$/', $v)) throw HttpError::invalid('Use whole numbers separated by commas.', [$k => 'Example: 7,1,0,-3']);
            if ($k === 'generate_ahead_days' && (!ctype_digit($v) || (int) $v > 90)) throw HttpError::invalid('Use a number from 0 to 90.', [$k => '0 to 90.']);
            if (str_ends_with($k, '_subject')) $v = str_replace(["\r", "\n"], ' ', $v);
            Db::run('INSERT INTO settings (name, value) VALUES (?,?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [$k, $v]);
        }
        Audit::log($r->user, 'update', 'settings', null, $r->body);
        return self::settings($r);
    }

    public static function emails(Request $r): array
    {
        return Db::all('SELECT id, to_email, subject, status, attempts, error, created_at, sent_at FROM email_queue ORDER BY id DESC LIMIT 300');
    }

    public static function audit(Request $r): array
    {
        return Db::all('SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 500');
    }

    public static function runJobs(Request $r): array
    {
        $result = Jobs::run();
        $result['emails_sent'] = Notify::flushEmails(200);
        Audit::log($r->user, 'run', 'jobs', null, $result);
        return $result;
    }

    public static function deleteAnnouncement(Request $r): array
    {
        $a = Db::find('announcements', $r->id, 'Announcement');
        if ($a['building_id']) Access::building($r->user, (int) $a['building_id']);
        elseif ($r->user['role'] !== 'super_admin') throw HttpError::forbidden();
        Db::run('DELETE FROM announcements WHERE id = ?', [$r->id]);
        Audit::log($r->user, 'delete', 'announcement', $r->id, ['title' => $a['title']]);
        return ['ok' => true];
    }
}
