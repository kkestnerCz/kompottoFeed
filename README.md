# Kompotto Feed

**Good things, preserved. Your own feed instead of doomscrolling.**

Got Claude (or another AI)? Got hosting with PHP? Then you can have a photo feed with only the things you like: no ads, no strangers, no algorithm that wants to keep you there.

Your AI finds real articles by real people. You scroll, like, dislike and say why. The next batch follows what you said.

## What it does

- One column of photo cards on a phone, two on a tablet. Every card links to the original.
- Like with 1 to 5 stars, or dislike, both with reasons and a note such as "same, but about a different car".
- Save things **in the jar**, pick a mood (topics come from your own posts), and continue where you stopped.
- Choose ready-made groups of websites, add your own, and say what you never want to see.
- No database. Everything is in plain JSON files on your hosting, behind your password.

## What you need

- Hosting with PHP 8.1 or newer, ideally Apache, and an FTP account
- Any AI that can search the web and write JSON. The guides use Claude.

## Start

1. Put the app on your hosting: [docs/install.md](docs/install.md)
2. Connect your AI: [docs/connect-ai.md](docs/connect-ai.md)

More: [automatic upload with GitHub Actions](docs/deploy.md) · [JSON format](docs/format.md) · [the prompt](prompts/find-posts.md)

## Work on the code

| Command | What it does |
| --- | --- |
| `npm run build` | type check and build into `dist/`, exactly what goes on the hosting |
| `npm run php` | runs `dist/` on `localhost:8099`, no PHP installation needed |
| `npm run dev` | live reload for the reader, with `npm run php` running next to it |
| `npm test` | checks the PHP API and clicks through the reader, after a build |

`src/` is the React reader. `server/` is the PHP part and is copied into `dist/` as it is.

For `npm test`, get a browser once with `npx playwright install chromium`.

## License

MIT
