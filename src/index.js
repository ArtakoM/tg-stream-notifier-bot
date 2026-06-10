// Twitch -> Telegram "stream is live" notifier (Cloudflare Worker)
//
// On a schedule it asks Twitch whether a channel is live. The first time a
// stream goes live it posts your custom message (with optional media) to a
// Telegram channel, then remembers it so it never posts the same stream twice.

const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const TWITCH_STREAMS_URL = "https://api.twitch.tv/helix/streams";

export default {
  // Runs automatically on the cron schedule defined in wrangler.toml.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      checkAndNotify(env).catch((err) => {
        console.error("scheduled check failed:", (err && err.stack) || err);
      })
    );
  },

  // Lets you test from a browser without waiting for the schedule.
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/test") {
        await sendTelegram(
          env,
          "✅ Test message from your Twitch notifier. If you can see this, posting works!",
          null
        );
        return text("Sent a test message to your Telegram channel.");
      }
      if (url.pathname === "/run") {
        return json(await checkAndNotify(env));
      }
      return text(
        "Twitch → Telegram notifier is deployed.\n\n" +
          "• Open /test to send a test post to your channel.\n" +
          "• Open /run to force a live-check right now.\n" +
          "It also runs automatically on a schedule."
      );
    } catch (err) {
      return text("Error: " + ((err && err.message) || err), 500);
    }
  },
};

async function checkAndNotify(env) {
  const login = (env.TWITCH_LOGIN || "").trim().toLowerCase();
  if (!login) throw new Error("TWITCH_LOGIN is not set.");

  const token = await getTwitchToken(env);
  const stream = await getStream(env, token, login);

  const stateKey = `live:${login}`;
  const lastStreamId = await env.STATE.get(stateKey);

  if (!stream) {
    // Offline. Keep the last id so a brief Twitch hiccup doesn't re-announce.
    return { live: false, login, announced: false };
  }

  // Live. Each stream session has a unique id, so we announce only the ones
  // we haven't announced yet (a new stream gets a new id).
  if (stream.id && stream.id === lastStreamId) {
    return { live: true, login, announced: false, reason: "already announced" };
  }

  const message = renderMessage(env, stream, login);
  const mediaUrl = env.MEDIA_URL && env.MEDIA_URL.trim() ? env.MEDIA_URL.trim() : null;
  await sendTelegram(env, message, mediaUrl);
  await env.STATE.put(stateKey, stream.id || "live");

  return { live: true, login, announced: true, streamId: stream.id };
}

async function getTwitchToken(env) {
  // App access token (client credentials grant), cached in KV until it nears expiry.
  const cached = await env.STATE.get("twitch_token", { type: "json" });
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.access_token && cached.expires_at - 60 > now) {
    return cached.access_token;
  }

  const body = new URLSearchParams({
    client_id: env.TWITCH_CLIENT_ID,
    client_secret: env.TWITCH_CLIENT_SECRET,
    grant_type: "client_credentials",
  });
  const res = await fetch(TWITCH_TOKEN_URL, { method: "POST", body });
  if (!res.ok) throw new Error(`Twitch token error ${res.status}: ${await res.text()}`);

  const data = await res.json();
  const record = { access_token: data.access_token, expires_at: now + (data.expires_in || 3600) };
  await env.STATE.put("twitch_token", JSON.stringify(record));
  return record.access_token;
}

async function getStream(env, token, login) {
  const res = await fetch(`${TWITCH_STREAMS_URL}?user_login=${encodeURIComponent(login)}`, {
    headers: { "Client-Id": env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Twitch streams error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return (data.data && data.data[0]) || null; // stream object, or null when offline
}

function renderMessage(env, stream, login) {
  const template =
    env.MESSAGE_TEXT && env.MESSAGE_TEXT.length
      ? env.MESSAGE_TEXT
      : "🔴 {streamer} is now LIVE on Twitch!\n{title}\n{url}";
  const url = `https://twitch.tv/${login}`;
  return template
    .replaceAll("{title}", stream.title || "")
    .replaceAll("{game}", stream.game_name || "")
    .replaceAll("{streamer}", stream.user_name || login)
    .replaceAll("{url}", url);
}

async function sendTelegram(env, message, mediaUrl) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set.");
  if (!chatId) throw new Error("TELEGRAM_CHAT_ID is not set.");

  const parseMode = env.PARSE_MODE && env.PARSE_MODE.trim();
  let method, payload;

  if (mediaUrl) {
    // Telegram captions are limited to 1024 characters.
    method = "sendPhoto";
    payload = { chat_id: chatId, photo: mediaUrl, caption: clamp(message, 1024) };
  } else {
    // Plain text messages are limited to 4096 characters.
    method = "sendMessage";
    payload = { chat_id: chatId, text: clamp(message, 4096), disable_web_page_preview: false };
  }
  if (parseMode) payload.parse_mode = parseMode;

  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`Telegram ${method} failed: ${JSON.stringify(data)}`);
  return data;
}

function clamp(s, max) {
  if (!s) return s;
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

function text(body, status = 200) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
