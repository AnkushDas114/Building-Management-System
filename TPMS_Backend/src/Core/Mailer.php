<?php
declare(strict_types=1);
namespace App\Core;

/** Sends one text email: through SMTP when config.php has a mail host, otherwise with PHP's mail(). */
final class Mailer
{
    public static function send(string $to, string $subject, string $body): void
    {
        $host = (string) Config::get('mail.host', '');
        $domain = preg_replace('/^www\./', '', (string) parse_url((string) Config::get('app_url'), PHP_URL_HOST)) ?: 'localhost';
        $from = (string) (Config::get('mail.from') ?: Config::get('mail.user') ?: "no-reply@$domain");
        $to = str_replace(["\r", "\n", '<', '>'], '', $to);
        $encode = fn (string $s) => '=?UTF-8?B?' . base64_encode(preg_replace('/[\r\n]+/', ' ', $s)) . '?=';
        $headers = [
            'From' => $encode((string) Config::get('mail.from_name', 'Building Management')) . " <$from>",
            'Date' => date(DATE_RFC2822), 'Message-ID' => '<' . bin2hex(random_bytes(12)) . "@$domain>", 'MIME-Version' => '1.0',
            'Content-Type' => 'text/plain; charset=UTF-8', 'Content-Transfer-Encoding' => 'base64',
        ];
        $body = chunk_split(base64_encode($body));
        if ($host === '') {
            if (!function_exists('mail') || !@mail($to, $encode($subject), $body, $headers, '-f' . $from)) {
                throw new \RuntimeException('The server could not send the email. Fill in "mail" in config/config.php.');
            }
            return;
        }
        $head = '';
        foreach ($headers + ['To' => "<$to>", 'Subject' => $encode($subject)] as $k => $v) $head .= "$k: $v\r\n";
        self::smtp($host, $from, $to, "$head\r\n$body");
    }

    private static function smtp(string $host, string $from, string $to, string $message): void
    {
        $port = (int) Config::get('mail.port', 465);
        $socket = @stream_socket_client(($port === 465 ? 'ssl' : 'tcp') . "://$host:$port", $code, $error, 10);
        if (!$socket) throw new \RuntimeException("The mail server $host:$port cannot be reached.");
        stream_set_timeout($socket, 10);
        $talk = function (?string $line, int $want, string $step) use ($socket): void {
            if ($line !== null) fwrite($socket, "$line\r\n");
            do { $answer = (string) fgets($socket, 1024); } while (isset($answer[3]) && $answer[3] === '-');
            if ((int) $answer !== $want) throw new \RuntimeException("Mail server refused, $step: " . trim($answer));
        };
        try {
            $me = preg_replace('/[^A-Za-z0-9.-]/', '', substr(strrchr($from, '@') ?: '@localhost', 1));
            $talk(null, 220, 'greeting');
            $talk("EHLO $me", 250, 'hello');
            if ($port !== 465 && Config::bool('mail.secure', true)) {
                $talk('STARTTLS', 220, 'encryption');
                if (!@stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new \RuntimeException('The mail server has no valid certificate.');
                $talk("EHLO $me", 250, 'hello');
            }
            if ((string) Config::get('mail.user', '') !== '') {
                $talk('AUTH LOGIN', 334, 'login');
                $talk(base64_encode((string) Config::get('mail.user')), 334, 'login');
                $talk(base64_encode((string) Config::get('mail.pass')), 235, 'login');
            }
            $talk("MAIL FROM:<$from>", 250, 'sender');
            $talk("RCPT TO:<$to>", 250, 'recipient');
            $talk('DATA', 354, 'data');
            $talk("$message\r\n.", 250, 'message');
            fwrite($socket, "QUIT\r\n");
        } finally {
            fclose($socket);
        }
    }
}
