<?php
declare(strict_types=1);

// Keeps a small copy of each photo, made the first time somebody sees it.
// The address comes from the AI, so only public web servers are contacted.

const PHOTO_WIDTH = 900;
const PHOTO_MAX_BYTES = 10_000_000;
const PHOTO_MAX_PIXELS = 26_000_000;

/** Returns a public IP of the host, or null for local and private ones. */
function public_ip(string $host): ?string
{
    $host = trim($host, '[]');
    $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);
    foreach ($ips as $ip) {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            return null;
        }
    }
    return $ips[0] ?? null;
}

function download_photo(string $url): ?string
{
    for ($hop = 0; $hop < 4; $hop++) {
        $url = clean_url($url);
        $parts = parse_url($url);
        $ip = $url === '' ? null : public_ip($parts['host']);
        $port = $parts['port'] ?? (strtolower($parts['scheme'] ?? '') === 'https' ? 443 : 80);
        if ($ip === null || !in_array($port, [80, 443], true)) {
            return null;
        }
        $body = '';
        $curl = curl_init($url);
        curl_setopt_array($curl, [
            // Connect to the address just checked, not to a second lookup.
            CURLOPT_RESOLVE => ["{$parts['host']}:$port:$ip"],
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 12,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; KompottoFeed)',
            CURLOPT_HTTPHEADER => ['Accept: image/webp,image/jpeg,image/png,image/*'],
            CURLOPT_WRITEFUNCTION => function ($curl, string $chunk) use (&$body): int {
                $body .= $chunk;
                return strlen($body) > PHOTO_MAX_BYTES ? 0 : strlen($chunk);
            },
        ]);
        $ok = curl_exec($curl);
        $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        $next = curl_getinfo($curl, CURLINFO_REDIRECT_URL);
        if ($status >= 300 && $status < 400 && is_string($next) && $next !== '') {
            $url = $next;
            continue;
        }
        return $ok && $status === 200 ? $body : null;
    }
    return null;
}

/** Turns "128M" into bytes. PHP has this built in only since 8.2. */
function bytes_from_ini(string $value): int
{
    $units = ['K' => 1024, 'M' => 1024 ** 2, 'G' => 1024 ** 3];
    return (int) $value * ($units[strtoupper(substr(trim($value), -1))] ?? 1);
}

/** Re-draws the photo as a small JPEG, which also drops anything hidden in it. */
function shrink_photo(string $bytes): ?string
{
    $size = @getimagesizefromstring($bytes);
    if (!$size || $size[0] < 1 || $size[1] < 1 || $size[0] * $size[1] > PHOTO_MAX_PIXELS) {
        return null;
    }
    // An open photo takes about 5 bytes per pixel.
    $limit = bytes_from_ini((string) ini_get('memory_limit'));
    if ($limit > 0 && $size[0] * $size[1] * 5 + 16_000_000 > $limit - memory_get_usage()) {
        return null;
    }
    $source = @imagecreatefromstring($bytes);
    if (!$source) {
        return null;
    }
    $width = min(PHOTO_WIDTH, $size[0]);
    $height = max(1, (int) round($size[1] * $width / $size[0]));
    $small = imagecreatetruecolor($width, $height);
    imagefill($small, 0, 0, imagecolorallocate($small, 255, 255, 255));
    imagecopyresampled($small, $source, 0, 0, 0, 0, $width, $height, $size[0], $size[1]);
    ob_start();
    imagejpeg($small, null, 82);
    return ob_get_clean() ?: null;
}

function send_photo(string $id): never
{
    if (!preg_match('/^[a-f0-9]{14}$/', $id)) {
        throw new ApiError(404, 'No such photo.');
    }
    $file = data_path("photos/$id.jpg");
    $failed = data_path("photos/$id.failed");
    if (!is_file($file)) {
        if (is_file($failed) && filemtime($failed) > time() - 86400) {
            throw new ApiError(404, 'This photo could not be loaded.');
        }
        // Written first: if a huge photo kills PHP, it isn't tried every time.
        touch($failed);
        $url = find_post($id)['photo'] ?? '';
        $bytes = $url !== '' && function_exists('curl_init') && function_exists('imagecreatetruecolor')
            ? download_photo($url)
            : null;
        $small = $bytes === null ? null : shrink_photo($bytes);
        if ($small === null) {
            throw new ApiError(404, 'This photo could not be loaded.');
        }
        write_file($file, $small);
        @unlink($failed);
    }
    header('Content-Type: image/jpeg');
    header('Content-Length: ' . filesize($file));
    header('Cache-Control: private, max-age=2592000');
    readfile($file);
    exit;
}
