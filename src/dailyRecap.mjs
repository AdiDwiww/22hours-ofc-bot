import { EmbedBuilder } from "discord.js";
import { CONFIG } from "./config.mjs";
import { getWibDateString } from "./storage.mjs";
import {
  formatVoiceDuration,
  getGuildMembersCached,
  getModeratorCount,
  getXpLevel,
  isEligibleForTracking,
} from "./progression.mjs";

const ROLE_META = {
  FOUNDER: { label: "Founder", color: 0xd4af37 },
  ADMIN: { label: "Admin", color: 0xc98a6b },
  MODERATOR: { label: "Moderator", color: 0x6c8ead },
  INNER_CIRCLE: { label: "Inner Circle", color: 0x81b29a },
  MEMBER: { label: "Member", color: 0xa8b2c1 },
};

export function sleekBar(current, target, length = 8) {
  const ratio = Math.max(0, Math.min(1, target > 0 ? current / target : 1));
  const filled = Math.round(ratio * length);
  return `${"▰".repeat(filled)}${"▱".repeat(length - filled)}`;
}

export function formatCompactVoice(totalMinutes) {
  if (totalMinutes < 60) return `${totalMinutes} mnt`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h}j ${m}m` : `${h} jam`;
}

export function formatIndonesianDateWib(date = new Date()) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

async function collectMemberRows(guild, store, now = new Date()) {
  const members = await getGuildMembersCached(guild);
  const rows = [];

  for (const m of members.values()) {
    if (!isEligibleForTracking(m)) continue;
    const stats = store.getUser(m.id);
    const streak = store.getEffectiveStreak(m.id, now);
    const roleKey = m.roles.cache.has(CONFIG.ROLES.FOUNDER)
      ? "FOUNDER"
      : m.roles.cache.has(CONFIG.ROLES.ADMIN)
        ? "ADMIN"
        : m.roles.cache.has(CONFIG.ROLES.MODERATOR)
          ? "MODERATOR"
          : m.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE)
            ? "INNER_CIRCLE"
            : "MEMBER";

    rows.push({
      member: m,
      displayName: m.displayName,
      avatarUrl: m.displayAvatarURL?.({ size: 64 }) ?? CONFIG.ICON_URL,
      roleKey,
      roleMeta: ROLE_META[roleKey] || ROLE_META.MEMBER,
      xp: stats.xp,
      level: getXpLevel(stats.xp),
      streak,
      bestStreak: stats.bestVoiceStreak,
      totalVoiceMinutes: stats.totalVoiceMinutes,
      messagesCount: stats.messagesCount,
    });
  }

  rows.sort(
    (a, b) =>
      b.xp - a.xp ||
      b.streak - a.streak ||
      b.totalVoiceMinutes - a.totalVoiceMinutes ||
      a.displayName.localeCompare(b.displayName, "id")
  );

  return rows;
}

function formatMemberProgressLine(r) {
  const voiceText = formatCompactVoice(r.totalVoiceMinutes);

  if (r.roleKey === "MEMBER") {
    const xpTarget = CONFIG.PROGRESSION.INNER_CIRCLE.XP;
    const stTarget = CONFIG.PROGRESSION.INNER_CIRCLE.STREAK;
    return `XP \`${sleekBar(r.xp, xpTarget)}\` **${r.xp.toLocaleString("id-ID")}**/${xpTarget}  │  🔥 \`${sleekBar(r.streak, stTarget, 6)}\` **${r.streak}**/${stTarget}h  │  🎙️ ${voiceText}`;
  }

  if (r.roleKey === "INNER_CIRCLE") {
    const xpTarget = CONFIG.PROGRESSION.MODERATOR.XP;
    const stTarget = CONFIG.PROGRESSION.MODERATOR.STREAK;
    return `XP \`${sleekBar(r.xp, xpTarget)}\` **${r.xp.toLocaleString("id-ID")}**/${xpTarget.toLocaleString("id-ID")}  │  🔥 \`${sleekBar(r.streak, stTarget, 6)}\` **${r.streak}**/${stTarget}h  │  🎙️ ${voiceText}`;
  }

  return `**${r.xp.toLocaleString("id-ID")} XP** *(Lv. ${r.level})*  │  🔥 **${r.streak} hari** *(rekor: ${r.bestStreak})*  │  🎙️ ${voiceText}`;
}

export async function buildDailyRecapEmbeds(guild, store, now = new Date()) {
  const rows = await collectMemberRows(guild, store, now);
  const modCount = await getModeratorCount(guild);
  const dateLabel = formatIndonesianDateWib(now);

  const bestStreakRow = [...rows].sort((a, b) => b.streak - a.streak || b.bestStreak - a.bestStreak)[0];
  const activeStreaksCount = rows.filter((r) => r.streak > 0).length;
  const topVoiceRow = [...rows].sort((a, b) => b.totalVoiceMinutes - a.totalVoiceMinutes)[0];

  // Embed #1: Editorial Gold Summary Header
  const headerCard = new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({
      name: "22HOURS OFC  •  DAILY LEADERBOARD",
      iconURL: CONFIG.ICON_URL,
    })
    .setTitle(`🏆  Rekap Harian — ${dateLabel}`)
    .setDescription(
      "Peringkat XP, voice streak, dan progres seluruh penghuni **22Hours Ofc** per pergantian hari *(00:00 WIB)*."
    )
    .addFields(
      {
        name: "🔥 Streak Tertinggi",
        value:
          bestStreakRow && bestStreakRow.streak > 0
            ? `**${bestStreakRow.displayName}** (${bestStreakRow.streak} hari)\n*${activeStreaksCount}/${rows.length} aktif streak*`
            : `Belum ada streak\n*0/${rows.length} aktif*`,
        inline: true,
      },
      {
        name: "🎙️ Voice Terlama",
        value:
          topVoiceRow && topVoiceRow.totalVoiceMinutes > 0
            ? `**${topVoiceRow.displayName}**\n${formatVoiceDuration(topVoiceRow.totalVoiceMinutes)}`
            : "Belum tercatat",
        inline: true,
      },
      {
        name: "🛡️ Kuota Moderator",
        value: `**${modCount} / ${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}** terisi\n*${Math.max(0, CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA - modCount)} slot tersisa*`,
        inline: true,
      }
    );

  const embeds = [headerCard];

  // Discord allows up to 10 embeds per message:
  // Embed #1 = Header, Embeds #2..#10 = compact 2-line member cards with tiny circular Discord PP!
  // If > 9 active members, cards #2..#9 show top 8 individually and embed #10 lists #9+ cleanly.
  const maxIndividualCards = rows.length <= 9 ? rows.length : 8;

  for (let i = 0; i < maxIndividualCards; i++) {
    const r = rows[i];
    const rankLabel = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
    const card = new EmbedBuilder()
      .setColor(r.roleMeta.color)
      .setAuthor({
        name: `${rankLabel}  ${r.displayName}  •  ${r.roleMeta.label}`,
        iconURL: r.avatarUrl,
      })
      .setDescription(formatMemberProgressLine(r));
    embeds.push(card);
  }

  if (rows.length > maxIndividualCards) {
    const overflowLines = rows.slice(maxIndividualCards).map((r, offset) => {
      const rank = maxIndividualCards + offset + 1;
      return `\`#${rank}\` **${r.displayName}** *(${r.roleMeta.label})*\n${formatMemberProgressLine(r)}`;
    });
    embeds.push(
      new EmbedBuilder()
        .setColor(CONFIG.COLORS.SLATE)
        .setDescription(overflowLines.join("\n\n").slice(0, 4090))
    );
  }

  // Place clean footer once on the last embed
  const lastEmbed = embeds[embeds.length - 1];
  lastEmbed
    .setFooter({
      text: "Inner Circle: 500 XP + 10h streak  •  Moderator: 1.500 XP + 25h streak (kuota 3)  •  00:00 WIB",
      iconURL: CONFIG.ICON_URL,
    })
    .setTimestamp(now);

  return embeds;
}

export async function buildDailyRecapPayload(guild, store, now = new Date()) {
  const embeds = await buildDailyRecapEmbeds(guild, store, now);
  return {
    embeds,
    allowedMentions: { parse: [] },
  };
}

export async function postDailyRecap(guild, store, now = new Date()) {
  const announcements = guild.channels.cache.get(CONFIG.CHANNELS.ANNOUNCEMENTS);
  if (!announcements?.isTextBased()) {
    throw new Error("Channel announcements tidak ditemukan.");
  }

  const payload = await buildDailyRecapPayload(guild, store, now);
  const msg = await announcements.send(payload);

  const logs = guild.channels.cache.get(CONFIG.CHANNELS.SERVER_LOGS);
  if (logs?.isTextBased()) {
    const todayWib = getWibDateString(now);
    await logs
      .send(`📊 **Daily Recap:** Leaderboard & progres harian (${todayWib} WIB) terkirim ke <#${CONFIG.CHANNELS.ANNOUNCEMENTS}>.`)
      .catch(() => {});
  }

  return msg;
}

export async function checkAndPostDailyRecap(guild, store, now = new Date()) {
  const todayWib = getWibDateString(now);
  if (store.getLastDailyReportDate() === todayWib) return false;

  store.setLastDailyReportDate(todayWib);
  await postDailyRecap(guild, store, now);
  console.log(`[daily-recap] Leaderboard & progres harian (${todayWib} WIB) terkirim ke announcements.`);
  return true;
}
