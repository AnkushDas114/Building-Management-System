<?php
declare(strict_types=1);
namespace App\Core;

/** Server settings and secrets from config/config.php. The environment variable BMS_DB_HOST wins over "db.host". */
final class Config
{
    private static ?array $file = null;

    public static function get(string $path, mixed $default = null): mixed
    {
        $env = getenv('BMS_' . strtoupper(str_replace('.', '_', $path)));
        if ($env !== false) return $env;
        if (self::$file === null) {
            $file = dirname(__DIR__, 2) . '/config/config.php';
            self::$file = is_file($file) ? (array) require $file : [];
        }
        $value = self::$file;
        foreach (explode('.', $path) as $key) {
            if (!is_array($value) || !array_key_exists($key, $value)) return $default;
            $value = $value[$key];
        }
        return $value === 'CHANGE_ME' ? $default : $value;
    }

    public static function bool(string $path, bool $default): bool
    {
        return filter_var(self::get($path, $default), FILTER_VALIDATE_BOOLEAN);
    }

    public static function uploadDir(): string
    {
        return rtrim((string) self::get('upload_dir', dirname(__DIR__, 2) . '/storage/uploads'), '/');
    }

    /** Stops with a clear message while config.php is not filled in. */
    public static function assertReady(): void
    {
        $open = array_filter(['db.name', 'db.user', 'db.pass', 'app_url'], fn ($k) => self::get($k) === null);
        if ($open) throw new HttpError(503, 'Setup incomplete: open config/config.php on the server and fill in ' . implode(', ', $open) . '.');
    }
}
