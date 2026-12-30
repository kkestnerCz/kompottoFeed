# JSON format

Two files connect the app and the AI. Any tool that can read and write them works.

## feedback.json: the app tells the AI

`GET api/index.php?do=feedback`

| Field | What it is |
| --- | --- |
| `settings` | posts a day, days between similar posts, % of surprises, `wishes`, `never`, own `sites` |
| `packSites` | websites from the ready-made groups the person chose |
| `likes`, `dislikes` | newest first: post, `stars` (0 = not given), `reasons`, `note` |
| `saved` | posts kept in the jar |
| `activity.opened` | opened posts and how many seconds the person was away |
| `activity.bottom` | when the person reached the very end, and after how many posts |
| `siteReports` | how each website went last time |
| `alreadyShown` | links that were already in the feed |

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

`sites` can report on websites: `{"url": "…", "status": "works" | "no photos" | "blocked", "note": "…"}`

The answer says how many posts were added, which links were already known and which posts were left out and why. All text is stored as plain text, HTML is removed.

## The key

Send it as `X-Kompotto-Key: kf_…` or `Authorization: Bearer kf_…`. It can read the feedback and add posts, nothing else. You can replace it in Settings.
