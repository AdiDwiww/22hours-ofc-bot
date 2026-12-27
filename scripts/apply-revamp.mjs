import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const ENV_PATH = path.join(ROOT_DIR, ".env");
const API_BASE = "https://discord.com/api/v10";

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1).trim();
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnv(ENV_PATH);
let token = (process.env.DISCORD_BOT_TOKEN || "").trim();
if (token.toLowerCase().startsWith("bot ")) token = token.slice(4).trim();
if (!token) {
  console.error("ERROR: DISCORD_BOT_TOKEN belum diisi di .env");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, endpoint, body = undefined, retries = 5) {
  const headers = {
    Authorization: `Bot ${token}`,
    "User-Agent": "DiscordBot (UpdateServerRevamp, 1.0)",
    "X-Audit-Log-Reason": encodeURIComponent("22Hours Ofc server revamp"),
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 429 && retries > 0) {
    const data = await res.json().catch(() => ({}));
    const waitMs = Math.ceil(((data.retry_after ?? 1) + 0.35) * 1000);
    console.log(`  [rate-limit] menunggu ${waitMs}ms...`);
    await sleep(waitMs);
    return api(method, endpoint, body, retries - 1);
  }

  const remaining = res.headers.get("x-ratelimit-remaining");
  const resetAfter = Number(res.headers.get("x-ratelimit-reset-after") || "0");
  if (remaining === "0" && resetAfter > 0) {
    await sleep(Math.ceil((resetAfter + 0.15) * 1000));
  }

  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Discord API ${res.status} ${method} ${endpoint}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

// Permission bit helpers
const P = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  PRIORITY_SPEAKER: 1n << 8n,
  STREAM: 1n << 9n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  USE_EXTERNAL_EMOJIS: 1n << 18n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  USE_VAD: 1n << 25n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  USE_EXTERNAL_STICKERS: 1n << 37n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
  USE_EMBEDDED_ACTIVITIES: 1n << 39n,
  MODERATE_MEMBERS: 1n << 40n,
  USE_SOUNDBOARD: 1n << 42n,
  USE_EXTERNAL_SOUNDS: 1n << 45n,
  SEND_VOICE_MESSAGES: 1n << 46n,
  SEND_POLLS: 1n << 49n,
};

const bits = (...flags) => flags.reduce((acc, f) => acc | f, 0n).toString();

const GUILD_ID = "1489994365173764176";
const OWNER_ID = "1134536891304247316";
const ICON_URL =
  "https://cdn.discordapp.com/icons/1489994365173764176/6f3add8896e848400a66ffa9a665ca66.png?size=128";

// Existing preserved IDs from audit backup
const EXISTING = {
  catInformation: "1489994367375638779",
  catText: "1489994367375638783",
  catVoice: "1489994367375638787",
  chOldWelcome: "1489994367375638780", // has Jockie Music command history -> repurpose as bot-commands
  chAnnouncements: "1489994367375638781",
  chResources: "1489994367375638782", // empty -> repurpose as server-guide
  chVideoLucu: "1489994367375638784",
  chFormal: "1489994367375638785",
  chOffTopic: "1489994367375638786", // empty -> repurpose as lounge
  vcLigaSubuh: "1489994367375638788",
  vcPodcast: "1489994367648399360",
  roleJockie: "1489995540056768616",
  roleMee6: "1489996950622179443",
  roleServerStudio: "1586357279643406399",
  botIds: ["412347257233604609", "159985870458322944", "1586356628792410233"],
};

async function main() {
  console.log("=== MEMULAI REVAMP 22HOURS OFC ===\n");

  const currentRoles = await api("GET", `/guilds/${GUILD_ID}/roles`);
  const currentChannels = await api("GET", `/guilds/${GUILD_ID}/channels`);

  // 1. Update @everyone permissions: keep all friendly features, remove MENTION_EVERYONE
  console.log("1. Merapikan izin @everyone...");
  const everyoneRole = currentRoles.find((r) => r.id === GUILD_ID);
  const currentEveryoneBits = BigInt(everyoneRole.permissions);
  const cleanEveryoneBits = (currentEveryoneBits & ~P.MENTION_EVERYONE).toString();
  await api("PATCH", `/guilds/${GUILD_ID}/roles/${GUILD_ID}`, {
    permissions: cleanEveryoneBits,
  });

  // 2. Create or update roles (idempotent by name)
  console.log("2. Membuat & merapikan role (palet Muted Luxury)...");
  const modPerms = bits(
    P.VIEW_AUDIT_LOG,
    P.KICK_MEMBERS,
    P.MODERATE_MEMBERS,
    P.MANAGE_MESSAGES,
    P.MANAGE_NICKNAMES,
    P.MANAGE_THREADS,
    P.MUTE_MEMBERS,
    P.DEAFEN_MEMBERS,
    P.MOVE_MEMBERS,
    P.PRIORITY_SPEAKER,
    P.MENTION_EVERYONE
  );
  const innerCirclePerms = bits(P.PRIORITY_SPEAKER);
  const baseRolePerms = "0";

  const roleSpecs = [
    {
      key: "founder",
      name: "Founder",
      color: 0xd4af37, // Champagne Gold
      hoist: true,
      mentionable: false,
      permissions: bits(P.ADMINISTRATOR),
    },
    {
      key: "admin",
      name: "Admin",
      color: 0xc98a6b, // Warm Bronze
      hoist: true,
      mentionable: false,
      permissions: bits(P.ADMINISTRATOR),
    },
    {
      key: "moderator",
      name: "Moderator",
      color: 0x6c8ead, // Steel Blue
      hoist: true,
      mentionable: true,
      permissions: modPerms,
    },
    {
      key: "innerCircle",
      name: "Inner Circle",
      color: 0x81b29a, // Muted Sage
      hoist: true,
      mentionable: false,
      permissions: innerCirclePerms,
    },
    {
      key: "member",
      name: "Member",
      color: 0xa8b2c1, // Soft Slate Silver
      hoist: true,
      mentionable: false,
      permissions: baseRolePerms,
    },
    {
      key: "bots",
      name: "Bots",
      color: 0x5c677d, // Muted Charcoal
      hoist: true,
      mentionable: false,
      permissions: baseRolePerms,
    },
  ];

  const roleIds = {};
  for (const spec of roleSpecs) {
    const existing = currentRoles.find((r) => r.name === spec.name && !r.managed);
    if (existing) {
      const updated = await api("PATCH", `/guilds/${GUILD_ID}/roles/${existing.id}`, {
        name: spec.name,
        color: spec.color,
        hoist: spec.hoist,
        mentionable: spec.mentionable,
        permissions: spec.permissions,
      });
      roleIds[spec.key] = updated.id;
      console.log(`   [updated] ${spec.name} (${updated.id})`);
    } else {
      const created = await api("POST", `/guilds/${GUILD_ID}/roles`, {
        name: spec.name,
        color: spec.color,
        hoist: spec.hoist,
        mentionable: spec.mentionable,
        permissions: spec.permissions,
      });
      roleIds[spec.key] = created.id;
      console.log(`   [created] ${spec.name} (${created.id})`);
    }
  }

  // Reorder roles below Server Studio cleanly
  console.log("3. Menyusun hierarki role...");
  const desiredTopToBottom = [
    roleIds.founder,
    roleIds.admin,
    roleIds.moderator,
    roleIds.innerCircle,
    roleIds.member,
    roleIds.bots,
    EXISTING.roleJockie,
    EXISTING.roleMee6,
  ];

  // Trigger Discord role-position normalization first (newly created roles all start at pos=1)
  let latestRoles = await api("GET", `/guilds/${GUILD_ID}/roles`);
  let botRole = latestRoles.find((r) => r.id === EXISTING.roleServerStudio);
  if (botRole && botRole.position <= desiredTopToBottom.length) {
    latestRoles = await api("PATCH", `/guilds/${GUILD_ID}/roles`, [
      { id: roleIds.founder, position: Math.max(1, botRole.position - 1) },
    ]);
    botRole = latestRoles.find((r) => r.id === EXISTING.roleServerStudio);
  }

  if (botRole && botRole.position > desiredTopToBottom.length) {
    const startPos = botRole.position - 1;
    const roleOrderPayload = desiredTopToBottom.map((id, idx) => ({
      id,
      position: startPos - idx,
    }));
    await api("PATCH", `/guilds/${GUILD_ID}/roles`, roleOrderPayload);
  } else {
    // Fallback: bubble bottom-to-top strictly below Server Studio
    for (const id of [...desiredTopToBottom].reverse()) {
      const targetPos = Math.max(1, (botRole?.position ?? 2) - 1);
      latestRoles = await api("PATCH", `/guilds/${GUILD_ID}/roles`, [{ id, position: targetPos }]);
      botRole = latestRoles.find((r) => r.id === EXISTING.roleServerStudio);
    }
  }

  // Assign Founder to Owner & Bots to all 3 bots
  console.log("4. Memasang role Founder ke Owner & role Bots ke semua bot...");
  await api("PUT", `/guilds/${GUILD_ID}/members/${OWNER_ID}/roles/${roleIds.founder}`);
  for (const botId of EXISTING.botIds) {
    await api("PUT", `/guilds/${GUILD_ID}/members/${botId}/roles/${roleIds.bots}`);
  }

  // Permission overwrites templates
  const infoOverwrites = [
    {
      id: GUILD_ID,
      type: 0,
      allow: bits(P.VIEW_CHANNEL, P.READ_MESSAGE_HISTORY, P.ADD_REACTIONS),
      deny: bits(
        P.SEND_MESSAGES,
        P.CREATE_PUBLIC_THREADS,
        P.CREATE_PRIVATE_THREADS,
        P.SEND_MESSAGES_IN_THREADS,
        P.SEND_POLLS
      ),
    },
    {
      id: roleIds.moderator,
      type: 0,
      allow: bits(
        P.VIEW_CHANNEL,
        P.SEND_MESSAGES,
        P.EMBED_LINKS,
        P.ATTACH_FILES,
        P.MANAGE_MESSAGES,
        P.READ_MESSAGE_HISTORY,
        P.ADD_REACTIONS
      ),
      deny: "0",
    },
  ];

  const managementOverwrites = [
    {
      id: GUILD_ID,
      type: 0,
      allow: "0",
      deny: bits(P.VIEW_CHANNEL),
    },
    {
      id: roleIds.admin,
      type: 0,
      allow: bits(
        P.VIEW_CHANNEL,
        P.SEND_MESSAGES,
        P.READ_MESSAGE_HISTORY,
        P.EMBED_LINKS,
        P.ATTACH_FILES,
        P.MANAGE_MESSAGES
      ),
      deny: "0",
    },
    {
      id: roleIds.moderator,
      type: 0,
      allow: bits(
        P.VIEW_CHANNEL,
        P.SEND_MESSAGES,
        P.READ_MESSAGE_HISTORY,
        P.EMBED_LINKS,
        P.ATTACH_FILES
      ),
      deny: "0",
    },
  ];

  const logsOverwrites = [
    {
      id: GUILD_ID,
      type: 0,
      allow: "0",
      deny: bits(P.VIEW_CHANNEL),
    },
    {
      id: roleIds.admin,
      type: 0,
      allow: bits(P.VIEW_CHANNEL, P.READ_MESSAGE_HISTORY, P.MANAGE_MESSAGES),
      deny: "0",
    },
    {
      id: roleIds.moderator,
      type: 0,
      allow: bits(P.VIEW_CHANNEL, P.READ_MESSAGE_HISTORY),
      deny: bits(P.SEND_MESSAGES),
    },
  ];

  const afkOverwrites = [
    {
      id: GUILD_ID,
      type: 0,
      allow: bits(P.VIEW_CHANNEL, P.CONNECT),
      deny: bits(
        P.SPEAK,
        P.STREAM,
        P.USE_SOUNDBOARD,
        P.USE_EXTERNAL_SOUNDS,
        P.SEND_MESSAGES
      ),
    },
  ];

  // Helper to find or create a channel/category
  async function ensureChannel(spec) {
    const found = currentChannels.find(
      (c) =>
        c.type === spec.type &&
        c.name.toLowerCase() === spec.name.toLowerCase() &&
        (spec.parent_id === undefined || c.parent_id === spec.parent_id)
    );
    if (found) {
      const updated = await api("PATCH", `/channels/${found.id}`, {
        name: spec.name,
        parent_id: spec.parent_id ?? null,
        topic: spec.topic,
        bitrate: spec.bitrate,
        permission_overwrites: spec.permission_overwrites,
      });
      console.log(`   [updated] ${updated.name} (${updated.id})`);
      return updated;
    }
    const created = await api("POST", `/guilds/${GUILD_ID}/channels`, spec);
    currentChannels.push(created);
    console.log(`   [created] ${created.name} (${created.id})`);
    return created;
  }

  // 5. Rename existing categories & create missing ones
  console.log("5. Menata kategori...");
  await api("PATCH", `/channels/${EXISTING.catInformation}`, {
    name: "✦・INFORMATION",
    permission_overwrites: infoOverwrites,
  });
  await api("PATCH", `/channels/${EXISTING.catText}`, {
    name: "✦・LOUNGE",
    permission_overwrites: [],
  });
  await api("PATCH", `/channels/${EXISTING.catVoice}`, {
    name: "✦・VOICE LOUNGE",
    permission_overwrites: [],
  });

  const catMedia = await ensureChannel({
    type: 4,
    name: "✦・MEDIA & UTILITY",
    permission_overwrites: [],
  });
  const catManagement = await ensureChannel({
    type: 4,
    name: "✦・MANAGEMENT",
    permission_overwrites: managementOverwrites,
  });

  // 6. Update existing channels (preserving ALL history) & create new ones
  console.log("6. Menata & memperbagus channel (tanpa menghapus chat lama)...");

  // Brand-new spotless welcome-rules
  const chWelcome = await ensureChannel({
    type: 0,
    name: "📜┃welcome-rules",
    parent_id: EXISTING.catInformation,
    topic:
      "Selamat datang di 22Hours Ofc — baca aturan singkat & etika ruang bersama sebelum mulai nongkrong.",
    permission_overwrites: infoOverwrites,
  });

  // Existing announcements
  await api("PATCH", `/channels/${EXISTING.chAnnouncements}`, {
    name: "🔔┃announcements",
    parent_id: EXISTING.catInformation,
    topic: "Pengumuman resmi, agenda kumpul, dan pembaruan penting dari tim 22Hours Ofc.",
    permission_overwrites: infoOverwrites,
  });

  // Existing resources (was empty) -> server-guide
  await api("PATCH", `/channels/${EXISTING.chResources}`, {
    name: "🧭┃server-guide",
    parent_id: EXISTING.catInformation,
    topic: "Peta singkat channel, hierarki role, dan daftar perintah cepat Jockie Music & MEE6.",
    permission_overwrites: infoOverwrites,
  });

  // Existing off-topic (was empty) -> lounge
  await api("PATCH", `/channels/${EXISTING.chOffTopic}`, {
    name: "☕┃lounge",
    parent_id: EXISTING.catText,
    topic: "Ruang nongkrong santai 24/7 — ngobrol bebas, sharing keseharian, dan bahas apa saja dengan nyaman.",
    permission_overwrites: [],
  });

  // Existing formal -> formal
  await api("PATCH", `/channels/${EXISTING.chFormal}`, {
    name: "💼┃formal",
    parent_id: EXISTING.catText,
    topic: "Ruang diskusi serius — kerjaan, kuliah, bisnis, teknologi, dan bertukar insight secara terarah.",
    permission_overwrites: [],
  });

  // Existing link-video-lucu -> video-lucu under Media & Utility
  await api("PATCH", `/channels/${EXISTING.chVideoLucu}`, {
    name: "🎬┃video-lucu",
    parent_id: catMedia.id,
    topic: "Tempat drop link video lucu, klip kocak, dan hiburan ringan biar suasana tetap cair.",
    permission_overwrites: [],
  });

  // New galeri-momen
  const chGaleri = await ensureChannel({
    type: 0,
    name: "📸┃galeri-momen",
    parent_id: catMedia.id,
    topic: "Bagikan foto momen nongkrong, setup meja, makanan, karya, atau potret harian kamu.",
    permission_overwrites: [],
  });

  // Existing old welcome-and-rules (full of Jockie Music commands!) -> bot-commands under Media & Utility
  await api("PATCH", `/channels/${EXISTING.chOldWelcome}`, {
    name: "🎛️┃bot-commands",
    parent_id: catMedia.id,
    topic: "Khusus perintah bot (Jockie Music, MEE6, cek rank/level) supaya ruang obrolan utama tetap bersih.",
    permission_overwrites: [],
  });

  // Voice channels (upgrade bitrate to 96kbps!)
  const vcNongkrong = await ensureChannel({
    type: 2,
    name: "☕ │ Nongkrong",
    parent_id: EXISTING.catVoice,
    bitrate: 96000,
    permission_overwrites: [],
  });

  await api("PATCH", `/channels/${EXISTING.vcLigaSubuh}`, {
    name: "🌙 │ Liga Subuh",
    parent_id: EXISTING.catVoice,
    bitrate: 96000,
    permission_overwrites: [],
  });

  await api("PATCH", `/channels/${EXISTING.vcPodcast}`, {
    name: "🎙️ │ Podcast",
    parent_id: EXISTING.catVoice,
    bitrate: 96000,
    permission_overwrites: [],
  });

  const vcMusic = await ensureChannel({
    type: 2,
    name: "🎧 │ Music Room",
    parent_id: EXISTING.catVoice,
    bitrate: 96000,
    permission_overwrites: [],
  });

  const vcAfk = await ensureChannel({
    type: 2,
    name: "💤 │ AFK",
    parent_id: EXISTING.catVoice,
    bitrate: 64000,
    permission_overwrites: afkOverwrites,
  });

  // Management private channels
  const chStaff = await ensureChannel({
    type: 0,
    name: "🔐┃staff-room",
    parent_id: catManagement.id,
    topic: "Ruang koordinasi privat khusus Founder, Admin, dan Moderator 22Hours Ofc.",
    permission_overwrites: managementOverwrites,
  });

  const chLogs = await ensureChannel({
    type: 0,
    name: "📑┃server-logs",
    parent_id: catManagement.id,
    topic: "Catatan aktivitas & moderasi server (siap disambungkan ke log MEE6).",
    permission_overwrites: logsOverwrites,
  });

  // 7. Set exact clean channel ordering (parent_id already set per-channel in step 6)
  console.log("7. Menyusun urutan kategori & channel...");
  await api("PATCH", `/guilds/${GUILD_ID}/channels`, [
    // Categories
    { id: EXISTING.catInformation, position: 0 },
    { id: EXISTING.catText, position: 1 },
    { id: catMedia.id, position: 2 },
    { id: EXISTING.catVoice, position: 3 },
    { id: catManagement.id, position: 4 },

    // Information children
    { id: chWelcome.id, position: 0 },
    { id: EXISTING.chAnnouncements, position: 1 },
    { id: EXISTING.chResources, position: 2 },

    // Lounge children
    { id: EXISTING.chOffTopic, position: 0 },
    { id: EXISTING.chFormal, position: 1 },

    // Media & Utility children
    { id: EXISTING.chVideoLucu, position: 0 },
    { id: chGaleri.id, position: 1 },
    { id: EXISTING.chOldWelcome, position: 2 },

    // Voice Lounge children
    { id: vcNongkrong.id, position: 0 },
    { id: EXISTING.vcLigaSubuh, position: 1 },
    { id: EXISTING.vcPodcast, position: 2 },
    { id: vcMusic.id, position: 3 },
    { id: vcAfk.id, position: 4 },

    // Management children
    { id: chStaff.id, position: 0 },
    { id: chLogs.id, position: 1 },
  ]);

  // 8. Guild settings polish
  console.log("8. Memperbarui pengaturan server (AFK, System Channel, Notifikasi, Keamanan)...");
  await api("PATCH", `/guilds/${GUILD_ID}`, {
    default_message_notifications: 1, // Only @mentions
    verification_level: 1, // Low (verified email)
    explicit_content_filter: 1, // Scan media from members without roles
    afk_channel_id: vcAfk.id,
    afk_timeout: 900, // 15 menit
    system_channel_id: EXISTING.chOffTopic, // ☕┃lounge
    system_channel_flags: 0,
  });

  // 9. Send elegant editorial embeds (only if channel has no bot messages yet)
  console.log("9. Mengirim embed Welcome & Rules + Server Guide...");
  const existingWelcomeMsgs = await api("GET", `/channels/${chWelcome.id}/messages?limit=5`);
  if (existingWelcomeMsgs.length === 0) {
    await api("POST", `/channels/${chWelcome.id}/messages`, {
      embeds: [
        {
          color: 0xd4af37,
          author: {
            name: "22HOURS OFC  •  LOUNGE & COMMUNITY",
            icon_url: ICON_URL,
          },
          title: "Selamat Datang di 22Hours Ofc",
          description: [
            "Ruang nongkrong santai dengan nuansa yang nyaman, rapi, dan tetap saling menghargai.",
            "",
            `Mau sekadar ngobrol ringan di <#${EXISTING.chOffTopic}>, diskusi serius di <#${EXISTING.chFormal}>, atau begadang bareng di <#${EXISTING.vcLigaSubuh}> — anggap rumah sendiri.`,
          ].join("\n"),
          thumbnail: { url: ICON_URL },
        },
        {
          color: 0x2b2d31,
          title: "✦  Etika & Aturan Singkat",
          description:
            "Aturan dibuat ringkas supaya semua orang tetap betah dan bebas jadi diri sendiri.",
          fields: [
            {
              name: "01 · Saling Menghargai",
              value:
                "Jaga respek ke sesama member. Bercanda boleh asal tahu batas — hindari SARA, pelecehan, dan drama yang tidak perlu.",
            },
            {
              name: "02 · Pakai Channel Sesuai Tempatnya",
              value: `Ngobrol santai di <#${EXISTING.chOffTopic}>, bahasan serius di <#${EXISTING.chFormal}>, hiburan di <#${EXISTING.chVideoLucu}>, dan perintah bot di <#${EXISTING.chOldWelcome}>.`,
            },
            {
              name: "03 · No Spam & Promosi Sembarangan",
              value:
                "Hindari flooding chat, mention berlebihan tanpa alasan jelas, link mencurigakan, atau promosi tanpa izin pengelola.",
            },
            {
              name: "04 · Jaga Kenyamanan Voice",
              value:
                "Atur mic dan soundboard secukupnya saat di voice atau sesi Podcast supaya semua tetap nyaman ngobrol.",
            },
            {
              name: "05 · Privasi & Konten Aman",
              value:
                "Dilarang menyebarkan data pribadi (doxxing), konten NSFW, atau hal yang melanggar Discord Terms of Service.",
            },
          ],
          footer: {
            text: "22Hours Ofc  •  Santai, rapi, saling jaga.",
            icon_url: ICON_URL,
          },
        },
      ],
    });
    console.log("   [sent] Embed Welcome & House Rules -> 📜┃welcome-rules");
  } else {
    console.log("   [skip] 📜┃welcome-rules sudah berisi pesan.");
  }

  const existingGuideMsgs = await api("GET", `/channels/${EXISTING.chResources}/messages?limit=5`);
  if (existingGuideMsgs.length === 0) {
    await api("POST", `/channels/${EXISTING.chResources}/messages`, {
      embeds: [
        {
          color: 0xd4af37,
          author: {
            name: "22HOURS OFC  •  DIRECTORY",
            icon_url: ICON_URL,
          },
          title: "Panduan Singkat Server",
          description:
            "Navigasi cepat untuk mengenal setiap ruang, voice lounge, dan peran di **22Hours Ofc**.",
          fields: [
            {
              name: "✦  Ruang Obrolan",
              value: [
                `<#${EXISTING.chOffTopic}> — Tongkrongan utama, ngobrol santai 24/7`,
                `<#${EXISTING.chFormal}> — Diskusi serius, kerjaan, kuliah, & sharing insight`,
                `<#${EXISTING.chAnnouncements}> — Pengumuman resmi & agenda kumpul`,
              ].join("\n"),
            },
            {
              name: "✦  Media & Utilitas",
              value: [
                `<#${EXISTING.chVideoLucu}> — Link video lucu, meme, & klip santai`,
                `<#${chGaleri.id}> — Foto momen, setup meja, makanan, & karya`,
                `<#${EXISTING.chOldWelcome}> — Khusus perintah Jockie Music & MEE6`,
              ].join("\n"),
            },
            {
              name: "✦  Voice Lounge  *(96 kbps)*",
              value: [
                `<#${vcNongkrong.id}> — Ngobrol santai harian`,
                `<#${EXISTING.vcLigaSubuh}> — Sesi malam & begadang bareng`,
                `<#${EXISTING.vcPodcast}> — Ngobrol panjang & sesi podcast`,
                `<#${vcMusic.id}> — Dengerin musik bareng Jockie Music`,
                `<#${vcAfk.id}> — Otomatis pindah setelah 15 menit idle`,
              ].join("\n"),
            },
            {
              name: "✦  Hierarki Role",
              value: [
                `<@&${roleIds.founder}> · <@&${roleIds.admin}> · <@&${roleIds.moderator}> — Pengelola & penjaga kenyamanan server`,
                `<@&${roleIds.innerCircle}> — Member akrab / penghuni lama tongkrongan`,
                `<@&${roleIds.member}> — Member reguler 22Hours Ofc`,
                `<@&${roleIds.bots}> — Bot utilitas server`,
              ].join("\n"),
            },
          ],
        },
        {
          color: 0x81b29a,
          title: "🎛️  Perintah Cepat Bot",
          description: `Gunakan seluruh perintah bot di <#${EXISTING.chOldWelcome}> supaya ruang chat utama tetap bersih.`,
          fields: [
            {
              name: "🎧  Jockie Music",
              value: [
                "`m!play <judul/link>` — Putar lagu di voice channel",
                "`m!skip` · `m!pause` · `m!resume` — Kontrol pemutaran",
                "`m!queue` — Lihat antrean lagu",
                "`m!leave` — Keluarkan bot dari voice",
              ].join("\n"),
              inline: true,
            },
            {
              name: "📊  MEE6",
              value: [
                "`!rank` — Cek level & XP keaktifan",
                "`!levels` — Lihat leaderboard server",
              ].join("\n"),
              inline: true,
            },
          ],
          footer: {
            text: "Ada saran untuk server? Kabari Founder atau Admin kapan saja.",
            icon_url: ICON_URL,
          },
        },
      ],
    });
    console.log("   [sent] Embed Server Guide -> 🧭┃server-guide");
  } else {
    console.log("   [skip] 🧭┃server-guide sudah berisi pesan.");
  }

  console.log("\n=== REVAMP SELESAI DENGAN SUKSES ===");
  console.log("Ringkasan ID baru:", JSON.stringify({ roleIds, chWelcome: chWelcome.id, chGaleri: chGaleri.id, vcNongkrong: vcNongkrong.id, vcMusic: vcMusic.id, vcAfk: vcAfk.id, chStaff: chStaff.id, chLogs: chLogs.id }, null, 2));
}

main().catch((err) => {
  console.error("\nREVAMP GAGAL:", err.message);
  process.exit(1);
});
