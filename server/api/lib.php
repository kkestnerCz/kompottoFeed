<?php
declare(strict_types=1);

// Shared helpers: config, files, login and cleaning of incoming data.
// There is no database. Everything lives in one data folder with a random
// name, which install.php creates and config.php remembers.

const APP_ROOT = __DIR__ . '/..';
const CONFIG_FILE = APP_ROOT . '/config.php';
const COOKIE = 'kompotto';
const LOGIN_DAYS = 180;

final class ApiError extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

function config(): ?array
{
    static $config = false;
    if ($config === false) {
        $config = is_file(CONFIG_FILE) ? require CONFIG_FILE : null;
    }
    return is_array($config) ? $config : null;
}

function write_config(array $config): void
{
    $code = "<?php\n// Made by install.php. Never share or commit this file.\nreturn " . var_export($config, true) . ";\n";
    write_file(CONFIG_FILE, $code);
    if (function_exists('opcache_invalidate')) {
        @opcache_invalidate(CONFIG_FILE, true);
    }
}

function send_common_headers(): void
{
    header('Cache-Control: no-store, private');
    header('X-Robots-Tag: noindex, nofollow, noarchive');
    header('Referrer-Policy: no-referrer');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
}

// --- files -----------------------------------------------------------------

function data_path(string $name): string
{
    return APP_ROOT . '/' . config()['data'] . '/' . $name;
}

/** Writes a temporary file first, so a crash never leaves half a file. */
function write_file(string $path, string $content): void
{
    $temp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($temp, $content) !== strlen($content) || !@rename($temp, $path)) {
        @unlink($temp);
        throw new ApiError(500, 'The server could not save. Is the disk full or the folder read-only?');
    }
}

function read_json(string $name, array $default = []): array
{
    $path = data_path($name);
    if (!is_file($path)) {
        return $default;
    }
    $value = json_decode((string) file_get_contents($path), true);
    if (!is_array($value)) {
        // Going on would overwrite a damaged file with an empty one.
        throw new ApiError(500, "The data file $name is damaged.");
    }
    return $value;
}

function write_json(string $name, array $value): void
{
    write_file(data_path($name), json_encode(
        $value,
        JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE,
    ));
}

/** One change at a time: the phone and the AI may write at the same moment. */
function with_lock(callable $work): mixed
{
    $lock = fopen(data_path('.lock'), 'c');
    if (!$lock || !flock($lock, LOCK_EX)) {
        throw new ApiError(500, 'The server could not lock the data folder.');
    }
    try {
        return $work();
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

/** The log only grows: one JSON object per line, one file per month. */
function log_event(string $type, array $data = []): void
{
    $line = json_encode(
        ['at' => gmdate('c'), 'type' => $type] + $data,
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE,
    );
    file_put_contents(data_path('log/' . gmdate('Y-m') . '.jsonl'), $line . "\n", FILE_APPEND | LOCK_EX);
}

// --- login -----------------------------------------------------------------

function app_path(): string
{
    $dir = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/', 2));
    return rtrim($dir, '/') . '/';
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

function set_login_cookie(string $value, int $expires): void
{
    setcookie(COOKIE, $value, [
        'expires' => $expires,
        'path' => app_path(),
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function start_login(): void
{
    $token = bin2hex(random_bytes(32));
    $expires = time() + LOGIN_DAYS * 86400;
    $sessions = array_filter(read_json('sessions.json'), fn($until) => $until > time());
    $sessions[hash('sha256', $token)] = $expires;
    write_json('sessions.json', $sessions);
    set_login_cookie($token, $expires);
}

function is_logged_in(): bool
{
    $token = $_COOKIE[COOKIE] ?? '';
    if (!is_string($token) || $token === '') {
        return false;
    }
    return (read_json('sessions.json')[hash('sha256', $token)] ?? 0) > time();
}

function has_ai_key(): bool
{
    // Some hosts drop the Authorization header, so there is a second way.
    $key = $_SERVER['HTTP_X_KOMPOTTO_KEY'] ?? '';
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($key === '' && stripos($header, 'Bearer ') === 0) {
        $key = trim(substr($header, 7));
    }
    return $key !== '' && hash_equals(config()['key_hash'], hash('sha256', $key));
}

/** Slows down password guessing: 8 misses per address, 60 in all, in 15 minutes. */
function check_login_attempts(string $who): void
{
    $recent = array_filter(read_json('attempts.json'), fn($a) => $a['at'] > time() - 900);
    $mine = array_filter($recent, fn($a) => $a['who'] === $who);
    if (count($mine) >= 8 || count($recent) >= 60) {
        throw new ApiError(429, 'Too many wrong passwords. Try again in 15 minutes.');
    }
}

function visitor(): string
{
    return substr(hash('sha256', config()['key_hash'] . ($_SERVER['REMOTE_ADDR'] ?? '')), 0, 16);
}

function add_login_attempt(string $who): void
{
    $recent = array_filter(read_json('attempts.json'), fn($a) => $a['at'] > time() - 900);
    $recent[] = ['at' => time(), 'who' => $who];
    write_json('attempts.json', array_values($recent));
}

// --- cleaning incoming data --------------------------------------------------

/** Plain text on one line: no tags, no control characters, limited length. */
function clean_text(mixed $value, int $max): string
{
    if (!is_string($value) && !is_int($value) && !is_float($value)) {
        return '';
    }
    $text = mb_scrub((string) $value, 'UTF-8');
    $text = html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $text = (string) preg_replace('/[\p{C}\s]+/u', ' ', $text);
    return trim(mb_substr(trim($text), 0, $max));
}

/** Text a person typed: keeps < > and line breaks, React shows it as text. */
function clean_note(mixed $value, int $max): string
{
    if (!is_string($value)) {
        return '';
    }
    $text = str_replace("\r\n", "\n", mb_scrub($value, 'UTF-8'));
    $text = (string) preg_replace('/[^\P{C}\n\t]+/u', '', $text);
    return trim(mb_substr($text, 0, $max));
}

/** Only normal web addresses. Returns '' for anything else. */
function clean_url(mixed $value): string
{
    if (!is_string($value)) {
        return '';
    }
    $url = trim($value);
    if (strlen($url) > 2000 || preg_match('/[\s\x00-\x1f<>"\\\\]/', $url)) {
        return '';
    }
    $parts = parse_url($url);
    $scheme = strtolower($parts['scheme'] ?? '');
    if (!in_array($scheme, ['http', 'https'], true) || empty($parts['host']) || isset($parts['user'])) {
        return '';
    }
    return $url;
}

/** The id of the video in any normal YouTube link, or '' for everything else. */
function youtube_id(string $url): string
{
    $parts = parse_url($url);
    $host = preg_replace('/^(www|m)\./', '', strtolower($parts['host'] ?? ''));
    $path = rtrim($parts['path'] ?? '', '/');
    parse_str($parts['query'] ?? '', $query);
    $id = match (true) {
        $host === 'youtu.be' => substr($path, 1),
        !in_array($host, ['youtube.com', 'music.youtube.com', 'youtube-nocookie.com'], true) => '',
        $path === '/watch' => $query['v'] ?? '',
        default => preg_replace('#^/(shorts|embed)/#', '', $path),
    };
    // These two look like an id, but they are players of a list and of a channel.
    return is_string($id) && preg_match('/^[A-Za-z0-9_-]{11}$/D', $id) && !in_array($id, ['videoseries', 'live_stream'], true)
        ? $id
        : '';
}

/** @return string[] */
function clean_list(mixed $value, int $maxItems, int $maxLength): array
{
    if (!is_array($value)) {
        return [];
    }
    $items = array_map(fn($item) => clean_text($item, $maxLength), array_slice(array_values($value), 0, $maxItems));
    return array_values(array_unique(array_filter($items, fn($item) => $item !== '')));
}

/** The same article gets the same id, also with www, utm_… or a # at the end. */
function post_id(string $url): string
{
    $parts = parse_url($url);
    $host = preg_replace('/^www\./', '', strtolower($parts['host']));
    parse_str($parts['query'] ?? '', $query);
    $query = array_filter($query, fn($key) => !preg_match('/^(utm_|fbclid|gclid|mc_)/', (string) $key), ARRAY_FILTER_USE_KEY);
    ksort($query);
    $path = rtrim($parts['path'] ?? '', '/');
    return substr(hash('sha256', $host . $path . '?' . http_build_query($query)), 0, 14);
}
