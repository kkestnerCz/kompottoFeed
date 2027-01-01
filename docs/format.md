# JSON format

Two files connect the app and the AI. Any tool that can read and write them works.

## feedback.json: the app tells the AI

`GET api/index.php?do=feedback`

| Field | What it is |
| --- | --- |
| `settings` | posts a day, days between similar posts, % of surprises, `wishes`, `never`, own `sites` |
| `packSites` | websites from the ready-made groups the person chose |
| `likes`, `dislikes` | of articles, newest first: post, `stars` (0 = not given), `reasons`, `note` |
| `music` | the music cards, see below |
| `saved` | posts kept in the jar |
| `activity.opened` | opened posts and how many seconds the person was away |
| `activity.bottom` | when the person reached the very end, and after how many posts |
| `siteReports` | how each website went last time |
| `alreadyShown` | links that were already in the feed |

A jam in `saved` and `alreadyShown` has `"kind": "music"`, its band in `author`, its `card` and its `traits`. Everything without `kind` is an article.

### Music cards

One card is one taste and brings one jam a day.

| Field | What it is |
| --- | --- |
| `music.on` | false: the app takes no jams |
| `music.cards` | only the cards that are filled in |
| `music.emptyCards` | how many cards still wait for a taste |
| `music.beforeCards` | `likes`, `dislikes` and `shown` of songs from before there were cards |

Each card has:

| Field | What it is |
| --- | --- |
| `id` | goes into the `card` of its jams |
| `tags` | the taste, such as `["old country", "70s"]` |
| `goodBands`, `badBands`, `avoid` | free text, can be empty |
| `fame` | a list, such as `["small bands"]`. Empty means any |
| `likes`, `dislikes` | only of the jams this card brought, with the same fields as for articles, plus `author` and `traits` |
| `shown` | the bands it brought in the last 12 months: `day`, `band`, `url` |

What the person wrote on a card stays until they change it. Likes and dislikes of jams are forgotten after 12 months, and only the newest 100 of each card are kept. The two numbers are in `server/api/music.php`. Those of articles stay.

## posts.json: the AI tells the app

`POST api/index.php?do=import`, at most 200 posts at once. Example: [posts.example.json](../examples/posts.example.json)

| Field | Needed | Notes |
| --- | --- | --- |
| `url` | yes | the original article |
| `title` | yes | up to 160 characters |
| `topic` | yes | one short name. It becomes a mood button, so reuse names |
| `summary` | | up to 500 characters |
| `subjects` | | up to 8 exact things, such as `["Ford Capri", "welding"]` |
| `photo` | | direct link to a photo from the article |
| `author`, `source`, `published`, `effort`, `why` | | short texts |

### Jams

With `"kind": "music"` a post is a jam: a band, and one video as a taste of it.

```json
{
  "kind": "music",
  "card": "c1a2b3c4d",
  "url": "https://www.youtube.com/watch?v=xxxxxxxxxxx",
  "author": "The Example Tones",
  "title": "Warm Tape",
  "from": "Exampleville",
  "similar": ["Rosa Example"],
  "traits": ["dusty drum machine", "no singer", "recorded at home"]
}
```

- `card` is the id of a music card from feedback.json. `author` is the band and is needed too.
- `url` has to be one YouTube video: a watch, youtu.be, music.youtube.com, shorts or embed link. The app stores all of them in one form, so the same video never comes twice.
- `from` (up to 80 characters) and `similar` (up to 3 bands) are shown under the summary.
- `traits` are up to 5 things that are special about this band, up to 40 characters each. The person can tick them as reasons for a like or a dislike.
- `topic` and `photo` are set by the app: all jams are in "Jams", with the thumbnail of the video. The app also spreads them between the other posts of the same file.
- The other fields are the same as for an article.

The app leaves out a jam, and says why, when Jams are off in Settings, when the card doesn't exist or is empty, when the card already has its jam for today (UTC), and when the band is in its `badBands`.

### Cards without a jam

`noJam` is an optional list next to `posts`. It says which card got no jam and why:

```json
"noJam": [{"card": "c1a2b3c4d", "reason": "Found only mixes by strangers"}]
```

- `card` is the id of a music card from feedback.json, `reason` is one short sentence, up to 200 characters. A card the app doesn't know is ignored.
- `posts` is still needed, but it can be empty.

The app shows the person what every filled card waits for:

| At the card in Settings | When |
| --- | --- |
| No jam yet | no new posts came since the card was filled in |
| Last jam, with the band and the day | the last posts had a jam for it |
| No jam on that day, with the reason | the last posts had none for it. The reason is from `noJam`, or the app says why it left the jam out |

- When the posts came with the key, no card got a jam and the file says nothing about jams (no jam and no `noJam`), the app says that the prompt probably misses the part about jams.
- Posts added by hand in Settings without jams and without `noJam` change nothing here.
- A batch can come in several parts. A later part without jams takes nothing back on the same day (UTC).

It is kept in `jams.json` in the data folder and isn't in feedback.json.

### Websites and the answer

`sites` can report on websites: `{"url": "…", "status": "works" | "no photos" | "blocked", "note": "…"}`

The answer says how many posts were added, which links were already known and which posts were left out and why. All text is stored as plain text, HTML is removed.

## The key

Send it as `X-Kompotto-Key: kf_…` or `Authorization: Bearer kf_…`. It can read the feedback and add posts, nothing else. You can replace it in Settings.
