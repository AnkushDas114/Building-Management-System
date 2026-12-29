<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, HttpError, Money, Request};
use App\Services\{Access, Audit, Removal};

final class People
{
    private const TENANT = [
        'name' => 'required|string:150', 'type' => 'required|in:company,person', 'contact_name' => 'string:120', 'email' => 'required|email',
        'phone' => 'phone', 'id_number' => 'string:80', 'address' => 'string:255', 'status' => 'in:active,inactive',
    ];

    /** Which user accounts may the current user manage? */
    private static function userScope(array $me): array
    {
        if ($me['role'] === 'super_admin') return ['1 = 1', []];
        if ($me['role'] === 'tenant_admin') return ['u.tenant_id = ?', [$me['tenant_id']]];
        $ids = implode(',', Access::buildingIds($me) ?: [0]);
        return ["u.tenant_id IN (SELECT id FROM tenants WHERE building_id IN ($ids))", []];
    }

    private static function manageable(array $me, int $userId): array
    {
        [$where, $params] = self::userScope($me);
        return Db::one("SELECT u.* FROM users u WHERE $where AND u.id = ?", [...$params, $userId]) ?? throw HttpError::notFound('User');
    }

    /** Managers and technicians who can be assigned to a building. */
    public static function staffAccounts(Request $r): array
    {
        return Db::all("SELECT id, name, role FROM users WHERE role IN ('manager','technician') AND status <> 'disabled' ORDER BY name");
    }

    public static function users(Request $r): array
    {
        [$where, $params] = self::userScope($r->user);
        if ($r->int('tenant_id')) { $where .= ' AND u.tenant_id = ?'; $params[] = $r->int('tenant_id'); }
        return Db::all(
            "SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.tenant_id, u.can_view_bills, t.name AS tenant_name
             FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id WHERE $where ORDER BY u.name",
            $params
        );
    }

    public static function createUser(Request $r): array
    {
        $data = $r->validate([
            'name' => 'required|string:120', 'email' => 'required|email', 'phone' => 'phone',
            'role' => 'required|in:super_admin,owner,manager,technician,tenant_admin,tenant_user', 'tenant_id' => 'int', 'can_view_bills' => 'bool',
        ]);
        $me = $r->user;
        $tenantRole = in_array($data['role'], ['tenant_admin', 'tenant_user'], true);
        if ($me['role'] !== 'super_admin' && !$tenantRole) throw HttpError::forbidden();
        if ($me['role'] === 'tenant_admin') $data['tenant_id'] = $me['tenant_id'];
        if ($tenantRole) {
            if (empty($data['tenant_id'])) throw HttpError::invalid('Choose the tenant.', ['tenant_id' => 'Required for tenant users.']);
            $tenant = Db::find('tenants', (int) $data['tenant_id'], 'Tenant');
            if (in_array($me['role'], ['manager', 'owner'], true)) Access::row($me, $tenant, 'Tenant');
        } else {
            $data['tenant_id'] = null;
        }
        $data['email'] = strtolower($data['email']);
        $data['can_view_bills'] ??= 1;
        if (Db::value('SELECT 1 FROM users WHERE email = ?', [$data['email']])) {
            throw HttpError::invalid('An account with this email already exists.', ['email' => 'Already in use.']);
        }
        $id = Db::insert('users', $data);
        $url = Auth::sendLink($id);
        Audit::log($me, 'create', 'user', $id, $data);
        return ['id' => $id] + ($me['role'] === 'super_admin' ? ['invite_url' => $url] : []);
    }

    public static function updateUser(Request $r): array
    {
        $target = self::manageable($r->user, $r->id);
        $data = $r->validate(['name' => 'required|string:120', 'phone' => 'phone', 'status' => 'in:active,disabled', 'can_view_bills' => 'bool', 'role' => 'in:tenant_admin,tenant_user'], true);
        if ($r->id === (int) $r->user['id'] && (isset($data['status']) || isset($data['role']))) throw HttpError::invalid('You cannot change your own role or status.');
        if (isset($data['role']) && !$target['tenant_id']) unset($data['role']);
        if (($data['status'] ?? '') === 'active' && !$target['password_hash']) $data['status'] = 'invited';
        Db::update('users', $r->id, $data);
        if (($data['status'] ?? '') === 'disabled') {
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$r->id]);
            Db::run('DELETE FROM user_tokens WHERE user_id = ?', [$r->id]);
        }
        Audit::log($r->user, 'update', 'user', $r->id, $data);
        return ['id' => $r->id];
    }

    public static function invite(Request $r): array
    {
        $target = self::manageable($r->user, $r->id);
        if ($target['status'] === 'disabled') throw HttpError::invalid('Enable the account first.');
        $url = Auth::sendLink($r->id);
        Audit::log($r->user, 'invite', 'user', $r->id);
        return ['ok' => true] + ($r->user['role'] === 'super_admin' ? ['invite_url' => $url] : []);
    }

    public static function tenants(Request $r): array
    {
        [$where, $params] = Access::scope($r->user, 't', $r->int('building_id'), false);
        if (Access::isTenant($r->user)) { $where .= ' AND t.id = ?'; $params[] = $r->user['tenant_id']; }
        return Db::all(
            "SELECT t.*, b.name AS building_name, b.currency,
               (SELECT GROUP_CONCAT(u.number ORDER BY u.number SEPARATOR ', ') FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.tenant_id = t.id AND " . Property::current('l') . ") AS units,
               (SELECT COALESCE(SUM(i.total - i.paid - i.credited),0) FROM invoices i WHERE i.tenant_id = t.id AND i.status IN ('issued','partial')) AS balance
             FROM tenants t JOIN buildings b ON b.id = t.building_id WHERE $where ORDER BY t.name",
            $params
        );
    }

    private static function find(Request $r): array
    {
        $t = Db::find('tenants', $r->id, 'Tenant');
        Access::row($r->user, ['building_id' => $t['building_id'], 'tenant_id' => $t['id']], 'Tenant');
        return $t;
    }

    public static function tenant(Request $r): array
    {
        $t = self::find($r);
        $b = Db::find('buildings', (int) $t['building_id']);
        $balance = Money::cents(Db::value("SELECT COALESCE(SUM(total - paid - credited),0) FROM invoices WHERE tenant_id = ? AND status IN ('issued','partial')", [$r->id]));
        $advance = Money::cents(Db::value('SELECT COALESCE(SUM(amount),0) FROM payments WHERE tenant_id = ?', [$r->id]))
            - Money::cents(Db::value('SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE p.tenant_id = ?', [$r->id]));
        return $t + ['building_name' => $b['name'], 'currency' => $b['currency'], 'balance' => Money::str($balance), 'advance' => Money::str($advance)];
    }

    public static function createTenant(Request $r): array
    {
        $data = $r->validate(self::TENANT + ['building_id' => 'required|int']);
        Access::building($r->user, (int) $data['building_id']);
        $data['status'] ??= 'active';
        $id = Db::insert('tenants', $data);
        Audit::log($r->user, 'create', 'tenant', $id, $data);
        return ['id' => $id];
    }

    public static function updateTenant(Request $r): array
    {
        self::find($r);
        $data = $r->validate(self::TENANT, true);
        if (array_key_exists('status', $data) && !$data['status']) unset($data['status']);
        Db::update('tenants', $r->id, $data);
        if (($data['status'] ?? '') === 'inactive') {
            Db::run("UPDATE users SET status = 'disabled' WHERE tenant_id = ?", [$r->id]);
            Db::run('DELETE s FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.tenant_id = ?', [$r->id]);
        }
        Audit::log($r->user, 'update', 'tenant', $r->id, $data);
        return ['id' => $r->id];
    }

    public static function deleteTenant(Request $r): array
    {
        $t = self::find($r);
        Removal::run(fn () => Removal::tenant($r->id));
        Audit::log($r->user, 'delete', 'tenant', $r->id, ['name' => $t['name']]);
        return ['ok' => true];
    }

    public static function deleteUser(Request $r): array
    {
        $target = self::manageable($r->user, $r->id);
        if ($r->id === (int) $r->user['id']) throw HttpError::invalid('You cannot delete your own account.');
        Removal::run(fn () => Removal::user($r->id));
        Audit::log($r->user, 'delete', 'user', $r->id, ['email' => $target['email']]);
        return ['ok' => true];
    }
}
