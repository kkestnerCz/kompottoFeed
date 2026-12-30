<?php
// First-time setup: open this page once in the browser.
// Old PHP can't even read the real page, so the version is checked here.
if (PHP_VERSION_ID < 80100) {
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Kompotto Feed needs PHP 8.1 or newer. This server runs ' . PHP_VERSION . '. You can usually change it in your hosting settings.';
    exit;
}
define('KOMPOTTO_INSTALL', true);
require __DIR__ . '/api/setup.php';
