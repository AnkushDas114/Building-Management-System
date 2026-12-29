<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\Db;

final class Audit
{
    public static function log(?array $user, string $action, string $entity, ?int $id = null, array $details = []): void
    {
        unset($details['password'], $details['token']);
        Db::insert('audit_log', [
            'user_id' => $user['id'] ?? null, 'action' => $action, 'entity' => $entity, 'entity_id' => $id,
            'details' => $details ? mb_substr((string) json_encode($details), 0, 2000) : null,
        ]);
    }
}
