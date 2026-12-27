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
const VIDEO_LUCU_ID = "1489994367375638784";

async function api(method, endpoint, body = undefined) {
  const headers = {
    Authorization: `Bot ${token}`,
    "User-Agent": "DiscordBot (RemoveVideoLucu, 1.0)",
    "X-Audit-Log-Reason": encodeURIComponent("Hapus channel video-lucu atas permintaan Owner"),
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

async function main() {
  // 1. Update Rule 02 in 📜┃welcome-rules so it links to 👀┃spill-dong instead of #deleted-channel
  const me = await api("GET", "/users/@me");
  const welcomeMsgs = await api("GET", `/channels/${CONFIG.CHANNELS.WELCOME}/messages?limit=10`);
  for (const msg of welcomeMsgs) {
    if (msg.author?.id !== me.id || !Array.isArray(msg.embeds)) continue;
    const raw = JSON.stringify(msg.embeds);
    if (!raw.includes(VIDEO_LUCU_ID)) continue;
    const updatedEmbeds = JSON.parse(raw.replaceAll(VIDEO_LUCU_ID, CONFIG.CHANNELS.SPILL_DONG));
    await api("PATCH", `/channels/${CONFIG.CHANNELS.WELCOME}/messages/${msg.id}`, {
      embeds: updatedEmbeds,
    });
    console.log(`[updated] 📜┃welcome-rules (msg ${msg.id}): link diarahkan ke 👀┃spill-dong`);
  }

  // 2. Add "Video & Meme" tag to 👀┃spill-dong so funny clips have a clean home
  const forum = await api("GET", `/channels/${CONFIG.CHANNELS.SPILL_DONG}`);
  const tags = Array.isArray(forum.available_tags) ? [...forum.available_tags] : [];
  if (!tags.some((t) => t.name.toLowerCase().includes("video"))) {
    tags.push({ name: "Video & Meme", emoji_name: "😂" });
    await api("PATCH", `/channels/${CONFIG.CHANNELS.SPILL_DONG}`, { available_tags: tags });
    console.log("[updated] Tag '😂 Video & Meme' ditambahkan ke 👀┃spill-dong");
  }

  // 3. Delete 🎬┃video-lucu
  const channels = await api("GET", `/guilds/${CONFIG.GUILD_ID}/channels`);
  if (channels.some((c) => c.id === VIDEO_LUCU_ID)) {
    await api("DELETE", `/channels/${VIDEO_LUCU_ID}`);
    console.log(`[deleted] 🎬┃video-lucu (${VIDEO_LUCU_ID}) berhasil dihapus.`);
  } else {
    console.log("[skip] 🎬┃video-lucu sudah tidak ada.");
  }
}

main().catch((err) => {
  console.error("GAGAL:", err.message);
  process.exit(1);
});
