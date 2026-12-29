<?php
declare(strict_types=1);
require __DIR__ . '/../src/bootstrap.php';

use App\Core\Db;

Db::run('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
foreach (glob(__DIR__ . '/../database/migrations/*.sql') as $file) {
    $name = basename($file);
    if (Db::value('SELECT 1 FROM schema_migrations WHERE name = ?', [$name])) continue;
    foreach (array_filter(array_map('trim', explode(";\n", file_get_contents($file) . "\n"))) as $sql) {
        Db::pdo()->exec($sql);
    }
    Db::insert('schema_migrations', ['name' => $name]);
    echo "Applied $name\n";
}
