<?php
declare(strict_types=1);

// The whole API: api/index.php?do=<action>. JSON in, JSON out.
// A person logs in with the password. The AI uses its key, which opens only
// "feedback" and "import".

require __DIR__ . '/lib.php';
require __DIR__ . '/posts.php';
require __DIR__ . '/music.php';
require __DIR__ . '/photo.php';

ini_set('display_errors', '0');
send_common_headers();

function answer(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function body(): array
{
    $raw = (string) file_get_contents('php://input');
    if (strlen($raw) > 2_000_000) {
        throw new ApiError(413, 'That is too much data.');
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        throw new ApiError(400, 'This is not valid JSON.');
    }
    return $body;
}

function settings_for_app(array $settings): array
{
    return ['music' => with_status($settings['music'])] + $settings;
}

function need_post(string $id): array
{
    return find_post($id) ?? throw new ApiError(404, 'This post is gone.');
}

function set_mark(array $body): array
{
    $post = need_post((string) ($body['id'] ?? ''));
    $verdict = $body['verdict'] ?? '';
    if (!in_array($verdict, ['like', 'dislike', ''], true)) {
        throw new ApiError(400, 'Unknown verdict.');
    }
    $marks = marks();
    $mark = null;
    unset($marks[$post['id']]);
    if ($verdict !== '') {
        $mark = [
            'verdict' => $verdict,
            'stars' => $verdict === 'like' ? max(0, min(5, (int) ($body['stars'] ?? 0))) : 0,
            'reasons' => clean_list($body['reasons'] ?? [], 24, 40),
            'note' => clean_note($body['note'] ?? '', 500),
            'at' => gmdate('c'),
        ] + array_intersect_key($post, array_flip(['kind', 'card', 'title', 'url', 'topic', 'subjects', 'traits', 'author', 'source']));
        $marks = [$post['id'] => $mark] + $marks;
    }
    write_json('marks.json', without_forgotten($marks));
    log_event('mark', [
        'id' => $post['id'],
        'title' => $post['title'],
        'topic' => $post['topic'],
        'verdict' => $verdict,
        'stars' => $mark['stars'] ?? 0,
        'reasons' => $mark['reasons'] ?? [],
        'note' => $mark['note'] ?? '',
    ] + song_facts($post));
    return ['mark' => $mark];
}

function set_saved(array $body): array
{
    $id = (string) ($body['id'] ?? '');
    $saved = read_json('saved.json');
    if (!empty($body['saved'])) {
        $post = need_post($id);
        $saved[$id] ??= $post + ['savedAt' => gmdate('c')];
    } else {
        unset($saved[$id]);
    }
    write_json('saved.json', $saved);
    log_event('save', ['id' => $id, 'saved' => isset($saved[$id])]);
    return ['saved' => isset($saved[$id])];
}

function add_event(array $body): array
{
    $type = $body['type'] ?? '';
    if ($type === 'bottom') {
        $view = clean_text($body['view'] ?? '', 20);
        $topic = clean_text($body['topic'] ?? '', 40);
        // Posts that came while the person was reading are still new, so the
        // newest post they had counts, not the time.
        $newest = find_post((string) ($body['newest'] ?? ''));
        if ($view === 'feed' && $topic === '' && $newest) {
            $reading = reading();
            $reading['end'] = [
                'at' => gmdate('c'),
                'newest' => max($newest['added'], $reading['end']['newest'] ?? ''),
            ];
            write_json('reading.json', $reading);
        }
        log_event('bottom', [
            'view' => $view,
            'topic' => $topic,
            'seen' => max(0, min(100000, (int) ($body['seen'] ?? 0))),
        ]);
    } elseif ($type === 'place') {
        $post = need_post((string) ($body['id'] ?? ''));
        $place = ['id' => $post['id'], 'added' => $post['added'], 'at' => gmdate('c')];
        write_json('reading.json', ['place' => $place] + reading());
    } elseif ($type === 'open' || $type === 'back') {
        $post = need_post((string) ($body['id'] ?? ''));
        log_event($type, ['id' => $post['id'], 'title' => $post['title'], 'topic' => $post['topic']]
            + ($type === 'back' ? ['seconds' => max(0, min(7200, (int) ($body['seconds'] ?? 0)))] : []));
    } else {
        throw new ApiError(400, 'Unknown event.');
    }
    return ['ok' => true];
}

function check_password(string $password): void
{
    $who = visitor();
    check_login_attempts($who);
    if (!password_verify($password, config()['password_hash'])) {
        add_login_attempt($who);
        throw new ApiError(401, 'Wrong password.');
    }
}

try {
    $do = is_string($_GET['do'] ?? null) ? $_GET['do'] : '';
    $isPost = $_SERVER['REQUEST_METHOD'] === 'POST';
    $param = fn(string $name): string => is_string($_GET[$name] ?? null) ? $_GET[$name] : '';

    if (config() === null) {
        answer(['installed' => false, 'loggedIn' => false], $do === 'status' ? 200 : 503);
    }

    // The two actions the AI may use.
    if (in_array($do, ['feedback', 'import'], true) && has_ai_key()) {
        if ($do === 'feedback') {
            with_lock(note_feedback_read(...));
            answer(feedback());
        }
        if (!$isPost) {
            throw new ApiError(405, 'Use POST.');
        }
        $body = body();
        answer(with_lock(fn() => import_posts($body, false)));
    }

    // Other websites can't send this header, so they can't act for the user.
    if ($isPost && ($_SERVER['HTTP_X_KOMPOTTO'] ?? '') !== '1') {
        throw new ApiError(403, has_ai_key() ? 'The AI key can\'t do this.' : 'Not allowed.');
    }

    if ($do === 'status') {
        $loggedIn = is_logged_in();
        answer(['installed' => true, 'loggedIn' => $loggedIn] + ($loggedIn ? ['look' => look()] : []));
    }
    if ($do === 'login' && $isPost) {
        $password = body()['password'] ?? '';
        with_lock(function () use ($password) {
            check_password(is_string($password) ? $password : '');
            start_login();
        });
        answer(['loggedIn' => true, 'look' => look()]);
    }
    if (!is_logged_in()) {
        throw new ApiError(401, 'Please log in.');
    }

    if (!$isPost) {
        $view = $param('view');
        $topic = $param('topic');
        answer(match ($do) {
            'feed' => ($view === 'saved'
                ? saved_page($topic)
                : feed_page($view, $topic, $param('before'), $param('through'), $param('older')))
                + ['topics' => array_keys(read_json('topics.json')), 'music' => with_status(settings()['music'])],
            'settings' => ['settings' => settings_for_app(settings()), 'siteReports' => (object) read_json('sites.json')],
            'feedback' => feedback(),
            'photo' => send_photo($param('id')),
            default => throw new ApiError(404, 'Unknown action.'),
        });
    }

    $body = body();
    answer(with_lock(function () use ($do, $body): array {
        switch ($do) {
            case 'mark':
                return set_mark($body);
            case 'save':
                return set_saved($body);
            case 'event':
                return add_event($body);
            case 'import':
                return import_posts($body, true);
            case 'settings':
                $settings = clean_settings($body);
                write_json('settings.json', $settings);
                log_event('settings');
                return ['settings' => settings_for_app($settings)];
            case 'jams':
                return set_jams($body);
            case 'card':
                return set_card($body);
            case 'look':
                return set_look($body);
            case 'newkey':
                $key = 'kf_' . bin2hex(random_bytes(24));
                write_config(['key_hash' => hash('sha256', $key)] + config());
                log_event('newkey');
                return ['key' => $key];
            case 'password':
                check_password((string) ($body['old'] ?? ''));
                $new = (string) ($body['new'] ?? '');
                if (mb_strlen($new) < 10) {
                    throw new ApiError(400, 'Use at least 10 characters.');
                }
                write_config(['password_hash' => password_hash($new, PASSWORD_DEFAULT)] + config());
                write_json('sessions.json', []);
                start_login();
                log_event('password');
                return ['ok' => true];
            case 'logout':
                $sessions = read_json('sessions.json');
                unset($sessions[hash('sha256', (string) ($_COOKIE[COOKIE] ?? ''))]);
                write_json('sessions.json', $sessions);
                set_login_cookie('', 1);
                return ['loggedIn' => false];
            default:
                throw new ApiError(404, 'Unknown action.');
        }
    }));
} catch (ApiError $error) {
    answer(['error' => $error->getMessage()], $error->status);
} catch (Throwable $error) {
    error_log('Kompotto Feed: ' . $error);
    answer(['error' => 'Something broke on the server. The PHP error log has the details.'], 500);
}
