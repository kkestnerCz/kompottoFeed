# Kompotto Feed

**Good things, preserved. Your own feed instead of doomscrolling.**

Got Claude (or another AI)? Got hosting with PHP? Then you can have a photo feed with only the things you like: no ads, no strangers, no algorithm that wants to keep you there.

Your AI finds real articles by real people. You scroll, like, dislike and say why. The next batch follows what you said.

> **A personal project, still in progress.** Things may change or break. Use it at your own risk: it comes without any warranty, and I take no responsibility for any damage or lost data.

[![Example feed: cards with photos, likes with stars and reasons, saved posts](docs/images/overview.jpg)](docs/images/feed.jpg)

*The real app with made-up example posts. [See it as one long phone screen](docs/images/feed.jpg).*

![The same feed at night, and the night mode switch in Settings](docs/images/night.jpg)

## What it does

- One column of photo cards on a phone, two on a tablet. Every card links to the original.
- Like with 1 to 5 stars, or dislike, both with reasons and a note such as "same, but about a different car".
- Save things **in the jar**, pick a mood (topics come from your own posts), and continue where you stopped.
- Once you reach the end, those posts don't come back. The feed shows only what is new, older posts are one tap away.
- Pick one of 13 themes in Settings, from the classic warm paper to neon signs. It is saved for you, so every device shows the same one.
- Night mode follows your phone or computer, or you switch it on or off in Settings. Every theme has one.
- **Jams:** discover new bands. Fill in up to 10 music cards, such as "old country, 70s" on one and "techno" on another. Every card is its own taste and brings one band a day with a video from YouTube. Your like or dislike teaches only that card. When a card has no jam yet, the app says why. Your browser loads nothing from YouTube until you tap Play.

  ![An empty music card, a card filled in with tags and bands, and two jams from different cards, one liked and one disliked with reasons such as "dusty drum machine" and "too slow"](docs/images/jams.jpg)

- Choose ready-made groups of websites, add your own, and say what you never want to see.
- No database. Everything is in plain JSON files on your hosting, behind your password.

## What you need

- Hosting with PHP 8.1 or newer, ideally Apache, and an FTP account
- Any AI that can search the web and write JSON. The guides use Claude.

## Set it up

1. **Get the app.** Download the ZIP from Releases if there is one, or run `npm ci && npm run build` and take what is in `dist/`.
2. **Upload it** by FTP into a new folder with a random name, such as `q7m2xk9d4t`.
3. **Open `install.php`** in that folder. It checks PHP, sets your password and gives you a key for your AI.
4. **Open the feed,** then write in Settings what you want, what you never want, and which websites to look at.
5. **Connect your AI.** Do it by hand with a file, or let a Claude scheduled job bring new posts every morning.
6. **Add it to your Home Screen,** then like and dislike. The next posts follow what you said.

The details: [installation](docs/install.md) · [connecting your AI](docs/connect-ai.md)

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

The fonts of the themes are under the SIL Open Font License, the build puts their licenses into `font-licenses.txt`.

The photos in the example pictures are free to use (CC0): [Ford Capri](https://commons.wikimedia.org/wiki/File:Ford_Capri_Mk_III_(18589628329).jpg) by Rob Mitchell, [workshop model](https://www.rawpixel.com/image/8057827/luthiers-workshop-model) from The Met, [garden](https://stocksnap.io/photo/vegetable-garden-LGNABNUOFF) by Matt Bango, [circuit board](https://stocksnap.io/photo/computer-board-CGZ3XDOZHV) by Lenharth Systems, [cottages](https://www.flickr.com/photos/89918055@N05/52388747751) by John K Thorne, and [plane](https://www.rawpixel.com/image/3303918/free-photo-image-apparel-cc0-clothing), [shutters](https://www.rawpixel.com/image/6038632/old-wooden-window-free-public-domain-cc0-photo) and [jam](https://www.rawpixel.com/image/5923151/photo-image-public-domain-fruit-food) from rawpixel. The bands and songs in them are made up, and their pictures, the cassette and the desert road, were drawn for this project.
