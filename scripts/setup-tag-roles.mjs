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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, endpoint, body = undefined, retries = 5) {
  const headers = {
    Authorization: `Bot ${token}`,
    "User-Agent": "DiscordBot (SetupTagRoles, 1.0)",
    "X-Audit-Log-Reason": encodeURIComponent("Setup role tag minat 22Hours Ofc"),
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 429 && retries > 0) {
    const data = await res.json().catch(() => ({}));
    await sleep(Math.ceil(((data.retry_after ?? 1) + 0.35) * 1000));
    return api(method, endpoint, body, retries - 1);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`Discord API ${res.status} ${method} ${endpoint}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const TAG_ROLES = [
  { key: "NIGHT_OWL", name: "Night Owl", emoji: "🌙", color: 0x9b8ec4, desc: "Tim begadang & penghuni Liga Subuh" },
  { key: "MABAR", name: "Mabar", emoji: "🎮", color: 0x7eb09b, desc: "Tim main game bareng" },
  { key: "NOBAR", name: "Nobar", emoji: "🎬", color: 0xd49a6a, desc: "Tim nonton bareng film / anime / series" },
  { key: "PODCAST", name: "Podcast", emoji: "🎙️", color: 0x8ea4c8, desc: "Tim ngobrol panjang & sesi Podcast" },
];

async function main() {
  const existingRoles = await api("GET", `/guilds/${CONFIG.GUILD_ID}/roles`);
  const roleMap = {};

  for (const spec of TAG_ROLES) {
    const found = existingRoles.find((r) => r.name === spec.name && !r.managed);
    if (found) {
      const updated = await api("PATCH", `/guilds/${CONFIG.GUILD_ID}/roles/${found.id}`, {
        name: spec.name,
        color: spec.color,
        hoist: false,
        mentionable: true,
        permissions: "0",
      });
      roleMap[spec.key] = updated.id;
      console.log(`[updated] ${spec.name} (${updated.id})`);
    } else {
      const created = await api("POST", `/guilds/${CONFIG.GUILD_ID}/roles`, {
        name: spec.name,
        color: spec.color,
        hoist: false,
        mentionable: true,
        permissions: "0",
      });
      roleMap[spec.key] = created.id;
      console.log(`[created] ${spec.name} (${created.id})`);
    }
  }

  // Post or update interactive Self-Role button panel in 🧭┃server-guide
  const me = await api("GET", "/users/@me");
  const msgs = await api("GET", `/channels/${CONFIG.CHANNELS.GUIDE}/messages?limit=15`);
  const existingPanel = msgs.find(
    (m) => m.author?.id === me.id && m.components?.some((row) => row.components?.some((c) => c.custom_id?.startsWith("selfrole:")))
  );

  const panelPayload = {
    embeds: [
      {
        color: CONFIG.COLORS.GOLD,
        author: {
          name: "22HOURS OFC  •  ROLE TAG MINAT",
          icon_url: CONFIG.ICON_URL,
        },
        title: "🏷️  Ambil Role Tag Minat",
        description: [
          "Klik tombol di bawah untuk **mengambil atau melepas** role tag sesuai minatmu.",
          "Role ini bisa di-**`@mention`** saat mau ngajak mabar, nobar, begadang, atau podcast-an — tanpa mengganggu member lain dan **tanpa mengubah warna role utamamu**.",
          "",
          ...TAG_ROLES.map((r) => `${r.emoji} <@&${roleMap[r.key]}> — ${r.desc}`),
        ].join("\n"),
        footer: {
          text: "Klik tombol yang sama lagi kapan saja untuk melepas role.",
          icon_url: CONFIG.ICON_URL,
        },
      },
    ],
    components: [
      {
        type: 1, // ActionRow
        components: TAG_ROLES.map((r) => ({
          type: 2, // Button
          style: 2, // Secondary (sleek dark grey button!)
          custom_id: `selfrole:${roleMap[r.key]}`,
          label: r.name,
          emoji: { name: r.emoji },
        })),
      },
    ],
  };

  if (existingPanel) {
    await api("PATCH", `/channels/${CONFIG.CHANNELS.GUIDE}/messages/${existingPanel.id}`, panelPayload);
    console.log(`[updated] Panel Role Tag di 🧭┃server-guide (msg ${existingPanel.id})`);
  } else {
    const sent = await api("POST", `/channels/${CONFIG.CHANNELS.GUIDE}/messages`, panelPayload);
    console.log(`[sent] Panel Role Tag di 🧭┃server-guide (msg ${sent.id})`);
  }

  console.log("\nROLE_IDS_JSON=" + JSON.stringify(roleMap));
}

main().catch((err) => {
  console.error("GAGAL:", err.message);
  process.exit(1);
});
