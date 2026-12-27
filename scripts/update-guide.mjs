import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
    "User-Agent": "DiscordBot (UpdateServerGuide, 1.0)",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Discord API ${res.status} ${method} ${endpoint}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  const me = await api("GET", "/users/@me");
  const msgs = await api("GET", `/channels/${CONFIG.CHANNELS.GUIDE}/messages?limit=15`);
  const existingMsg = msgs.find(
    (m) =>
      m.author?.id === me.id &&
      !m.components?.some((row) => row.components?.some((c) => c.custom_id?.startsWith("selfrole:")))
  );

  const payload = {
    embeds: [
      {
        color: CONFIG.COLORS.GOLD,
        author: {
          name: "22HOURS OFC  •  DIRECTORY",
          icon_url: CONFIG.ICON_URL,
        },
        title: "Panduan Singkat Server",
        description:
          "Navigasi cepat untuk mengenal setiap ruang, voice lounge, dan sistem jenjang role di **22Hours Ofc**.",
        fields: [
          {
            name: "✦  Ruang Obrolan",
            value: [
              `<#${CONFIG.CHANNELS.LOUNGE}> — Tongkrongan utama, ngobrol santai 24/7`,
              `<#${CONFIG.CHANNELS.FORMAL}> — Diskusi serius, kerjaan, kuliah, & sharing insight`,
              `<#${CONFIG.CHANNELS.ANNOUNCEMENTS}> — Pengumuman resmi & agenda kumpul`,
            ].join("\n"),
          },
          {
            name: "✦  Media & Utilitas",
            value: [
              `<#${CONFIG.CHANNELS.SPILL_DONG}> — Forum galeri spill setup, kuliner, film, & random`,
              `<#${CONFIG.CHANNELS.VIDEO_LUCU}> — Link video lucu, meme, & klip santai`,
              `<#${CONFIG.CHANNELS.GALERI}> — Foto momen, setup meja, makanan, & karya`,
              `<#${CONFIG.CHANNELS.BOT_COMMANDS}> — Khusus perintah bot (Jockie Music & Server Studio)`,
            ].join("\n"),
          },
          {
            name: "✦  Voice Lounge  *(96 kbps)*",
            value: [
              `<#${CONFIG.CHANNELS.VC_LIGA_SUBUH}> — Sesi malam & begadang bareng`,
              `<#${CONFIG.CHANNELS.VC_PODCAST}> — Ngobrol panjang & sesi podcast`,
              `<#${CONFIG.CHANNELS.VC_MOVIE}> — Nobar film, series, anime, & nonton bareng (HD)`,
              `<#${CONFIG.CHANNELS.VC_MUSIC}> — Dengerin musik 24/7 bareng Lofi Radio`,
              `<#${CONFIG.CHANNELS.VC_AFK}> — Ruang istirahat saat sedang AFK`,
            ].join("\n"),
          },
          {
            name: "✦  Hierarki & Sistem Naik Role",
            value: [
              `<@&${CONFIG.ROLES.FOUNDER}> · <@&${CONFIG.ROLES.ADMIN}> — Pengelola utama server`,
              `<@&${CONFIG.ROLES.MODERATOR}> *(kuota maks. 3 orang)* — **1.500 XP** + **25 hari streak voice**`,
              `<@&${CONFIG.ROLES.INNER_CIRCLE}> — **500 XP** + **10 hari streak voice**`,
              `<@&${CONFIG.ROLES.MEMBER}> — Role awal seluruh penghuni aktif`,
              `<@&${CONFIG.ROLES.BOTS}> — Bot utilitas server`,
            ].join("\n"),
          },
        ],
      },
      {
        color: CONFIG.COLORS.SAGE,
        title: "🎛️  Perintah Cepat & Aturan XP",
        description: `Gunakan perintah bot di <#${CONFIG.CHANNELS.BOT_COMMANDS}> supaya ruang obrolan utama tetap bersih.`,
        fields: [
          {
            name: "🔥  XP, Voice Streak & Notif (Server Studio)",
            value: [
              "`/rank` — Cek XP, level, & progres role",
              "`/streak` — Cek voice streak harian (WIB)",
              "`/leaderboard` — Peringkat server",
              "`/info-xp` — Detail lengkap aturan XP & streak",
              "`/notif-voice` — Aktifkan/matikan DM ajakan join voice",
              "*(Chat: +15 XP/mnt • Voice: +10 XP/5 mnt • Min. 5 mnt/hari WIB = +1 streak)*",
            ].join("\n"),
          },
          {
            name: "🎧  Jockie Music",
            value: [
              "`m!play <judul/link>` — Putar lagu di voice",
              "`m!skip` · `m!pause` · `m!resume` — Kontrol lagu",
              "`m!queue` · `m!leave` — Antrean & keluar voice",
            ].join("\n"),
          },
        ],
        footer: {
          text: "Ada saran untuk server? Kabari Founder atau Admin kapan saja.",
          icon_url: CONFIG.ICON_URL,
        },
      },
    ],
  };

  if (existingMsg) {
    await api("PATCH", `/channels/${CONFIG.CHANNELS.GUIDE}/messages/${existingMsg.id}`, payload);
    console.log(`[updated] Embed Server Guide diperbarui (msg ${existingMsg.id})`);
  } else {
    await api("POST", `/channels/${CONFIG.CHANNELS.GUIDE}/messages`, payload);
    console.log("[sent] Embed Server Guide baru dikirim.");
  }
}

main().catch((err) => {
  console.error("GAGAL:", err.message);
  process.exit(1);
});
