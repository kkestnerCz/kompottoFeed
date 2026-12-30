<?php
declare(strict_types=1);

// First-time setup. Open it once in the browser.
// It proves you own the hosting with a code only FTP can show, sets the
// password, makes the data folder and gives you the key for your AI.
// After that it refuses to run, so it can stay on the server.

defined('KOMPOTTO_INSTALL') || exit;
require __DIR__ . '/lib.php';

ini_set('display_errors', '0');
send_common_headers();
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'");

const CODE_FILE = APP_ROOT . '/setup-code.php';

function h(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function page(string $content): never
{
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<meta name="robots" content="noindex"><title>Kompotto Feed setup</title><style>'
        . 'body{font:17px/1.5 system-ui,sans-serif;max-width:34rem;margin:0 auto;padding:24px 18px;background:#fbf6ee;color:#2c2320}'
        . 'h1{font-size:1.7rem;margin:0 0 .5rem}label{display:block;margin:1rem 0 .3rem;font-weight:600}'
        . 'input{width:100%;box-sizing:border-box;font:inherit;padding:.7rem;border:1px solid #b9a99b;border-radius:8px;background:#fff;color:inherit}'
        . 'button,a.go{display:inline-block;margin-top:1.2rem;font:inherit;font-weight:600;padding:.8rem 1.2rem;border:0;border-radius:8px;background:#a3243b;color:#fff;text-decoration:none}'
        . 'code{background:#efe4d6;padding:.15rem .35rem;border-radius:4px;overflow-wrap:anywhere}.bad{color:#a3243b;font-weight:600}li{margin:.3rem 0}'
        . '</style><h1>Kompotto Feed setup</h1>' . $content;
    exit;
}

if (is_file(CONFIG_FILE)) {
    http_response_code(403);
    page('<p>Setup is already done.</p><a class="go" href="./">Open the feed</a>'
        . '<p>To start again, delete <code>config.php</code> by FTP. Your data folder stays, but a new, empty one will be used.</p>');
}

$problems = [];
foreach (['json', 'mbstring'] as $extension) {
    if (!extension_loaded($extension)) {
        $problems[] = "The PHP extension $extension is missing.";
    }
}
if (!is_writable(APP_ROOT)) {
    $problems[] = 'PHP can\'t write into this folder. Set its permissions to 755 (or 775) by FTP.';
}
if ($problems) {
    page('<p>Please fix this first, then reload the page:</p><ul><li>' . implode('<li>', array_map(h(...), $problems)) . '</ul>');
}

if (!is_file(CODE_FILE)) {
    // Opened in a browser this file shows nothing, by FTP it shows the code.
    write_file(CODE_FILE, "<?php exit; ?>\nYour setup code: " . strtoupper(bin2hex(random_bytes(5))) . "\n");
}
preg_match('/code: ([A-F0-9]{10})/', (string) file_get_contents(CODE_FILE), $found);
$code = $found[1] ?? '';

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $given = strtoupper(trim(is_string($_POST['code'] ?? null) ? $_POST['code'] : ''));
    $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
    $again = is_string($_POST['again'] ?? null) ? $_POST['again'] : '';
    if ($code === '' || !hash_equals($code, $given)) {
        // A new code after a miss, so guessing never gets a second try.
        unlink(CODE_FILE);
        page('<p class="bad">The setup code is wrong.</p><p>There is a new code in the file now.</p><a class="go" href="install.php">Try again</a>');
    }
    if (mb_strlen($password) < 10) {
        $error = 'Use at least 10 characters for the password.';
    } elseif ($password !== $again) {
        $error = 'The two passwords are different.';
    } else {
        $data = 'data-' . bin2hex(random_bytes(12));
        foreach (['', '/posts', '/log', '/photos'] as $folder) {
            if (!mkdir(APP_ROOT . "/$data$folder", 0755)) {
                page('<p class="bad">The data folder could not be made.</p>');
            }
        }
        write_file(APP_ROOT . "/$data/.htaccess", "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n    Deny from all\n</IfModule>\n");
        write_file(APP_ROOT . "/$data/index.html", '');
        write_file(APP_ROOT . "/$data/probe.txt", 'readable');
        $key = 'kf_' . bin2hex(random_bytes(24));
        write_config([
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
            'key_hash' => hash('sha256', $key),
            'data' => $data,
        ]);
        unlink(CODE_FILE);
        page('<p>Done. The feed is ready.</p>'
            . '<p id="probe">Checking that the data folder is closed to the web…</p>'
            . '<label>The key for your AI</label><p><code>' . h($key) . '</code></p>'
            . '<p>Copy it now, it is shown only once. You can make a new one in the settings. It can read your feedback and add posts, nothing else.</p>'
            . '<a class="go" href="./">Open the feed</a>'
            . '<script>fetch("' . $data . '/probe.txt",{cache:"no-store"}).then(async r=>{const open=r.ok&&(await r.text())==="readable";const p=document.getElementById("probe");'
            . 'p.textContent=open?"Warning: this server ignores .htaccess, so files in the data folder can be read by anyone who knows its random name ("+' . json_encode($data) . '+"). Ask your hosting how to deny access to it.":"The data folder is closed to the web.";if(open)p.className="bad"})'
            . '.catch(()=>{document.getElementById("probe").textContent="The data folder could not be checked."})</script>');
    }
}

$photos = extension_loaded('gd') && extension_loaded('curl')
    ? ''
    : '<p>Note: the PHP extensions gd and curl are not both on, so photos will load straight from the original websites.</p>';
page('<p>PHP ' . h(PHP_VERSION) . ' is fine and the folder is writable.</p>' . $photos
    . ($error ? '<p class="bad">' . h($error) . '</p>' : '')
    . '<form method="post"><label for="code">1. Setup code</label>'
    . '<p>Open the file <code>setup-code.php</code> in this folder by FTP or in your hosting\'s file manager, and copy the code from it.</p>'
    . '<input id="code" name="code" required autocomplete="off" value="' . ($error ? h($code) : '') . '">'
    . '<label for="password">2. Choose a password (10 characters or more)</label><input id="password" name="password" type="password" minlength="10" required autocomplete="new-password">'
    . '<label for="again">3. The same password again</label><input id="again" name="again" type="password" minlength="10" required autocomplete="new-password">'
    . '<button>Finish setup</button></form>');
