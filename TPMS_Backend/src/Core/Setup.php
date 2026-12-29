<?php
declare(strict_types=1);
namespace App\Core;

/** Applies new files from src/migrations and creates the first administrator. Runs on every request; usually one small query. */
final class Setup
{
    /** @return string[] what was done */
    public static function run(): array
    {
        $files = [];
        foreach (glob(dirname(__DIR__) . '/migrations/*.sql') ?: [] as $file) $files[basename($file)] = $file;
        $log = array_diff_key($files, self::applied() ?? []) ? Db::locked('setup', 60, fn () => self::migrate($files)) : [];
        if ($log === null) throw new HttpError(503, 'The database is being set up. Try again in a minute.');
        if ((string) Config::get('admin.email', '') !== '' && !Db::value('SELECT 1 FROM users LIMIT 1')) {
            Db::locked('setup', 60, function () use (&$log) {
                if (Db::value('SELECT 1 FROM users LIMIT 1')) return;
                $log[] = self::createAdmin();
            });
        }
        return $log;
    }

    /** Names of applied migrations, or null when the database is new. */
    private static function applied(): ?array
    {
        try {
            return array_flip(array_column(Db::all('SELECT name FROM schema_migrations'), 'name'));
        } catch (\PDOException $e) {
            if ($e->getCode() === '42S02') return null;
            throw $e;
        }
    }

    private static function migrate(array $files): array
    {
        $done = self::applied();   // again, now that no other request is doing this
        if ($done === null) {
            if (Db::run('SHOW TABLES')->fetch()) {
                throw new HttpError(503, 'The database in config/config.php already contains other tables. Create an empty database for this application.');
            }
            Db::pdo()->exec('CREATE TABLE schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
            $done = [];
        }
        $log = [];
        foreach ($files as $name => $file) {
            if (isset($done[$name])) continue;
            // MySQL cannot roll back table changes, so every statement is remembered: after an interruption it continues there.
            $statements = array_values(array_filter(array_map('trim', explode(";\n", file_get_contents($file) . "\n"))));
            foreach ($statements as $i => $sql) {
                if (isset($done["$name#$i"])) continue;
                Db::pdo()->exec($sql);
                Db::insert('schema_migrations', ['name' => "$name#$i"]);
            }
            Db::insert('schema_migrations', ['name' => $name]);
            Db::run('DELETE FROM schema_migrations WHERE name LIKE ?', ["$name#%"]);
            $log[] = "Applied $name";
        }
        return $log;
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
