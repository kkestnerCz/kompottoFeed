# JSON format

Two files connect the app and the AI. Any tool that can read and write them works.

## feedback.json: the app tells the AI

`GET api/index.php?do=feedback`

| Field | What it is |
| --- | --- |
| `settings` | posts a day, days between similar posts, % of surprises, `wishes`, `never`, own `sites`, `music` |
| `settings.music` | `on`, `perDay` (1 to 10), `artists`, `styles`, `fame` (a list, such as `"small bands"`), `avoid` |
| `packSites` | websites from the ready-made groups the person chose |
| `likes`, `dislikes` | newest first: post, `stars` (0 = not given), `reasons`, `note` |
| `saved` | posts kept in the jar |
| `activity.opened` | opened posts and how many seconds the person was away |
| `activity.bottom` | when the person reached the very end, and after how many posts |
| `siteReports` | how each website went last time |
| `alreadyShown` | links that were already in the feed |

A song in `likes`, `dislikes`, `saved` and `alreadyShown` has `"kind": "music"`, its artist in `author` and its `traits`. Everything without `kind` is an article.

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

### Songs

With `"kind": "music"` a post is a song. The app takes them only when Jams are on in Settings, and at most 10 a day (UTC).

```json
{
  "kind": "music",
  "url": "https://www.youtube.com/watch?v=xxxxxxxxxxx",
  "title": "Warm Tape",
  "author": "The Example Tones",
  "traits": ["dusty drum machine", "no singer", "recorded at home"]
}
```

- `url` has to be one YouTube video: a watch, youtu.be, music.youtube.com, shorts or embed link. The app stores all of them in one form, so the same video never comes twice.
- `traits` are up to 5 things that are special about this song, up to 40 characters each. The person can tick them as reasons for a like or a dislike.
- `topic` and `photo` are set by the app: all songs are in "Jams", with the thumbnail of the video.
- The other fields are the same as for an article.

### Websites and the answer

`sites` can report on websites: `{"url": "…", "status": "works" | "no photos" | "blocked", "note": "…"}`

The answer says how many posts were added, which links were already known and which posts were left out and why. All text is stored as plain text, HTML is removed.

## The key

Send it as `X-Kompotto-Key: kf_…` or `Authorization: Bearer kf_…`. It can read the feedback and add posts, nothing else. You can replace it in Settings.
