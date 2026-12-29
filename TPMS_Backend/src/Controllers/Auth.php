<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Auth as Session, Db, HttpError, Request, Site};
use App\Services\{Audit, Notify};

final class Auth
{
    private static function publicUser(int $id): array
    {
        return Db::one(
            'SELECT u.id, u.name, u.email, u.phone, u.role, u.tenant_id, u.can_view_bills, t.name AS tenant_name
             FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id WHERE u.id = ?',
            [$id]
        );
    }

    public static function login(Request $r): array
    {
        $in = $r->validate(['email' => 'required|email', 'password' => 'required|string:200']);
        $email = strtolower($in['email']);
        $ip = $_SERVER['REMOTE_ADDR'] ?? '';
        $fails = (int) Db::value('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND ip = ? AND created_at > NOW() - INTERVAL 15 MINUTE', [$email, $ip]);
        if ($fails >= 5) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
        $user = Db::one('SELECT * FROM users WHERE email = ?', [$email]);
        if (empty($user['password_hash'])) {
            password_hash($in['password'], PASSWORD_DEFAULT);   // same work as a real check
            $valid = false;
        } else {
            $valid = password_verify($in['password'], $user['password_hash']) && $user['status'] === 'active';
        }
        if (!$valid) {
            Db::insert('login_attempts', ['email' => $email, 'ip' => $ip]);
            throw new HttpError(401, 'Email or password is incorrect.');
        }
        Db::run('DELETE FROM login_attempts WHERE email = ?', [$email]);
        Session::login((int) $user['id']);
        if ($user['role'] === 'super_admin') Site::remember($_SERVER['HTTP_ORIGIN'] ?? '');
        return self::publicUser((int) $user['id']);
    }

    public static function logout(Request $r): array
    {
        Session::logout();
        return ['ok' => true];
    }

    public static function me(Request $r): array { return self::publicUser((int) $r->user['id']); }

    /** Creates a single-use link and emails it. Earlier links stop working. */
    public static function sendLink(int $userId, bool $isReset = false): string
    {
        $user = Db::find('users', $userId, 'User');
        $token = bin2hex(random_bytes(32));
        Db::run('DELETE FROM user_tokens WHERE user_id = ?', [$userId]);
        Db::insert('user_tokens', ['user_id' => $userId, 'token_hash' => hash('sha256', $token), 'expires_at' => date('Y-m-d H:i:s', time() + ($isReset ? 3600 : 7 * 86400))]);
        $url = Site::url() . "/invite?token=$token";
        $subject = $isReset ? 'Reset your password' : 'Your building portal account';
        $intro = $isReset ? 'Use this link within one hour to choose a new password:' : 'An account has been created for you. Choose your password here (valid for 7 days):';
        Notify::email($user['email'], $subject, "Hello {$user['name']},\n\n$intro\n$url\n");
        return $url;
    }

    public static function forgot(Request $r): array
    {
        $in = $r->validate(['email' => 'required|email']);
        $user = Db::one("SELECT id FROM users WHERE email = ? AND status = 'active'", [strtolower($in['email'])]);
        if ($user && !Db::value('SELECT 1 FROM user_tokens WHERE user_id = ? AND expires_at > NOW() + INTERVAL 58 MINUTE AND expires_at <= NOW() + INTERVAL 1 HOUR', [$user['id']])) {
            self::sendLink((int) $user['id'], true);
        }
        return ['ok' => true];   // same answer whether or not the account exists
    }

    public static function setPassword(Request $r): array
    {
        $in = $r->validate(['token' => 'required|string:100', 'password' => 'required|string:200']);
        if (mb_strlen($in['password']) < 10) throw HttpError::invalid('Use at least 10 characters.', ['password' => 'Use at least 10 characters.']);
        return Db::tx(function () use ($in) {
            $row = Db::one(
                "SELECT t.* FROM user_tokens t JOIN users u ON u.id = t.user_id
                 WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > NOW() AND u.status <> 'disabled' FOR UPDATE",
                [hash('sha256', $in['token'])]
            ) ?? throw HttpError::invalid('This link is invalid or has expired. Ask for a new one.');
            Db::update('users', (int) $row['user_id'], ['password_hash' => password_hash($in['password'], PASSWORD_DEFAULT), 'status' => 'active']);
            Db::run('UPDATE user_tokens SET used_at = NOW() WHERE id = ?', [$row['id']]);
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$row['user_id']]);
            return ['ok' => true];
        });
    }

    public static function profile(Request $r): array
    {
        $in = $r->validate(['name' => 'required|string:120', 'phone' => 'phone', 'current_password' => 'string:200', 'new_password' => 'string:200']);
        $id = (int) $r->user['id'];
        $data = ['name' => $in['name'], 'phone' => $in['phone'] ?? null];
        if (!empty($in['new_password'])) {
            $hash = Db::value('SELECT password_hash FROM users WHERE id = ?', [$id]);
            if (!password_verify((string) ($in['current_password'] ?? ''), (string) $hash)) {
                throw HttpError::invalid('Current password is incorrect.', ['current_password' => 'Incorrect.']);
            }
            if (mb_strlen($in['new_password']) < 10) throw HttpError::invalid('Use at least 10 characters.', ['new_password' => 'Use at least 10 characters.']);
            $data['password_hash'] = password_hash($in['new_password'], PASSWORD_DEFAULT);
        }
        Db::update('users', $id, $data);
        if (isset($data['password_hash'])) {
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$id]);
            Session::login($id);
            Audit::log($r->user, 'password_change', 'user', $id);
        }
        return self::publicUser($id);
    }
}
