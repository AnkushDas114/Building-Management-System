<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, HttpError, Money, Request};
use App\Services\{Access, Audit, Billing, Notify, Removal};

final class Maintenance
{
    private const CATEGORIES = 'electrical,plumbing,cleanliness,lift,security,hvac,other';
    private const SLA_HOURS = ['urgent' => 4, 'high' => 24, 'medium' => 72, 'low' => 168];
    private const SELECT = "SELECT q.*, t.name AS tenant_name, u.number AS unit_number, b.name AS building_name, b.currency, a.name AS assignee_name, c.name AS created_by_name,
          (q.status NOT IN ('resolved','closed') AND q.due_at < NOW()) AS late
        FROM requests q JOIN buildings b ON b.id = q.building_id JOIN users c ON c.id = q.created_by
        LEFT JOIN tenants t ON t.id = q.tenant_id LEFT JOIN units u ON u.id = q.unit_id LEFT JOIN users a ON a.id = q.assigned_to";

    private static function scope(array $u, int $buildingId = 0): array
    {
        [$where, $params] = Access::scope($u, 'q', $buildingId);
        if ($u['role'] === 'technician') { $where .= ' AND q.assigned_to = ?'; $params[] = $u['id']; }
        return [$where, $params];
    }

    public static function find(array $user, int $id): array
    {
        [$where, $params] = self::scope($user);
        return Db::one(self::SELECT . " WHERE $where AND q.id = ?", [...$params, $id]) ?? throw HttpError::notFound('Request');
    }

    public static function index(Request $r): array
    {
        [$where, $params] = self::scope($r->user, $r->int('building_id'));
        if ($r->str('status') === 'open') $where .= " AND q.status NOT IN ('resolved','closed')";
        return Db::all(self::SELECT . " WHERE $where ORDER BY FIELD(q.status,'resolved','closed'), FIELD(q.priority,'urgent','high','medium','low'), q.id DESC LIMIT 1000", $params);
    }

    public static function show(Request $r): array
    {
        $q = self::find($r->user, $r->id);
        $internal = Access::isTenant($r->user) ? ' AND c.internal = 0' : '';
        $q['comments'] = Db::all("SELECT c.id, c.body, c.internal, c.created_at, u.name, u.role FROM request_comments c JOIN users u ON u.id = c.user_id WHERE c.request_id = ? $internal ORDER BY c.id", [$r->id]);
        return $q;
    }

    public static function create(Request $r): array
    {
        $in = $r->validate([
            'building_id' => 'int', 'unit_id' => 'int', 'tenant_id' => 'int', 'category' => 'required|in:' . self::CATEGORIES,
            'title' => 'required|string:160', 'description' => 'string:4000', 'priority' => 'required|in:low,medium,high,urgent',
        ]);
        $me = $r->user;
        $unit = !empty($in['unit_id']) ? Db::find('units', (int) $in['unit_id'], 'Unit') : null;
        if (Access::isTenant($me)) {
            $tenantId = (int) $me['tenant_id'];
            $buildingId = (int) Db::value('SELECT building_id FROM tenants WHERE id = ?', [$tenantId]);
            if ($unit && !Db::value('SELECT 1 FROM leases l WHERE l.unit_id = ? AND l.tenant_id = ? AND ' . Property::current('l'), [$unit['id'], $tenantId])) {
                throw HttpError::notFound('Unit');
            }
        } else {
            $buildingId = $unit ? (int) $unit['building_id'] : (int) ($in['building_id'] ?? 0);
            Access::building($me, $buildingId);
            $renter = $unit ? (Db::value('SELECT tenant_id FROM leases l WHERE l.unit_id = ? AND ' . Property::current('l'), [$unit['id']]) ?: null) : null;
            $tenantId = empty($in['tenant_id']) ? $renter : (int) $in['tenant_id'];
            if ($tenantId && !Db::value('SELECT 1 FROM tenants WHERE id = ? AND building_id = ?', [$tenantId, $buildingId])) {
                throw HttpError::invalid('Choose a tenant of this building.', ['tenant_id' => 'Not in this building.']);
            }
            if ($unit && !empty($in['tenant_id']) && (int) $renter !== $tenantId) {
                throw HttpError::invalid('That tenant does not rent this unit.', ['unit_id' => 'Rented by someone else.']);
            }
        }
        $id = Db::insert('requests', [
            'building_id' => $buildingId, 'tenant_id' => $tenantId, 'unit_id' => $unit['id'] ?? null,
            'category' => $in['category'], 'title' => $in['title'], 'description' => $in['description'] ?? null, 'priority' => $in['priority'],
            'due_at' => date('Y-m-d H:i:s', time() + self::SLA_HOURS[$in['priority']] * 3600), 'created_by' => $me['id'],
        ]);
        Notify::staff($buildingId, ucfirst($in['priority']) . ' priority request', "{$in['title']} (raised by {$me['name']})", "/maintenance/$id");
        Audit::log($me, 'create', 'request', $id, $in);
        return ['id' => $id];
    }

    public static function update(Request $r): array
    {
        $q = self::find($r->user, $r->id);
        $role = $r->user['role'];
        $data = [];
        if (in_array($role, ['super_admin', 'manager', 'owner'], true)) {
            $data = $r->validate(['status' => 'required|in:open,assigned,in_progress,resolved,closed,reopened', 'priority' => 'required|in:low,medium,high,urgent', 'assigned_to' => 'int', 'cost' => 'number:0', 'charge_to' => 'in:owner,tenant'], true);
            if (!empty($data['assigned_to'])) {
                $ok = Db::value("SELECT 1 FROM users u JOIN building_staff s ON s.user_id = u.id WHERE u.id = ? AND s.building_id = ? AND u.role = 'technician' AND u.status <> 'disabled'", [$data['assigned_to'], $q['building_id']]);
                if (!$ok) throw HttpError::invalid('Choose a technician of this building.', ['assigned_to' => 'Not a technician here.']);
                if ($q['status'] === 'open' && ($data['status'] ?? 'open') === 'open') $data['status'] = 'assigned';
            }
            if (array_key_exists('cost', $data)) $data['cost'] ??= 0;
            if (array_key_exists('charge_to', $data) && !$data['charge_to']) unset($data['charge_to']);
            if ($q['invoice_id']) unset($data['cost'], $data['charge_to']);
        } elseif ($role === 'technician') {
            $data = $r->validate(['status' => 'required|in:in_progress,resolved', 'cost' => 'number:0'], true);
            if (in_array($q['status'], ['closed'], true)) throw HttpError::invalid('This request is closed.');
            if (array_key_exists('cost', $data)) $data['cost'] ??= 0;
            if ($q['invoice_id']) unset($data['cost']);
        } elseif (Access::isTenant($r->user)) {
            $data = $r->validate(['status' => 'in:closed,reopened', 'rating' => 'int:1', 'feedback' => 'string:255'], true);
            if (!in_array($q['status'], ['resolved', 'closed'], true)) throw HttpError::invalid('You can do this once the request is resolved.');
            if (($data['rating'] ?? 0) > 5) throw HttpError::invalid('Rating is from 1 to 5.', ['rating' => '1 to 5.']);
        } else {
            throw HttpError::forbidden();
        }
        if (!$data) return ['id' => $r->id];
        $status = $data['status'] ?? $q['status'];
        if ($status !== $q['status']) {
            if (in_array($status, ['resolved', 'closed'], true)) $data['resolved_at'] = $q['resolved_at'] ?? date('Y-m-d H:i:s');
            else $data['resolved_at'] = null;
        }
        if (isset($data['priority']) && $data['priority'] !== $q['priority']) {
            $data['due_at'] = date('Y-m-d H:i:s', strtotime($q['created_at']) + self::SLA_HOURS[$data['priority']] * 3600);
        }
        Db::update('requests', $r->id, $data);
        if (!empty($data['assigned_to']) && (int) $data['assigned_to'] !== (int) $q['assigned_to']) {
            Notify::user((int) $data['assigned_to'], 'New job assigned', $q['title'], "/maintenance/{$r->id}");
        }
        if ($status !== $q['status']) {
            $label = str_replace('_', ' ', $status);
            if ($q['tenant_id'] && !Access::isTenant($r->user)) Notify::tenant((int) $q['tenant_id'], "Request $label", "\"{$q['title']}\" is now $label.", "/maintenance/{$r->id}");
            else Notify::staff((int) $q['building_id'], "Request $label", "\"{$q['title']}\" is now $label.", "/maintenance/{$r->id}");
        }
        Audit::log($r->user, 'update', 'request', $r->id, $data);
        return ['id' => $r->id];
    }

    public static function comment(Request $r): array
    {
        $q = self::find($r->user, $r->id);
        $in = $r->validate(['body' => 'required|string:4000', 'internal' => 'bool']);
        $internal = Access::isTenant($r->user) ? 0 : (int) ($in['internal'] ?? 0);
        $id = Db::insert('request_comments', ['request_id' => $r->id, 'user_id' => $r->user['id'], 'body' => $in['body'], 'internal' => $internal]);
        if (Access::isTenant($r->user)) {
            Notify::staff((int) $q['building_id'], 'New comment on a request', "{$q['title']}: {$in['body']}", "/maintenance/{$r->id}");
            if ($q['assigned_to']) Notify::user((int) $q['assigned_to'], 'New comment on your job', $q['title'], "/maintenance/{$r->id}");
        } elseif (!$internal && $q['tenant_id']) {
            Notify::tenant((int) $q['tenant_id'], 'New reply on your request', "{$q['title']}: {$in['body']}", "/maintenance/{$r->id}");
        }
        return ['id' => $id];
    }

    public static function invoice(Request $r): array
    {
        $q = self::find($r->user, $r->id);
        $id = Db::tx(function () use ($q) {
            $row = Db::one('SELECT * FROM requests WHERE id = ? FOR UPDATE', [$q['id']]);
            if ($row['invoice_id']) throw HttpError::invalid('This request is already billed.');
            if ($row['charge_to'] !== 'tenant' || !$row['tenant_id'] || (float) $row['cost'] <= 0) throw HttpError::invalid('Set a cost and charge it to the tenant first.');
            $cents = Money::cents($row['cost']);
            $lease = Db::value('SELECT id FROM leases WHERE tenant_id = ? AND unit_id <=> ? ORDER BY id DESC LIMIT 1', [$row['tenant_id'], $row['unit_id']]);
            $id = Billing::createInvoice(
                ['building_id' => $row['building_id'], 'tenant_id' => $row['tenant_id'], 'lease_id' => $lease, 'kind' => 'maintenance', 'issue_date' => date('Y-m-d'), 'due_date' => date('Y-m-d', strtotime('+14 days'))],
                [['description' => "Maintenance: {$row['title']}", 'quantity' => 1, 'rate' => Money::str($cents), 'amount' => $cents]]
            );
            Db::update('requests', (int) $row['id'], ['invoice_id' => $id]);
            return $id;
        });
        Audit::log($r->user, 'bill', 'request', $r->id, ['invoice_id' => $id]);
        return ['invoice_id' => $id];
    }

    public static function technicians(Request $r): array
    {
        Access::building($r->user, $r->int('building_id'));
        return Db::all("SELECT u.id, u.name FROM users u JOIN building_staff s ON s.user_id = u.id WHERE s.building_id = ? AND u.role = 'technician' AND u.status <> 'disabled' ORDER BY u.name", [$r->int('building_id')]);
    }

    public static function preventive(Request $r): array
    {
        [$where, $params] = Access::scope($r->user, 'p', $r->int('building_id'), false);
        return Db::all("SELECT p.*, b.name AS building_name, (p.next_due < CURDATE()) AS late FROM preventive_tasks p JOIN buildings b ON b.id = p.building_id WHERE $where ORDER BY p.next_due", $params);
    }

    public static function createPreventive(Request $r): array
    {
        $in = $r->validate(['building_id' => 'required|int', 'title' => 'required|string:160', 'category' => 'required|in:' . self::CATEGORIES, 'frequency_days' => 'required|int:1', 'next_due' => 'required|date']);
        Access::building($r->user, (int) $in['building_id']);
        return ['id' => Db::insert('preventive_tasks', $in)];
    }

    public static function done(Request $r): array
    {
        $task = Db::find('preventive_tasks', $r->id, 'Task');
        Access::row($r->user, $task, 'Task');
        Db::run('UPDATE preventive_tasks SET last_done = CURDATE(), next_due = DATE_ADD(CURDATE(), INTERVAL frequency_days DAY) WHERE id = ?', [$r->id]);
        Audit::log($r->user, 'done', 'preventive', $r->id);
        return ['id' => $r->id];
    }

    public static function deletePreventive(Request $r): array
    {
        $task = Db::find('preventive_tasks', $r->id, 'Task');
        Access::row($r->user, $task, 'Task');
        Db::run('DELETE FROM preventive_tasks WHERE id = ?', [$r->id]);
        return ['ok' => true];
    }

    public static function delete(Request $r): array
    {
        $q = self::find($r->user, $r->id);
        if ($q['invoice_id']) throw HttpError::invalid('This request has been billed. Void the bill first.');
        Removal::run(fn () => Removal::request($r->id));
        Audit::log($r->user, 'delete', 'request', $r->id, ['title' => $q['title']]);
        return ['ok' => true];
    }
}
