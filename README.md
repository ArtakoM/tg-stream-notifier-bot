# Twitch → Telegram Live Notifier

Posts a message to your Telegram channel the moment a Twitch stream goes live —
with your own custom text and an optional image. Runs **free** on Cloudflare
Workers (no credit card needed) and checks Twitch every minute.

You only edit settings; you never need to touch the code.

---

## What you'll need (all free)

- A **Telegram** account (to create the bot and own the channel).
- A **Twitch** account (to register a free app for the API).
- A **Cloudflare** account (free — no credit card).
- **Node.js** installed on your computer for the one-time setup:
  https://nodejs.org (pick the "LTS" version, click through the installer).

Set-up takes about 15 minutes once. After that it runs by itself.

---

## Part 1 — Create the Telegram bot

1. In Telegram, open a chat with **@BotFather**.
2. Send `/newbot`, then follow the prompts (give it a name and a username).
3. BotFather replies with a **token** like `123456:ABC-DEF...`. **Copy it** — this
   is your `TELEGRAM_BOT_TOKEN`. Keep it private.

## Part 2 — Let the bot post to your channel

1. Open your channel → its name at the top → **Administrators** → **Add Admin**.
2. Search for your bot's username and add it.
3. Make sure **Post Messages** is turned **on**, then save.
4. Your channel address is `@itsusername` (it must be a **public** channel/group).
   That's your `TELEGRAM_CHAT_ID`.

> If posts should look like they come from the channel itself, use a **Channel**.
> In a restricted **Group**, posts show the bot's name. Both work the same here.

## Part 3 — Get Twitch credentials

1. Go to https://dev.twitch.tv/console/apps and log in.
2. Click **Register Your Application**.
   - Name: anything (e.g. "My Stream Notifier")
   - OAuth Redirect URL: `http://localhost` (required, but unused here)
   - Category: **Application Integration**
3. Create it, then click **Manage**.
4. Copy the **Client ID** → this is `TWITCH_CLIENT_ID`.
5. Click **New Secret**, confirm, and copy it → this is `TWITCH_CLIENT_SECRET`.

## Part 4 — Deploy to Cloudflare

Open a terminal **in this project folder** and run these in order:

```bash
# 1. Install the tooling
npm install

# 2. Sign in to Cloudflare (opens your browser to approve)
npx wrangler login

# 3. Create the storage, then copy the printed id
npx wrangler kv namespace create STATE
```

Open **wrangler.toml** and:
- paste that id into the `id = "..."` line at the bottom, and
- set `TWITCH_LOGIN`, `TELEGRAM_CHAT_ID`, `MESSAGE_TEXT`, and (optionally) `MEDIA_URL`.

Then add your three secrets (paste each value when prompted — nothing is shown on
screen, that's normal):

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TWITCH_CLIENT_ID
npx wrangler secret put TWITCH_CLIENT_SECRET
```

Finally, deploy:

```bash
npx wrangler deploy
```

It prints a URL like `https://tg-stream-notifier.YOURNAME.workers.dev`.

## Part 5 — Test it

Open these in your browser (replace with your printed URL):

- `https://.../test` → sends a test post to your channel. Seeing it means posting
  works. ✅
- `https://.../run` → forces an immediate Twitch check (announces if the streamer
  is live right now).

After that, it runs on its own every minute. It announces **once** per stream.

---

## Changing the text or image later (the easy way)

You don't need your computer for this:

1. Go to the **Cloudflare dashboard** → **Workers & Pages** → your worker.
2. **Settings** → **Variables and Secrets**.
3. Edit `MESSAGE_TEXT` and/or `MEDIA_URL`, then **Save**.

Changes take effect on the next check — no redeploy needed.

**Message placeholders** (auto-filled each time):

| Placeholder  | Becomes                       |
| ------------ | ----------------------------- |
| `{streamer}` | the streamer's display name   |
| `{title}`    | the stream title              |
| `{game}`     | the category / game           |
| `{url}`      | link to the Twitch channel    |

Example: `🔴 {streamer} just went live with {game}!\n{title}\nWatch: {url}`

**Image tips:** `MEDIA_URL` must be a direct, public link ending in `.jpg`/`.png`,
under ~5 MB. Leave it empty `""` for text-only posts.

---

## Troubleshooting

- **No post appears** — confirm `/test` works. If it doesn't, the bot isn't an
  admin of the channel yet, or **Post Messages** is off (Part 2).
- **"chat not found"** — `TELEGRAM_CHAT_ID` is wrong. For a public channel it's
  `@username` (with the @), and the channel must be public.
- **Twitch 401 error** — wrong `TWITCH_CLIENT_ID`/`TWITCH_CLIENT_SECRET`.
- **See live logs** while testing: `npx wrangler tail`.
- **Re-test an announcement** for a stream that's already live: clear its memory,
  then visit `/run` again:
  ```bash
  npx wrangler kv key delete --binding STATE "live:yourtwitchname"
  ```
- **`kv namespace` command errors** on older tooling — try `kv:namespace` instead.

---

## What it costs

Nothing. Cloudflare's free plan covers this easily: a once-a-minute check is about
1,440 runs/day (the free limit is 100,000/day), and storage use is tiny. No credit
card required.

## How it works (for the curious)

Every minute the Worker asks Twitch's API whether `TWITCH_LOGIN` is live. Each
stream has a unique id; when it sees an id it hasn't announced, it posts your
message to Telegram and remembers that id in Cloudflare KV — so you get exactly
one notification per stream, even though it checks constantly.
