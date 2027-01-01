<?php
declare(strict_types=1);

// Posts are kept in one file per day. shown.json maps every post id ever
// added to its day, so an article never comes back as new.

const PAGE_SIZE = 30;

function default_settings(): array
{
    return [
        'perDay' => 30,
        'similarDays' => 3,
        'surprises' => 10,
        'packs' => ['makers'],
        'sites' => [],
        'wishes' => '',
        'never' => '',
        'music' => [],
    ];
}

function settings(): array
{
    $settings = array_merge(default_settings(), read_json('settings.json'));
    $settings['music'] = music($settings['music']);
    return $settings;
}

function clean_settings(array $in): array
{
    $sites = [];
    foreach (array_slice(is_array($in['sites'] ?? null) ? array_values($in['sites']) : [], 0, 200) as $site) {
        $url = clean_url($site);
        if ($url === '') {
            throw new ApiError(400, 'This is not a web address: ' . clean_text($site, 100));
        }
        $sites[] = $url;
    }
    return [
        'perDay' => max(1, min(100, (int) ($in['perDay'] ?? 30))),
        'similarDays' => max(0, min(60, (int) ($in['similarDays'] ?? 3))),
        'surprises' => max(0, min(100, (int) ($in['surprises'] ?? 10))),
        'packs' => clean_list($in['packs'] ?? [], 50, 40),
        'sites' => array_values(array_unique($sites)),
        'wishes' => clean_note($in['wishes'] ?? '', 4000),
        'never' => clean_note($in['never'] ?? '', 4000),
        // The music cards have their own actions, see music.php.
        'music' => settings()['music'],
    ];
}

/** The theme has its own file: the settings go to the AI, which has no use for it. */
function look(): string
{
    return (string) (read_json('look.json')['id'] ?? 'classic');
}

function set_look(array $body): array
{
    $id = $body['look'] ?? '';
    // The names are in src/theme.ts. One the app doesn't know is drawn as Classic.
    if (!is_string($id) || !preg_match('/^[a-z]{1,20}$/D', $id)) {
        throw new ApiError(400, 'Unknown theme.');
    }
    write_json('look.json', ['id' => $id]);
    return ['look' => $id];
}

function find_post(string $id): ?array
{
    $day = read_json('shown.json')[$id] ?? null;
    if ($day === null) {
        return null;
    }
    foreach (read_json("posts/$day.json") as $post) {
        if ($post['id'] === $id) {
            return $post;
        }
    }
    return null;
}

/** @return string[] newest first */
function post_days(): array
{
    $days = array_map(fn($file) => basename($file, '.json'), glob(data_path('posts/*.json')) ?: []);
    rsort($days);
    return $days;
}

function with_marks(array $posts): array
{
    $marks = marks();
    $saved = read_json('saved.json');
    return array_map(fn($post) => $post + [
        'mark' => $marks[$post['id']] ?? null,
        'saved' => isset($saved[$post['id']]),
    ], $posts);
}

/**
 * How far the reader got. "end" is when they last reached the end of the feed
 * and the newest post they had then, "place" is the card they stopped at.
 */
function reading(): array
{
    return is_file(data_path('reading.json'))
        ? read_json('reading.json')
        : ['end' => logged_end(), 'place' => null];
}

/**
 * Data from before reading.json: only the log knows that the end was reached.
 * It has no newest post, but at the end "seen" was every post there was, so
 * counting from the oldest one finds it.
 */
function logged_end(): ?array
{
    foreach (array_reverse(glob(data_path('log/*.jsonl')) ?: []) as $file) {
        foreach (array_reverse(file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: []) as $line) {
            $event = json_decode($line, true);
            if (($event['type'] ?? '') === 'bottom' && $event['view'] === 'feed' && $event['topic'] === '') {
                $added = [];
                foreach (post_days() as $day) {
                    array_push($added, ...array_column(read_json("posts/$day.json"), 'added'));
                }
                sort($added);
                return ['at' => $event['at'], 'newest' => $added[$event['seen'] - 1] ?? $event['at']];
            }
        }
    }
    return null;
}

/**
 * One page of the feed. $before is the last day the reader already has,
 * $through makes the page long enough to reach a day the reader stopped at.
 * The feed has only posts added after the end the reader reached last time.
 * $older is such an end: it gives the posts up to it instead.
 */
function feed_page(string $view, string $topic, string $before, string $through, string $older): array
{
    $marks = $view === 'unrated' ? marks() : [];
    ['end' => $end, 'place' => $place] = reading();
    $newest = $end['newest'] ?? '';
    $since = $view === 'unrated' || $older !== '' ? '' : $newest;
    $posts = [];
    $next = null;
    $days = array_values(array_filter(post_days(), fn($day) => ($before === '' || $day < $before)
        && $day >= substr($since, 0, 10)
        && ($older === '' || $day <= substr($older, 0, 10))));
    foreach ($days as $i => $day) {
        foreach (read_json("posts/$day.json") as $post) {
            if (($topic === '' || $post['topic'] === $topic)
                && !isset($marks[$post['id']])
                && ($view !== 'unrated' || !may_be_forgotten($post, $day))
                && $post['added'] > $since
                && ($older === '' || $post['added'] <= $older)) {
                $posts[] = $post;
            }
        }
        if (count($posts) >= PAGE_SIZE && ($through === '' || $day <= $through)) {
            $next = isset($days[$i + 1]) ? $day : null;
            break;
        }
    }
    return [
        'posts' => with_marks($posts),
        'next' => $next,
        'end' => $end,
        'place' => $place && $place['added'] > $newest ? $place : null,
    ];
}

function saved_page(string $topic): array
{
    $posts = array_reverse(array_values(read_json('saved.json')));
    if ($topic !== '') {
        $posts = array_values(array_filter($posts, fn($post) => $post['topic'] === $topic));
    }
    return ['posts' => with_marks($posts), 'next' => null];
}

/** Adds posts from the AI or a file uploaded by hand and says what happened to each. */
function import_posts(array $body, bool $byHand): array
{
    $incoming = $body['posts'] ?? (array_is_list($body) ? $body : null);
    if (!is_array($incoming)) {
        throw new ApiError(400, 'The JSON needs a "posts" list. See docs/format.md.');
    }
    if (count($incoming) > 200) {
        throw new ApiError(400, 'Send at most 200 posts at once.');
    }
    $day = gmdate('Y-m-d');
    $shown = read_json('shown.json');
    $added = [];
    $duplicates = [];
    $rejected = [];
    $music = settings()['music'];
    $cards = array_column($music['cards'], null, 'id');
    $served = array_column(read_json("posts/$day.json"), 'card');
    $noJam = [];
    $told = is_array($body['noJam'] ?? null);
    foreach ($incoming as $i => $item) {
        $item = is_array($item) ? $item : [];
        $url = clean_url($item['url'] ?? '');
        $title = clean_text($item['title'] ?? '', 160);
        $song = is_song($item);
        $video = $song ? youtube_id($url) : '';
        $card = $song ? clean_text($item['card'] ?? '', 40) : '';
        $told = $told || $song;
        $topic = $song ? SONG_TOPIC : clean_text($item['topic'] ?? '', 40);
        $reason = match (true) {
            $song && !$music['on'] => 'jams are turned off in Settings',
            $song && $video === '' => 'a jam needs a link to one YouTube video',
            $song && clean_text($item['author'] ?? '', 100) === '' => 'a jam needs its band in "author"',
            $url === '' || $title === '' || $topic === '' => 'url, title and topic are needed',
            default => '',
        };
        if ($reason !== '') {
            $rejected[] = ['number' => $i + 1, 'title' => $title, 'reason' => $reason];
            if ($song) {
                $noJam[$card] = $reason;
            }
            continue;
        }
        if ($song) {
            // One form for every kind of link, so a video never comes twice.
            $url = "https://www.youtube.com/watch?v=$video";
        }
        $id = post_id($url);
        if (isset($shown[$id])) {
            $duplicates[] = $url;
            if ($song) {
                $noJam[$card] = 'its video was in the feed before';
            }
            continue;
        }
        if ($song) {
            $reason = refuse_jam($cards[$card] ?? null, clean_text($item['author'], 100), in_array($card, $served, true));
            if ($reason !== '') {
                $rejected[] = ['number' => $i + 1, 'title' => $title, 'reason' => $reason];
                $noJam[$card] = $reason;
                continue;
            }
            $served[] = $card;
        }
        $shown[$id] = $day;
        $added[] = [
            'id' => $id,
            'url' => $url,
            'title' => $title,
            'summary' => clean_text($item['summary'] ?? '', 500),
            'topic' => $topic,
            'subjects' => clean_list($item['subjects'] ?? [], 8, 40),
            'photo' => $song ? "https://i.ytimg.com/vi/$video/hqdefault.jpg" : clean_url($item['photo'] ?? ''),
            'author' => clean_text($item['author'] ?? '', 100),
            'source' => clean_text($item['source'] ?? '', 80) ?: preg_replace('/^www\./', '', (string) parse_url($url, PHP_URL_HOST)),
            'published' => clean_text($item['published'] ?? '', 20),
            'effort' => clean_text($item['effort'] ?? '', 80),
            'why' => clean_text($item['why'] ?? '', 200),
            'added' => gmdate('c'),
        ] + ($song ? [
            'kind' => 'music',
            'card' => $card,
            'from' => clean_text($item['from'] ?? '', 80),
            'similar' => clean_list($item['similar'] ?? [], 3, 60),
            'traits' => clean_list($item['traits'] ?? [], 5, 40),
        ] : []);
    }
    if ($added) {
        $added = spread_jams($added);
        $topics = read_json('topics.json');
        foreach ($added as $post) {
            $topics[$post['topic']] = ($topics[$post['topic']] ?? 0) + 1;
        }
        arsort($topics);
        write_json("posts/$day.json", array_merge($added, read_json("posts/$day.json")));
        write_json('shown.json', $shown);
        write_json('topics.json', $topics);
    }
    // A file by hand without a word about jams is normal and says nothing.
    if ($music['on'] && ($told || !$byHand)) {
        note_jams($music, $added, $noJam + no_jam_reasons($body['noJam'] ?? null), $told);
    }
    write_json('marks.json', marks());
    save_site_reports($body['sites'] ?? []);
    $result = ['added' => count($added), 'duplicates' => $duplicates, 'rejected' => $rejected];
    log_event('import', ['added' => count($added), 'duplicates' => count($duplicates), 'rejected' => count($rejected)]);
    return $result;
}

/** The AI can say how each website went: works, no photos or blocked. */
function save_site_reports(mixed $reports): void
{
    if (!is_array($reports) || !$reports) {
        return;
    }
    $sites = read_json('sites.json');
    foreach (array_slice($reports, 0, 200) as $report) {
        $url = clean_url($report['url'] ?? '');
        $status = clean_text($report['status'] ?? '', 20);
        if ($url !== '' && in_array($status, ['works', 'no photos', 'blocked'], true)) {
            $sites[$url] = ['status' => $status, 'note' => clean_text($report['note'] ?? '', 200), 'at' => gmdate('c')];
        }
    }
    write_json('sites.json', array_slice($sites, -400, null, true));
}

/** Everything the AI needs to choose the next posts. */
function feedback(): array
{
    $settings = settings();
    $packs = json_decode((string) file_get_contents(APP_ROOT . '/packs.json'), true)['packs'] ?? [];
    $packSites = [];
    foreach ($packs as $pack) {
        if (in_array($pack['id'], $settings['packs'], true)) {
            $packSites[$pack['name']] = $pack['sites'];
        }
    }
    $music = $settings['music'];
    unset($settings['music']);
    $marks = marks();
    $articles = array_filter($marks, fn($mark) => !is_song($mark));

    $recent = [];
    foreach (array_slice(post_days(), 0, 60) as $i => $day) {
        foreach (read_json("posts/$day.json") as $post) {
            $recent[] = $i < 14
                ? ['day' => $day, 'url' => $post['url'], 'title' => $post['title'], 'topic' => $post['topic'], 'subjects' => $post['subjects']] + song_facts($post)
                : ['day' => $day, 'url' => $post['url']];
        }
    }
    return [
        'format' => 1,
        'today' => gmdate('Y-m-d'),
        'settings' => $settings,
        'packSites' => $packSites,
        'topics' => (object) read_json('topics.json'),
        'likes' => array_slice(marks_with('like', $articles), 0, 300),
        'dislikes' => array_slice(marks_with('dislike', $articles), 0, 300),
        'music' => music_feedback($music, array_filter($marks, 'is_song')),
        'saved' => array_map(
            fn($p) => ['title' => $p['title'], 'url' => $p['url'], 'topic' => $p['topic'], 'subjects' => $p['subjects']] + song_facts($p),
            array_slice(array_reverse(array_values(read_json('saved.json'))), 0, 200),
        ),
        'activity' => recent_activity(),
        'siteReports' => (object) read_json('sites.json'),
        'alreadyShown' => array_slice($recent, 0, 2000),
    ];
}

/** @return array[] */
function marks_with(string $verdict, array $marks): array
{
    return array_values(array_filter($marks, fn($mark) => $mark['verdict'] === $verdict));
}

/** Opened posts, time away and bottom hits of this and the last month. */
function recent_activity(): array
{
    $activity = ['opened' => [], 'bottom' => []];
    foreach (array_slice(glob(data_path('log/*.jsonl')) ?: [], -2) as $file) {
        foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $event = json_decode($line, true);
            if (($event['type'] ?? '') === 'back') {
                $activity['opened'][] = ['title' => $event['title'], 'topic' => $event['topic'], 'seconds' => $event['seconds']];
            } elseif (($event['type'] ?? '') === 'bottom') {
                $activity['bottom'][] = ['at' => $event['at'], 'postsSeen' => $event['seen']];
            }
        }
    }
    return array_map(fn($list) => array_slice($list, -200), $activity);
}
