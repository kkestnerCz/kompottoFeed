# Connect your AI

All three ways use the same prompt: [prompts/find-posts.md](../prompts/find-posts.md). Start with the first one.

## 1. By hand

1. In the app: Settings → **Download feedback.json**.
2. Give the AI that file and the prompt. It has to be able to search the web.
3. Save its answer as `posts.json` and add it in Settings → **Add a posts file**.

## 2. Claude Code on your computer

Set the address and the key, then run the prompt:

```
export KOMPOTTO_URL="https://your-site.example/<folder>"
export KOMPOTTO_KEY="kf_…"
claude "Read prompts/find-posts.md and do it"
```

## 3. A Claude scheduled job, every morning

1. On claude.ai/code, make a cloud environment only for this job.
   - **Network access:** it has to reach many websites and your hosting, so allow full access. That is also why it should be a separate environment.
   - **Environment variables:** `KOMPOTTO_URL` and `KOMPOTTO_KEY`. Don't write the key into the prompt. Anyone who can edit the environment can read it.
2. In Claude Code, use `/schedule` and ask for a daily job in that environment, with the whole text of `prompts/find-posts.md` as its prompt. It needs no repo and no connectors.
3. Run it once by hand and look at the result.

**If the job can't reach your hosting,** its bot protection may be blocking it. Allow it there, or use one of the other two ways.

**After an update:** the prompt of a scheduled job is a copy. It doesn't change when the app does. When an update changes `prompts/find-posts.md`, replace the whole prompt of the job with the new text. An old copy keeps bringing articles, but no jams, for example. The app then says in the feed and in Settings that the prompt probably misses that part.

**Jams:** with music cards filled in, the job also has to reach `www.youtube.com`.

**If the connection breaks sometimes,** the prompt tries again by itself, for several minutes.

**GitHub pages:** cloud jobs may not be able to open repos they weren't given. GitHub projects can still come through sites that write about them.

## Is it safe?

The AI reads strange websites, and a page can try to give it orders. So the key can only read your feedback and add posts, the app accepts only plain text and normal links, and your password is never given to the AI. Your likes, notes, wishes and music cards are sent to the AI, so don't write secrets in them.
