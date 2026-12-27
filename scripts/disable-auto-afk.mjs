import { CONFIG } from "../src/config.mjs";
import { loadEnv } from "../src/storage.mjs";

loadEnv();
let token = (process.env.DISCORD_BOT_TOKEN || "").trim();
if (token.toLowerCase().startsWith("bot ")) token = token.slice(4).trim();

const res = await fetch(`https://discord.com/api/v10/guilds/${CONFIG.GUILD_ID}`, {
  method: "PATCH",
  headers: {
    Authorization: `Bot ${token}`,
    "Content-Type": "application/json",
    "X-Audit-Log-Reason": encodeURIComponent("Matikan auto-pindah AFK agar bisa nongkrong berjam-jam"),
  },
  body: JSON.stringify({ afk_channel_id: null }),
});

const text = await res.text();
if (!res.ok) {
  console.error(`GAGAL (${res.status}):`, text);
  process.exit(1);
}
const updated = JSON.parse(text);
console.log("Auto-AFK dimatikan! afk_channel_id =", updated.afk_channel_id);
