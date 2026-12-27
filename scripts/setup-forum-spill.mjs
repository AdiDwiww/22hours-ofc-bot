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
const CAT_MEDIA_ID = "1586360829173964891";

async function api(method, endpoint, body = undefined) {
  const headers = {
    Authorization: `Bot ${token}`,
    "User-Agent": "DiscordBot (SetupForumSpill, 1.0)",
    "X-Audit-Log-Reason": encodeURIComponent("Aktifkan Community & buat Forum Gallery spill-dong"),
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
  // 1. Enable Community Server (free) if not already enabled
  const guild = await api("GET", `/guilds/${CONFIG.GUILD_ID}`);
  const features = Array.isArray(guild.features) ? [...guild.features] : [];

  if (!features.includes("COMMUNITY")) {
    features.push("COMMUNITY");
    const updatedGuild = await api("PATCH", `/guilds/${CONFIG.GUILD_ID}`, {
      features,
      rules_channel_id: CONFIG.CHANNELS.WELCOME,
      public_updates_channel_id: CONFIG.CHANNELS.STAFF_ROOM,
      verification_level: Math.max(1, guild.verification_level ?? 1),
      explicit_content_filter: 2, // Required by Discord Community
      default_message_notifications: 1,
    });
    console.log("[community] Mode Community Server AKTIF! Features:", updatedGuild.features.join(", "));
  } else {
    console.log("[community] Mode Community Server sudah aktif.");
  }

  // 2. Create or update 👀┃spill-dong Forum Channel (Gallery View)
  const channels = await api("GET", `/guilds/${CONFIG.GUILD_ID}/channels`);
  const existingForum = channels.find((c) => c.type === 15 && c.name.includes("spill-dong"));

  const forumSpec = {
    type: 15, // GUILD_FORUM
    name: "👀┃spill-dong",
    parent_id: CAT_MEDIA_ID,
    topic:
      "Spill setup meja, kuliner, rekomendasi film/game, momen random, atau minta saran barang — kasih judul seru & foto biar galeri makin rapi!",
    default_forum_layout: 2, // GALLERY_VIEW (2-column visual card grid!)
    default_sort_order: 0, // LATEST_ACTIVITY
    default_reaction_emoji: { emoji_name: "🔥" },
    available_tags: [
      { name: "Setup", emoji_name: "🖥️" },
      { name: "Kuliner", emoji_name: "🍔" },
      { name: "Rekomendasi Film", emoji_name: "🎬" },
      { name: "Momen Random", emoji_name: "📸" },
      { name: "Tanya / Saran", emoji_name: "💬" },
    ],
  };

  let forumChannel;
  if (existingForum) {
    forumChannel = await api("PATCH", `/channels/${existingForum.id}`, {
      name: forumSpec.name,
      parent_id: forumSpec.parent_id,
      topic: forumSpec.topic,
      default_forum_layout: forumSpec.default_forum_layout,
      default_sort_order: forumSpec.default_sort_order,
      default_reaction_emoji: forumSpec.default_reaction_emoji,
      available_tags: forumSpec.available_tags,
    });
    console.log(`[updated] Forum Gallery: ${forumChannel.name} (${forumChannel.id})`);
  } else {
    forumChannel = await api("POST", `/guilds/${CONFIG.GUILD_ID}/channels`, forumSpec);
    console.log(`[created] Forum Gallery: ${forumChannel.name} (${forumChannel.id})`);
  }

  // 3. Order cleanly inside ✦・MEDIA & UTILITY
  await api("PATCH", `/guilds/${CONFIG.GUILD_ID}/channels`, [
    { id: forumChannel.id, position: 0 },
    { id: CONFIG.CHANNELS.VIDEO_LUCU, position: 1 },
    { id: CONFIG.CHANNELS.GALERI, position: 2 },
    { id: CONFIG.CHANNELS.BOT_COMMANDS, position: 3 },
  ]);
  console.log("[reordered] Urutan MEDIA & UTILITY: spill-dong → video-lucu → galeri-momen → bot-commands");
  console.log("FORUM_SPILL_ID=" + forumChannel.id);
}

main().catch((err) => {
  console.error("GAGAL:", err.message);
  process.exit(1);
});
