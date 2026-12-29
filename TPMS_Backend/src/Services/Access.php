<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\{Db, HttpError};

/** The single place that decides which buildings and tenants a user may see. */
final class Access
{
    public static function isTenant(array $u): bool { return in_array($u['role'], ['tenant_admin', 'tenant_user'], true); }

    /** @return int[] ids of the buildings the user belongs to */
    public static function buildingIds(array $u): array
    {
        $sql = match ($u['role']) {
            'super_admin' => 'SELECT id FROM buildings',
            'owner' => 'SELECT id FROM buildings WHERE owner_id = ?',
            'manager', 'technician' => 'SELECT building_id FROM building_staff WHERE user_id = ?',
            default => 'SELECT building_id FROM tenants WHERE id = ?',
        };
        $params = $u['role'] === 'super_admin' ? [] : [self::isTenant($u) ? $u['tenant_id'] : $u['id']];
        return array_map('intval', Db::run($sql, $params)->fetchAll(\PDO::FETCH_COLUMN));
    }

    public static function building(array $u, int $buildingId): void
    {
        if (!in_array($buildingId, self::buildingIds($u), true)) throw HttpError::notFound('Building');
    }

    /** Guard a row that has building_id (and possibly tenant_id). Missing and hidden look the same. */
    public static function row(array $u, array $row, string $label = 'Record'): void
    {
        $visible = in_array((int) $row['building_id'], self::buildingIds($u), true)
            && (!self::isTenant($u) || (int) ($row['tenant_id'] ?? 0) === (int) $u['tenant_id']);
        if (!$visible) throw HttpError::notFound($label);
    }

    public static function billing(array $u): void
    {
        if ($u['role'] === 'technician' || ($u['role'] === 'tenant_user' && !$u['can_view_bills'])) throw HttpError::forbidden();
    }

    /**
     * WHERE clause limiting a list to what the user may see, optionally narrowed by a building filter.
     * @return array{0:string,1:array}
     */
    public static function scope(array $u, string $alias, int $buildingFilter = 0, bool $hasTenant = true): array
    {
        $ids = self::buildingIds($u);
        if ($buildingFilter) $ids = array_values(array_intersect($ids, [$buildingFilter]));
        if (!$ids) return ['1 = 0', []];
        $sql = "$alias.building_id IN (" . implode(',', array_fill(0, count($ids), '?')) . ')';
        if ($hasTenant && self::isTenant($u)) {
            $sql .= " AND $alias.tenant_id = ?";
            $ids[] = (int) $u['tenant_id'];
        }
        return [$sql, $ids];
    }
}
