import { CONFIG } from "../src/config.mjs";
import { loadEnv } from "../src/storage.mjs";

loadEnv();
let token = (process.env.DISCORD_BOT_TOKEN || "").trim();
if (token.toLowerCase().startsWith("bot ")) token = token.slice(4).trim();

const API_BASE = "https://discord.com/api/v10";

async function api(method, endpoint, body = undefined) {
  const headers = { Authorization: `Bot ${token}` };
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

const members = await api("GET", `/guilds/${CONFIG.GUILD_ID}/members?limit=1000`);
const allBots = [];
const botsAssigned = [];
for (const m of members) {
  if (!m.user.bot) continue;
  allBots.push(`${m.user.username} (${m.user.id})`);
  if (!m.roles.includes(CONFIG.ROLES.BOTS)) {
    await api("PUT", `/guilds/${CONFIG.GUILD_ID}/members/${m.user.id}/roles/${CONFIG.ROLES.BOTS}`);
    botsAssigned.push(`${m.user.username} (${m.user.id})`);
  }
}
console.log("Semua bot di server:", allBots.join(", "));
console.log("Bots baru diberi role Bots:", botsAssigned.length ? botsAssigned.join(", ") : "(semua bot sudah punya role Bots)");
