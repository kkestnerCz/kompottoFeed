<?php
declare(strict_types=1);

// Jams. One music card is one taste and brings one jam a day. What the person
// wrote on a card is in settings.json and only the person changes it.

/** All jams have the same topic, so they share one mood button. */
const SONG_TOPIC = 'Jams';
const MAX_CARDS = 10;
const MAX_TAGS = 20;
const TAG_LENGTH = 60;

// How long a reaction to a jam counts, and how many of them for each card. The
// older ones are deleted, so a taste can change. The monthly log keeps them.
const JAM_MONTHS = 12;
const JAM_REACTIONS = 100;

function is_song(array $post): bool
{
    return ($post['kind'] ?? '') === 'music';
}

/** What the AI needs to know about a jam on top of its title, nothing for an article. */
function song_facts(array $post): array
{
    return is_song($post) ? array_intersect_key($post, array_flip(['kind', 'card', 'author', 'traits'])) : [];
}

// --- cards -----------------------------------------------------------------

function empty_card(string $id = ''): array
{
    return [
        // Starts with a letter: PHP turns a key of digits into a number.
        'id' => $id ?: 'c' . bin2hex(random_bytes(4)),
        'tags' => [],
        'goodBands' => '',
        'badBands' => '',
        'fame' => [],
        'avoid' => '',
    ];
}

/** A card works once it has a tag. */
function is_filled(array $card): bool
{
    return $card['tags'] !== [];
}

function music(array $saved): array
{
    return [
        'on' => ($saved['on'] ?? false) === true,
        'cards' => $saved['cards'] ?? first_cards($saved),
    ];
}

/** The cards of a new person, or of somebody who had one taste for all songs. */
function first_cards(array $old): array
{
    $count = max(1, min(MAX_CARDS, (int) ($old['perDay'] ?? 3)));
    // Reading writes nothing, so the ids have to come out the same every time.
    $cards = array_map(fn($n) => empty_card('c' . substr(hash('sha256', "card $n"), 0, 8)), range(1, $count));
    $cards[0] = array_merge($cards[0], old_taste($old));
    return $cards;
}

/** Settings from before the cards: styles become tags, and nothing gets lost. */
function old_taste(array $old): array
{
    [$styles, $bands] = array_map(
        fn($name) => array_values(array_unique(array_filter(array_map('trim', preg_split('/[,;\n]+/', $old[$name] ?? ''))))),
        ['styles', 'artists'],
    );
    $avoid = $old['avoid'] ?? '';
    $fame = $old['fame'] ?? [];
    if (!$styles && !$bands && !$fame && $avoid === '') {
        return [];
    }
    $tags = array_slice(array_filter($styles, fn($style) => mb_strlen($style) <= TAG_LENGTH), 0, MAX_TAGS);
    $tooLong = array_diff($styles, $tags);
    return [
        'tags' => $tags ?: match (true) {
            $tooLong !== [] => [mb_substr(reset($tooLong), 0, TAG_LENGTH - 1) . '…'],
            $bands !== [] => array_map(fn($band) => mb_substr("like $band", 0, TAG_LENGTH), array_slice($bands, 0, 3)),
            default => ['any style'],
        },
        'goodBands' => implode("\n", array_filter([$old['artists'] ?? '', ...$tooLong])),
        'fame' => $fame,
        'avoid' => $avoid,
    ];
}

function save_music(array $music): array
{
    write_json('settings.json', ['music' => $music] + settings());
    return ['music' => $music];
}

/** Turns jams on or off and changes the number of cards. */
function set_jams(array $body): array
{
    $music = settings()['music'];
    $music['on'] = (bool) ($body['on'] ?? $music['on']);
    $count = max(1, min(MAX_CARDS, (int) ($body['count'] ?? count($music['cards']))));
    $filled = count(array_filter($music['cards'], 'is_filled'));
    if ($count < $filled) {
        throw new ApiError(400, "You have $filled filled cards. Remove one of them first.");
    }
    for ($i = count($music['cards']) - 1; count($music['cards']) > $count; $i--) {
        if (!is_filled($music['cards'][$i])) {
            array_splice($music['cards'], $i, 1);
        }
    }
    while (count($music['cards']) < $count) {
        $music['cards'][] = empty_card();
    }
    log_event('jams', ['on' => $music['on'], 'cards' => $count]);
    return save_music($music);
}

/** Saves what the person wrote on a card, or removes the card. */
function set_card(array $body): array
{
    $music = settings()['music'];
    $at = array_search($body['id'] ?? '', array_column($music['cards'], 'id'), true);
    if ($at === false) {
        throw new ApiError(404, 'This card is gone. Open the page again.');
    }
    if (!empty($body['remove'])) {
        log_event('card', ['removed' => true] + $music['cards'][$at]);
        array_splice($music['cards'], $at, 1);
        // At least one card stays. The new one has its own id, so it starts from zero.
        $music['cards'] = $music['cards'] ?: [empty_card()];
        return save_music($music);
    }
    $card = [
        'id' => $body['id'],
        'tags' => clean_list($body['tags'] ?? [], MAX_TAGS, TAG_LENGTH),
        'goodBands' => clean_note($body['goodBands'] ?? '', 4000),
        'badBands' => clean_note($body['badBands'] ?? '', 4000),
        'fame' => clean_list($body['fame'] ?? [], 10, 40),
        'avoid' => clean_note($body['avoid'] ?? '', 4000),
    ];
    if (!is_filled($card)) {
        throw new ApiError(400, 'Add at least one tag, such as a genre.');
    }
    $music['cards'][$at] = $card;
    log_event('card', $card);
    return save_music($music);
}

// --- new jams --------------------------------------------------------------

/** Why this card can't take a jam by this band now, or '' when it can. */
function refuse_jam(?array $card, string $band, bool $served): string
{
    return match (true) {
        $card === null => 'there is no music card with this id',
        !is_filled($card) => 'this music card is empty',
        $served => 'this music card already has its jam for today',
        in_array(mb_strtolower($band), array_map('trim', preg_split('/[,;\n]+/', mb_strtolower($card['badBands']))), true)
            => 'the person dislikes this band',
        default => '',
    };
}

/** Puts the jams between the other posts, which keep their order. */
function spread_jams(array $posts): array
{
    $jams = array_values(array_filter($posts, 'is_song'));
    $mixed = array_values(array_filter($posts, fn($post) => !is_song($post)));
    $step = count($mixed) / (count($jams) + 1);
    // From the end, so the places before it don't move.
    foreach (array_reverse($jams, true) as $i => $jam) {
        array_splice($mixed, (int) round(($i + 1) * $step), 0, [$jam]);
    }
    return $mixed;
}

// --- memory ----------------------------------------------------------------

/** Likes and dislikes by post id, newest first, without the forgotten ones. */
function marks(): array
{
    return without_forgotten(read_json('marks.json'));
}

/** Only reactions to jams are forgotten, never those to articles. */
function without_forgotten(array $marks): array
{
    uasort($marks, fn($a, $b) => strcmp($b['at'], $a['at']));
    $since = gmdate('c', strtotime('-' . JAM_MONTHS . ' months'));
    $counts = [];
    return array_filter($marks, function ($mark) use ($since, &$counts) {
        if (!is_song($mark)) {
            return true;
        }
        $card = $mark['card'] ?? '';
        $counts[$card] = ($counts[$card] ?? 0) + 1;
        return $mark['at'] >= $since && $counts[$card] <= JAM_REACTIONS;
    });
}

/**
 * A card brings one jam a day, so an older jam may have had a reaction that is
 * forgotten now. Such a jam is not offered as "Not rated" again.
 */
function may_be_forgotten(array $post, string $day): bool
{
    return is_song($post) && $day < gmdate('Y-m-d', time() - JAM_REACTIONS * 86400);
}

/** Every card with its own reactions and bands. $marks are only those of jams. */
function music_feedback(array $music, array $marks): array
{
    $since = gmdate('Y-m-d', strtotime('-' . JAM_MONTHS . ' months'));
    $shown = [];
    foreach (post_days() as $day) {
        if ($day < $since) {
            break;
        }
        foreach (array_filter(read_json("posts/$day.json"), 'is_song') as $post) {
            $shown[$post['card'] ?? ''][] = ['day' => $day, 'band' => $post['author'], 'url' => $post['url']];
        }
    }
    $of = function (string $id) use ($marks, $shown): array {
        $mine = array_filter($marks, fn($mark) => ($mark['card'] ?? '') === $id);
        return [
            'likes' => marks_with('like', $mine),
            'dislikes' => marks_with('dislike', $mine),
            'shown' => $shown[$id] ?? [],
        ];
    };
    $filled = array_values(array_filter($music['cards'], 'is_filled'));
    return [
        'on' => $music['on'],
        'cards' => array_map(fn($card) => $card + $of($card['id']), $filled),
        'emptyCards' => count($music['cards']) - count($filled),
        // Songs from before there were cards.
        'beforeCards' => $of(''),
    ];
}
