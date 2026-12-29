<?php
declare(strict_types=1);
namespace App\Core;

use PDO;

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        return self::$pdo ??= self::connect();
    }

    private static function connect(): PDO
    {
        $name = (string) Config::get('db.name');
        if (!preg_match('/^[A-Za-z0-9_-]+$/D', $name)) throw new HttpError(503, 'The database name in config/config.php may only contain letters, digits, hyphens and underscores.');
        try {
            $pdo = self::open(";dbname=$name");
        } catch (\PDOException $e) {
            if ((int) $e->getCode() !== 1049) throw $e;   // 1049 = unknown database
            $pdo = self::open('');
            $pdo->exec("CREATE DATABASE IF NOT EXISTS `$name` CHARACTER SET utf8mb4");
            $pdo->exec("USE `$name`");
        }
        $pdo->exec("SET time_zone = '" . date('P') . "'");
        return $pdo;
    }

    private static function open(string $suffix): PDO
    {
        return new PDO(
            sprintf('mysql:host=%s;port=%d;charset=utf8mb4%s', Config::get('db.host', 'localhost'), Config::get('db.port', 3306), $suffix),
            (string) Config::get('db.user'),
            (string) Config::get('db.pass'),
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]
        );
    }

    /** Runs $fn while no other request holds the same lock. Returns null if it is still taken after $wait seconds. */
    public static function locked(string $name, int $wait, callable $fn): mixed
    {
        $lock = "bms_{$name}_" . md5((string) Config::get('db.name'));   // locks are shared by the whole MySQL server
        if ((int) self::value('SELECT GET_LOCK(?, ?)', [$lock, $wait]) !== 1) return null;
        try {
            return $fn();
        } finally {
            self::value('SELECT RELEASE_LOCK(?)', [$lock]);
        }
    }

    public static function run(string $sql, array $params = []): \PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        $st->execute(array_map(fn ($v) => is_bool($v) ? (int) $v : $v, array_values($params)));
        return $st;
    }

    public static function all(string $sql, array $params = []): array { return self::run($sql, $params)->fetchAll(); }
    public static function one(string $sql, array $params = []): ?array { return self::run($sql, $params)->fetch() ?: null; }
    public static function value(string $sql, array $params = []): mixed
    {
        $v = self::run($sql, $params)->fetchColumn();
        return $v === false ? null : $v;
    }

    /** Table and column names always come from code, never from request input. */
    public static function insert(string $table, array $data): int
    {
        $cols = implode(',', array_keys($data));
        $marks = implode(',', array_fill(0, count($data), '?'));
        self::run("INSERT INTO $table ($cols) VALUES ($marks)", $data);
        return (int) self::pdo()->lastInsertId();
    }

    public static function update(string $table, int $id, array $data): void
    {
        if (!$data) return;
        $set = implode(',', array_map(fn ($c) => "$c = ?", array_keys($data)));
        self::run("UPDATE $table SET $set WHERE id = ?", [...array_values($data), $id]);
    }

    public static function find(string $table, int $id, string $label = 'Record'): array
    {
        return self::one("SELECT * FROM $table WHERE id = ?", [$id]) ?? throw HttpError::notFound($label);
    }

    public static function tx(callable $fn): mixed
    {
        $pdo = self::pdo();
        if ($pdo->inTransaction()) return $fn();
        $pdo->beginTransaction();
        try {
            $result = $fn();
            $pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }
}
