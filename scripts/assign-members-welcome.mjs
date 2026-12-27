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

const DRY_RUN = process.argv.includes("--dry-run");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const GUILD_ID = "1489994365173764176";
const OWNER_ID = "1134536891304247316";
const ROLE_MEMBER = "1586359994935414865";
const ROLE_FOUNDER = "1586359986118991953";
const ROLE_INNER_CIRCLE = "1586359993085464658";
const ROLE_MODERATOR = "1586359990657093653";
const CH_WELCOME = "1586360832932053042";
const CH_LOUNGE = "1489994367375638786";
const CH_GUIDE = "1489994367375638782";
const CH_BOT_COMMANDS = "1489994367375638780";
const ICON_URL =
  "https://cdn.discordapp.com/icons/1489994365173764176/6f3add8896e848400a66ffa9a665ca66.png?size=128";

const EXCLUDED_USERNAMES = new Set(["cetazsss_baddie_50477", "anya_61031"]);

async function api(method, endpoint, body = undefined, retries = 5) {
  const headers = {
    Authorization: `Bot ${token}`,
    "User-Agent": "DiscordBot (UpdateServerWelcome, 1.0)",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 429 && retries > 0) {
    const data = await res.json().catch(() => ({}));
    const waitMs = Math.ceil(((data.retry_after ?? 1) + 0.35) * 1000);
    await sleep(waitMs);
    return api(method, endpoint, body, retries - 1);
  }

  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Discord API ${res.status} ${method} ${endpoint}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function main() {
  const members = await api("GET", `/guilds/${GUILD_ID}/members?limit=1000`);
  console.log(`Total member terbaca: ${members.length}\n`);

  const toAssign = [];
  const skipped = [];

  for (const m of members) {
    const u = m.user;
    const uname = (u.username || "").toLowerCase();
    const display = m.nick || u.global_name || u.username;

    if (u.bot) {
      skipped.push({ id: u.id, username: u.username, display, reason: "Bot" });
      continue;
    }
    if (u.id === OWNER_ID || m.roles.includes(ROLE_FOUNDER)) {
      skipped.push({ id: u.id, username: u.username, display, reason: "Founder/Owner" });
      continue;
    }
    if (EXCLUDED_USERNAMES.has(uname)) {
      skipped.push({ id: u.id, username: u.username, display, reason: "Dikecualikan (sudah tidak aktif)" });
      continue;
    }

    toAssign.push({
      id: u.id,
      username: u.username,
      display,
      alreadyMember: m.roles.includes(ROLE_MEMBER),
    });
  }

  console.log("=== AKAN DIBERI ROLE MEMBER & DISAMBUT ===");
  for (const m of toAssign) {
    console.log(`  + ${m.display} (@${m.username}, id=${m.id})${m.alreadyMember ? " [sudah punya Member]" : ""}`);
  }

  console.log("\n=== DILEWATI ===");
  for (const s of skipped) {
    console.log(`  - ${s.display} (@${s.username}, id=${s.id}) -> ${s.reason}`);
  }

  if (DRY_RUN) {
    console.log("\n[DRY-RUN] Tidak ada perubahan yang diterapkan.");
    return;
  }

  console.log("\n1. Memasang role Member...");
  for (const m of toAssign) {
    if (!m.alreadyMember) {
      await api("PUT", `/guilds/${GUILD_ID}/members/${m.id}/roles/${ROLE_MEMBER}`);
      console.log(`   [assigned] Member -> ${m.display} (@${m.username})`);
    } else {
      console.log(`   [ok] ${m.display} (@${m.username}) sudah punya Member`);
    }
  }

  console.log("\n2. Mengirim sambutan resmi di 📜┃welcome-rules...");
  const mentionList = toAssign.map((m) => `<@${m.id}>`).join(" ");

  await api("POST", `/channels/${CH_WELCOME}/messages`, {
    content: `Selamat datang kembali di rumah baru **22Hours Ofc**, ${mentionList}!`,
    allowed_mentions: {
      users: toAssign.map((m) => m.id),
    },
    embeds: [
      {
        color: 0xd4af37,
        author: {
          name: "22HOURS OFC  •  OFFICIAL WELCOME",
          icon_url: ICON_URL,
        },
        title: "Selamat Bergabung di Wajah Baru 22Hours Ofc",
        description: [
          `Semua penghuni aktif resmi menyandang role <@&${ROLE_MEMBER}>.`,
          "Ruang nongkrong kita sekarang lebih rapi, nyaman, dan punya sistem **XP & Voice Streak** untuk naik jenjang secara adil.",
        ].join("\n\n"),
        fields: [
          {
            name: "✦  Jenjang Role & Cara Naik Tingkat",
            value: [
              `• <@&${ROLE_MEMBER}> — Role awal seluruh penghuni aktif 22Hours Ofc`,
              `• <@&${ROLE_INNER_CIRCLE}> — Capai **500 XP** + **10 hari streak join voice**`,
              `• <@&${ROLE_MODERATOR}> *(kuota maks. 3 orang)* — Capai **1.500 XP** + **25 hari streak join voice**`,
            ].join("\n"),
          },
          {
            name: "✦  Cara Kumpulkan XP & Streak",
            value: [
              "• **Chat aktif** di channel obrolan (+15 XP / menit)",
              "• **Nongkrong di Voice** non-AFK (+10 XP tiap 5 menit)",
              "• **Voice Streak:** Join voice non-AFK minimal **5 menit** setiap hari (WIB) untuk `+1 streak` *(reset jika bolos 1 hari penuh)*",
            ].join("\n"),
          },
          {
            name: "✦  Mulai Nongkrong",
            value: `Langsung sapa-sapaan di <#${CH_LOUNGE}>, cek peta lengkap di <#${CH_GUIDE}>, dan pantau progresmu pakai \`/rank\` atau \`/streak\` di <#${CH_BOT_COMMANDS}>.`,
          },
        ],
        footer: {
          text: "22Hours Ofc  •  Santai, rapi, saling jaga.",
          icon_url: ICON_URL,
        },
      },
    ],
  });

  console.log("   [sent] Sambutan resmi berhasil dikirim di 📜┃welcome-rules!");
}

main().catch((err) => {
  console.error("\nGAGAL:", err.message);
  process.exit(1);
});
