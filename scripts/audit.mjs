import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const ENV_PATH = path.join(ROOT_DIR, ".env");
const BACKUP_DIR = path.join(ROOT_DIR, "backups");
const API_BASE = "https://discord.com/api/v10";

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).trim();
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnv(ENV_PATH);

let token = (process.env.DISCORD_BOT_TOKEN || "").trim();
if (token.toLowerCase().startsWith("bot ")) {
  token = token.slice(4).trim();
}
const configuredGuildId = (process.env.DISCORD_GUILD_ID || "").trim();

if (!token) {
  console.error("ERROR: DISCORD_BOT_TOKEN belum diisi di file .env");
  process.exit(1);
}

async function discordRequest(endpoint, retries = 3) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      Authorization: `Bot ${token}`,
      "User-Agent": "DiscordBot (UpdateServerAudit, 1.0)",
    },
  });

  if (res.status === 429 && retries > 0) {
    const body = await res.json().catch(() => ({}));
    const waitMs = Math.ceil(((body.retry_after ?? 1) + 0.25) * 1000);
    await new Promise((r) => setTimeout(r, waitMs));
    return discordRequest(endpoint, retries - 1);
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Discord API ${res.status} on ${endpoint}: ${text}`);
  }

  return res.json();
}

const CHANNEL_TYPES = {
  0: "TEXT",
  2: "VOICE",
  4: "CATEGORY",
  5: "NEWS",
  13: "STAGE",
  15: "FORUM",
  16: "MEDIA",
};

const ADMIN_BIT = 1n << 3n;

function toHexColor(num) {
  if (!num) return "#000000 (default)";
  return "#" + num.toString(16).padStart(6, "0").toUpperCase();
}

function hasAdmin(permStr) {
  try {
    return (BigInt(permStr) & ADMIN_BIT) === ADMIN_BIT;
  } catch {
    return false;
  }
}

async function main() {
  const me = await discordRequest("/users/@me");
  console.log(`Bot terhubung: ${me.username} (ID: ${me.id})`);

  const guilds = await discordRequest("/users/@me/guilds");
  if (!Array.isArray(guilds) || guilds.length === 0) {
    console.error("ERROR: Bot belum masuk ke server Discord mana pun. Invite bot ke server dulu.");
    process.exit(1);
  }

  let targetGuildSummary;
  if (configuredGuildId) {
    targetGuildSummary = guilds.find((g) => g.id === configuredGuildId);
    if (!targetGuildSummary) {
      console.error(`ERROR: Bot tidak ditemukan di server dengan ID ${configuredGuildId}.`);
      console.error("Server yang tersedia:");
      for (const g of guilds) {
        console.error(`  - ${g.name} (${g.id})`);
      }
      process.exit(1);
    }
  } else if (guilds.length === 1) {
    targetGuildSummary = guilds[0];
  } else {
    console.error("Bot ada di lebih dari 1 server. Isi DISCORD_GUILD_ID di .env dengan salah satu ID berikut:");
    for (const g of guilds) {
      console.error(`  - ${g.name} (${g.id})`);
    }
    process.exit(1);
  }

  const guildId = targetGuildSummary.id;
  const [guild, channels, roles, emojis, botMember] = await Promise.all([
    discordRequest(`/guilds/${guildId}?with_counts=true`),
    discordRequest(`/guilds/${guildId}/channels`),
    discordRequest(`/guilds/${guildId}/roles`),
    discordRequest(`/guilds/${guildId}/emojis`).catch(() => []),
    discordRequest(`/guilds/${guildId}/members/${me.id}`).catch(() => null),
  ]);

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const snapshot = {
    auditedAt: new Date().toISOString(),
    bot: { id: me.id, username: me.username },
    guild,
    botMember,
    roles,
    channels,
    emojis,
  };

  const backupPath = path.join(BACKUP_DIR, `audit-${guildId}-${stamp}.json`);
  const latestPath = path.join(BACKUP_DIR, "latest-audit.json");
  fs.writeFileSync(backupPath, JSON.stringify(snapshot, null, 2), "utf8");
  fs.writeFileSync(latestPath, JSON.stringify(snapshot, null, 2), "utf8");

  console.log("\n=== RINGKASAN SERVER ===");
  console.log(`Nama          : ${guild.name}`);
  console.log(`ID            : ${guild.id}`);
  console.log(`Deskripsi     : ${guild.description || "(kosong)"}`);
  console.log(`Member        : ~${guild.approximate_member_count ?? "?"} (Online: ~${guild.approximate_presence_count ?? "?"})`);
  console.log(`Boost Tier    : Level ${guild.premium_tier ?? 0} (${guild.premium_subscription_count ?? 0} boost)`);
  console.log(`Verifikasi    : Level ${guild.verification_level}`);
  console.log(`Total Role    : ${roles.length}`);
  console.log(`Total Channel : ${channels.length}`);
  console.log(`Custom Emoji  : ${emojis.length}`);
  console.log(`Backup file   : ${backupPath}`);

  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const sortedRoles = [...roles].sort((a, b) => b.position - a.position);

  console.log("\n=== POSISI BOT DI HIERARKI ROLE ===");
  if (botMember) {
    const botRoleObjs = botMember.roles
      .map((id) => roleMap.get(id))
      .filter(Boolean)
      .sort((a, b) => b.position - a.position);
    const highestBotRole = botRoleObjs[0];
    const botHasAdmin = botRoleObjs.some((r) => hasAdmin(r.permissions));
    console.log(`Role tertinggi bot : ${highestBotRole ? `${highestBotRole.name} (pos ${highestBotRole.position})` : "@everyone"}`);
    console.log(`Punya Administrator: ${botHasAdmin ? "YA" : "TIDAK"}`);
  } else {
    console.log("Tidak bisa membaca data member bot.");
  }

  console.log("\n=== DAFTAR ROLE (ATAS -> BAWAH) ===");
  for (const r of sortedRoles) {
    const flags = [];
    if (r.managed) flags.push("managed/bot");
    if (r.hoist) flags.push("hoist");
    if (r.mentionable) flags.push("mentionable");
    if (hasAdmin(r.permissions)) flags.push("ADMIN");
    console.log(
      `  [pos ${String(r.position).padStart(2, " ")}] ${r.name} | ${toHexColor(r.color)} | id=${r.id}${flags.length ? ` | ${flags.join(", ")}` : ""}`
    );
  }

  const categories = channels
    .filter((c) => c.type === 4)
    .sort((a, b) => a.position - b.position);
  const uncategorized = channels
    .filter((c) => c.type !== 4 && !c.parent_id)
    .sort((a, b) => a.position - b.position);

  function printChannel(ch, indent = "  ") {
    const typeLabel = CHANNEL_TYPES[ch.type] || `TYPE_${ch.type}`;
    const owCount = ch.permission_overwrites?.length ?? 0;
    const topic = ch.topic ? ` — "${ch.topic.replace(/\s+/g, " ").slice(0, 70)}"` : "";
    const nsfw = ch.nsfw ? " [NSFW]" : "";
    console.log(`${indent}- [${typeLabel}] ${ch.name} (id=${ch.id}, pos=${ch.position}, ow=${owCount})${nsfw}${topic}`);
  }

  console.log("\n=== STRUKTUR KATEGORI & CHANNEL ===");
  if (uncategorized.length > 0) {
    console.log("[Tanpa Kategori]");
    for (const ch of uncategorized) printChannel(ch, "  ");
  }
  for (const cat of categories) {
    const owCount = cat.permission_overwrites?.length ?? 0;
    console.log(`\n[KATEGORI] ${cat.name} (id=${cat.id}, pos=${cat.position}, ow=${owCount})`);
    const children = channels
      .filter((c) => c.parent_id === cat.id)
      .sort((a, b) => {
        const aVoice = a.type === 2 || a.type === 13 ? 1 : 0;
        const bVoice = b.type === 2 || b.type === 13 ? 1 : 0;
        if (aVoice !== bVoice) return aVoice - bVoice;
        return a.position - b.position;
      });
    if (children.length === 0) {
      console.log("  (kosong)");
    } else {
      for (const ch of children) printChannel(ch, "  ");
    }
  }
}

main().catch((err) => {
  console.error("\nAUDIT GAGAL:", err.message);
  process.exit(1);
});
