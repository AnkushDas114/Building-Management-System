<?php
declare(strict_types=1);
namespace App\Core;

/** Compares schema.php with the database, creates whatever is missing and the first administrator. Drops nothing but the tables of the old TPMS, see OldTpms. */
final class Setup
{
    /** Runs on every request; usually two small queries. @return string[] what was done */
    public static function run(): array
    {
        $log = self::storedHash() === self::hash() ? [] : self::provision();
        if ((string) Config::get('admin.email', '') !== '' && !Db::value('SELECT 1 FROM users LIMIT 1')) {
            Db::locked('setup', 60, function () use (&$log) {
                if (!Db::value('SELECT 1 FROM users LIMIT 1')) $log[] = self::createAdmin();
            });
        }
        return $log;
    }

    /** Was this error caused by a table or column that does not exist? */
    public static function isMissing(\Throwable $e): bool
    {
        return $e instanceof \PDOException && in_array($e->getCode(), ['42S02', '42S22'], true);
    }

    /** Full comparison, whether or not schema.php changed. @return string[] what was created */
    public static function provision(): array
    {
        $log = Db::locked('setup', 60, function () {
            $schema = require dirname(__DIR__) . '/schema.php';
            $have = self::columns();
            if (!self::isOurs($have) && OldTpms::remove($have)) $have = self::columns();
            self::refuseForeignTables($schema, $have);
            $log = self::create($schema, $have);
            if ($log) error_log('BMS database set up: ' . implode(', ', $log));
            Db::pdo()->exec('CREATE TABLE IF NOT EXISTS bms_schema (id INT NOT NULL PRIMARY KEY, hash CHAR(64) NOT NULL, applied_at DATETIME NOT NULL)');
            Db::run('REPLACE INTO bms_schema (id, hash, applied_at) VALUES (1, ?, NOW())', [self::hash()]);
            return $log;
        });
        return $log ?? throw new HttpError(503, 'The database is being set up. Try again in a minute.');
    }

    private static function hash(): string { return hash_file('sha256', dirname(__DIR__) . '/schema.php'); }

    private static function storedHash(): ?string
    {
        try {
            return Db::value('SELECT hash FROM bms_schema WHERE id = 1');
        } catch (\PDOException $e) {
            if (self::isMissing($e)) return null;
            throw $e;
        }
    }

    /** @return array<string, array<string, true>> existing columns by table */
    private static function columns(): array
    {
        $have = [];
        foreach (Db::all('SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE()') as $r) $have[$r['t']][$r['c']] = true;
        return $have;
    }

    private static function isOurs(array $have): bool
    {
        return isset($have['bms_schema']) || isset($have['power_accounts']) || isset($have['reminder_log']);
    }

    /** Tables of another application may be in the same database, but not under the names used here: they would get mixed up. */
    private static function refuseForeignTables(array $schema, array $have): void
    {
        $same = array_keys(array_intersect_key($have, $schema));
        if ($same && !self::isOurs($have)) {
            throw new HttpError(503, 'The database in config/config.php belongs to another application: it already has the tables ' . implode(', ', $same) . '. Nothing was changed. Create an empty database for this application.');
        }
    }

    private static function create(array $schema, array $have): array
    {
        $log = [];
        $list = fn (array $columns) => '(' . implode(', ', array_map(fn ($c) => "`$c`", $columns)) . ')';

        // 1. Tables and columns
        foreach ($schema as $table => $def) {
            if (!isset($have[$table])) {
                $parts = [];
                foreach ($def['columns'] as $name => $type) $parts[] = "`$name` $type";
                $parts[] = 'PRIMARY KEY ' . $list($def['primary']);
                foreach ($def['unique'] ?? [] as $columns) $parts[] = 'UNIQUE KEY ' . $list($columns);
                foreach ($def['index'] ?? [] as $columns) $parts[] = 'KEY ' . $list($columns);
                Db::pdo()->exec("CREATE TABLE `$table` (" . implode(', ', $parts) . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
                $log[] = "table $table";
                continue;
            }
            $after = 'FIRST';
            foreach ($def['columns'] as $name => $type) {
                if (!isset($have[$table][$name])) {
                    $key = $def['primary'] === [$name] ? ' PRIMARY KEY' : '';
                    $sql = "ALTER TABLE `$table` ADD COLUMN `$name` ";
                    // Existing rows can make NOT NULL impossible, e.g. for dates.
                    $log[] = self::attempt("$sql$type$key $after", "column $table.$name", $sql . str_replace('NOT NULL', 'NULL', $type) . " $after");
                }
                $after = "AFTER `$name`";
            }
        }

        // 2. Indexes, then foreign keys once every table exists. Existing rows can make these impossible
        // (duplicates, orphans): that is logged and the application keeps running.
        $indexes = [];
        foreach (Db::all('SELECT table_name AS t, index_name AS n, non_unique AS nu, column_name AS c FROM information_schema.statistics WHERE table_schema = DATABASE() ORDER BY table_name, index_name, seq_in_index') as $r) {
            $indexes[$r['t']][$r['n']]['unique'] = !$r['nu'];
            $indexes[$r['t']][$r['n']]['columns'][] = $r['c'];
        }
        $foreign = [];
        foreach (Db::all('SELECT table_name AS t, column_name AS c, referenced_table_name AS r FROM information_schema.key_column_usage WHERE table_schema = DATABASE() AND referenced_table_name IS NOT NULL') as $r) $foreign["{$r['t']}.{$r['c']}.{$r['r']}"] = true;
        foreach ($schema as $table => $def) {
            foreach (['unique' => 'UNIQUE KEY', 'index' => 'KEY'] as $kind => $sql) {
                foreach ($def[$kind] ?? [] as $columns) {
                    $found = array_filter($indexes[$table] ?? [], fn ($i) => $i['columns'] === $columns && ($kind === 'index' || $i['unique']));
                    if (!$found) $log[] = self::attempt("ALTER TABLE `$table` ADD $sql " . $list($columns), "index $table" . $list($columns));
                }
            }
        }
        foreach ($schema as $table => $def) {
            foreach ($def['foreign'] ?? [] as [$column, $target, $onDelete]) {
                if (isset($foreign["$table.$column.$target"])) continue;
                $log[] = self::attempt("ALTER TABLE `$table` ADD FOREIGN KEY (`$column`) REFERENCES `$target` (id) ON DELETE $onDelete", "foreign key $table.$column");
            }
        }
        return $log;
    }

    private static function attempt(string $sql, string $label, ?string $otherwise = null): string
    {
        try {
            Db::pdo()->exec($sql);
            return $label;
        } catch (\PDOException $e) {
            if ($otherwise !== null) return self::attempt($otherwise, "$label (empty allowed)");
            return "FAILED $label: " . $e->getMessage();
        }
    }

    private static function createAdmin(): string
    {
        $email = strtolower(trim((string) Config::get('admin.email')));
        $password = (string) Config::get('admin.password', '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) throw new HttpError(503, 'Setup incomplete: admin.email in config/config.php is not a valid email address.');
        if (mb_strlen($password) < 10) throw new HttpError(503, 'Setup incomplete: admin.password in config/config.php needs at least 10 characters.');
        Db::insert('users', [
            'name' => (string) Config::get('admin.name', 'Administrator'), 'email' => $email, 'role' => 'super_admin',
            'password_hash' => password_hash($password, PASSWORD_DEFAULT), 'status' => 'active',
        ]);
        return "Created administrator $email";
    }
}
