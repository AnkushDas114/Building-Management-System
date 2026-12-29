<?php
declare(strict_types=1);
namespace App\Core;

/** Server-side sessions; the browser only holds a random token in an HttpOnly cookie. */
final class Auth
{
    private const COOKIE = 'bms_session';
    private const HOURS = 12;

    public static function user(): ?array
    {
        $token = $_COOKIE[self::COOKIE] ?? '';
        if ($token === '') return null;
        return Db::one(
            "SELECT u.id, u.name, u.email, u.phone, u.role, u.tenant_id, u.can_view_bills
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ? AND s.expires_at > NOW() AND u.status = 'active'",
            [hash('sha256', $token)]
        );
    }

    public static function login(int $userId): void
    {
        $token = bin2hex(random_bytes(32));
        Db::insert('sessions', [
            'token_hash' => hash('sha256', $token),
            'user_id' => $userId,
            'expires_at' => date('Y-m-d H:i:s', time() + self::HOURS * 3600),
        ]);
        self::cookie($token, time() + self::HOURS * 3600);
    }

    public static function logout(): void
    {
        if (!empty($_COOKIE[self::COOKIE])) {
            Db::run('DELETE FROM sessions WHERE token_hash = ?', [hash('sha256', $_COOKIE[self::COOKIE])]);
        }
        self::cookie('', 1);
    }

    private static function cookie(string $value, int $expires): void
    {
        setcookie(self::COOKIE, $value, [
            'expires' => $expires, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict',
            'secure' => str_starts_with((string) getenv('APP_URL'), 'https://'),
        ]);
    }
}
