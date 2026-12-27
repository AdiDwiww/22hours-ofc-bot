import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from "discord.js";
import { CONFIG } from "./config.mjs";
import { getWibDateString } from "./storage.mjs";
import { getGuildMembersCached, isEligibleForTracking } from "./progression.mjs";
import { VOICE_DM_TOGGLE_ID } from "./voiceNotifier.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function getWibHour(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);
  return Number(parts.find((p) => p.type === "hour")?.value ?? 0);
}

export function buildStreakReminderPayload(member, effectiveStreak, todayMins) {
  const minNeeded = CONFIG.PROGRESSION.VOICE_STREAK_MIN_MINUTES;
  const remaining = Math.max(1, minNeeded - todayMins);

  const embed = new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({
      name: "22HOURS OFC  •  22:00 WIB REMINDER",
      iconURL: CONFIG.ICON_URL,
    })
    .setTitle(`🔥  Jangan Sampai Streak Hari ke-${effectiveStreak} Putus!`)
    .setDescription(
      [
        `Hai **${member.displayName}**, tinggal **2 jam lagi** sebelum pergantian hari (**00:00 WIB**).`,
        "",
        `Mampir ke voice channel non-AFK minimal **${remaining} menit lagi** malam ini supaya voice streak kamu lanjut ke hari ke-**${effectiveStreak + 1}**!`,
      ].join("\n")
    )
    .setFooter({
      text: "22Hours Ofc  •  Pengingat otomatis jam 22:00 WIB",
      iconURL: CONFIG.ICON_URL,
    })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("🌙 Liga Subuh")
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${CONFIG.GUILD_ID}/${CONFIG.CHANNELS.VC_LIGA_SUBUH}`),
    new ButtonBuilder()
      .setLabel("☕ Nongkrong")
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${CONFIG.GUILD_ID}/${CONFIG.CHANNELS.VC_NONGKRONG}`),
    new ButtonBuilder()
      .setCustomId(VOICE_DM_TOGGLE_ID)
      .setLabel("🔕 Matikan Notif")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export async function checkAndSendStreakReminders(guild, store, now = new Date()) {
  const hourWib = getWibHour(now);
  if (hourWib !== 22) return [];

  const todayWib = getWibDateString(now);
  if (store.getLastStreakReminderDate() === todayWib) return [];

  // Persist date FIRST so restarts never send duplicate reminders on the same night
  store.setLastStreakReminderDate(todayWib);

  const members = await getGuildMembersCached(guild);
  const reminded = [];

  for (const m of members.values()) {
    if (!isEligibleForTracking(m)) continue;
    if (store.isVoiceDmMuted(m.id)) continue;

    const effectiveStreak = store.getEffectiveStreak(m.id, now);
    if (effectiveStreak < 1) continue;

    const stats = store.getUser(m.id);
    if (stats.lastStreakDate === todayWib) continue; // Sudah aman hari ini!

    // Skip if already currently sitting inside a non-AFK voice channel
    const vs = guild.voiceStates?.cache?.get(m.id);
    if (vs?.channelId && vs.channelId !== CONFIG.CHANNELS.VC_AFK) continue;

    const todayMins = stats.todayVoiceDate === todayWib ? stats.todayVoiceMinutes : 0;
    const payload = buildStreakReminderPayload(m, effectiveStreak, todayMins);

    try {
      await m.send(payload);
      reminded.push(m.id);
    } catch (err) {
      if (err?.code !== 50007) {
        console.error(`[streak-reminder] Gagal kirim DM ke ${m.user.username}:`, err.message);
      }
    }

    if (CONFIG.VOICE_NOTIFY.SEND_SPACING_MS > 0) {
      await sleep(CONFIG.VOICE_NOTIFY.SEND_SPACING_MS);
    }
  }

  if (reminded.length > 0) {
    console.log(`[streak-reminder] Pengingat 22:00 WIB terkirim ke ${reminded.length} member.`);
    const logs = guild.channels.cache.get(CONFIG.CHANNELS.SERVER_LOGS);
    if (logs?.isTextBased()) {
      await logs
        .send(`🔥 **Streak Reminder (22:00 WIB):** Pengingat terkirim ke **${reminded.length} member** yang streak-nya belum aman hari ini.`)
        .catch(() => {});
    }
  }

  return reminded;
}
