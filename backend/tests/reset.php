<?php
require __DIR__ . '/../src/bootstrap.php';
use App\Core\Db;

if (!str_ends_with((string) getenv('DB_NAME'), '_test')) exit("Refusing to reset a non-test database.\n");
Db::pdo()->exec('SET FOREIGN_KEY_CHECKS = 0');
foreach (Db::run('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $t) Db::pdo()->exec("DROP TABLE `$t`");
