import { CONFIG } from "../src/config.mjs";
import { loadEnv } from "../src/storage.mjs";

loadEnv();
let token = (process.env.DISCORD_BOT_TOKEN || "").trim();
if (token.toLowerCase().startsWith("bot ")) token = token.slice(4).trim();
if (!token) {
  console.error("ERROR: DISCORD_BOT_TOKEN belum diisi di .env");
  process.exit(1);
}

const API_BASE = "https://discord.com/api/v10";

async function api(method, endpoint, body = undefined) {
  const headers = {
    Authorization: `Bot ${token}`,
    "User-Agent": "DiscordBot (SetupMovieChannel, 1.0)",
    "X-Audit-Log-Reason": encodeURIComponent("Ubah voice Nongkrong menjadi Movie HD"),
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`Discord API ${res.status} ${method} ${endpoint}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const MOVIE_CH_ID = "1586360850300543038";

async function main() {
  // 1. Rename ☕ │ Nongkrong -> 🎬 │ Movie with 96kbps audio + FULL HD video quality mode (2)
  const updated = await api("PATCH", `/channels/${MOVIE_CH_ID}`, {
    name: "🎬 │ Movie",
    bitrate: 96000,
    video_quality_mode: 2, // FULL (720p HD) for crisp movie screenshare
    user_limit: 0,
    permission_overwrites: [],
  });
  console.log(`[updated] Voice channel: ${updated.name} (bitrate=${updated.bitrate}, video_quality_mode=${updated.video_quality_mode})`);

  // 2. Clean logical ordering under ✦・VOICE LOUNGE: Liga Subuh -> Podcast -> Movie -> Music Room -> AFK
  await api("PATCH", `/guilds/${CONFIG.GUILD_ID}/channels`, [
    { id: CONFIG.CHANNELS.VC_LIGA_SUBUH, position: 0 },
    { id: CONFIG.CHANNELS.VC_PODCAST, position: 1 },
    { id: MOVIE_CH_ID, position: 2 },
    { id: CONFIG.CHANNELS.VC_MUSIC, position: 3 },
    { id: CONFIG.CHANNELS.VC_AFK, position: 4 },
  ]);
  console.log("[reordered] Urutan VOICE LOUNGE: Liga Subuh → Podcast → Movie → Music Room → AFK");

  // 3. Post a sleek Movie Room info card inside 🎬 │ Movie's voice text chat (only once)
  const me = await api("GET", "/users/@me");
  const existingMsgs = await api("GET", `/channels/${MOVIE_CH_ID}/messages?limit=10`);
  const alreadyHasCard = existingMsgs.some((m) => m.author?.id === me.id && m.embeds?.length > 0);

  if (!alreadyHasCard) {
    const sent = await api("POST", `/channels/${MOVIE_CH_ID}/messages`, {
      embeds: [
        {
          color: CONFIG.COLORS.GOLD,
          author: {
            name: "22HOURS OFC  •  MOVIE ROOM",
            icon_url: CONFIG.ICON_URL,
          },
          title: "🎬  Ruang Nobar — 22Hours Ofc",
          description: [
            "Ruang khusus untuk nonton bareng film, series, anime, atau video panjang bersama.",
            "",
            `• Kualitas audio **96 kbps** & video **HD (Full)** sudah diaktifkan.`,
            `• Mau ajak yang lain nobar? Mention <@&${CONFIG.TAG_ROLES.NOBAR}> di <#${CONFIG.CHANNELS.LOUNGE}>.`,
            "• Gunakan chat voice ini untuk drop judul, link, atau komentar selama nobar tanpa mengganggu mic.",
          ].join("\n"),
          footer: {
            text: "Selamat menonton — atur mic & soundboard secukupnya saat film berjalan.",
            icon_url: CONFIG.ICON_URL,
          },
        },
      ],
      allowed_mentions: { parse: [] },
    });
    await api("PUT", `/channels/${MOVIE_CH_ID}/pins/${sent.id}`).catch(() => {});
    console.log(`[sent & pinned] Kartu info Movie Room (msg ${sent.id})`);
  } else {
    console.log("[skip] Kartu info Movie Room sudah ada.");
  }
}

main().catch((err) => {
  console.error("GAGAL:", err.message);
  process.exit(1);
});
