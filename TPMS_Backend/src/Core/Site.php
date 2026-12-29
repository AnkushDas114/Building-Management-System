<?php
declare(strict_types=1);
namespace App\Core;

/** Where the website (frontend) is. Needed for the links in invitation and password emails. */
final class Site
{
    public const DOMAIN = 'talentshapersorbit.com';

    /** "app_url" of config.php, else where the Super Admin last signed in, else the main domain. */
    public static function url(): string
    {
        $url = Config::get('app_url') ?: Db::value("SELECT value FROM settings WHERE name = 'site_url'");
        return rtrim((string) ($url ?: 'https://' . self::DOMAIN), '/');
    }

    /**
     * Called only after a correct Super Admin password. The address must never be taken from any other request:
     * a stranger could then have password links sent out that lead to their own website.
     */
    public static function remember(string $origin): void
    {
        if (!preg_match('#^https://[a-z0-9.-]+$#Di', $origin)) return;   // not the mobile app or a local copy
        Db::run("INSERT INTO settings (name, value) VALUES ('site_url', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)", [$origin]);
    }

    /** May this website call the API from another address? */
    public static function isOurs(string $origin): bool
    {
        return $origin !== '' && ($origin === rtrim((string) Config::get('app_url'), '/')
            || preg_match('#^https://([a-z0-9-]+\.)*' . preg_quote(self::DOMAIN) . '$#D', $origin) === 1);
    }
}
