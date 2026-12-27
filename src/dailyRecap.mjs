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

function miniBar(current, target, length = 8) {
  const ratio = Math.max(0, Math.min(1, target > 0 ? current / target : 1));
  const filled = Math.round(ratio * length);
  return `${"█".repeat(filled)}${"░".repeat(length - filled)}`;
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

export async function buildDailyRecapEmbeds(guild, store, now = new Date()) {
  const members = await getGuildMembersCached(guild);
  const modCount = await getModeratorCount(guild);

  const rows = [];
  for (const m of members.values()) {
    if (!isEligibleForTracking(m)) continue;
    const stats = store.getUser(m.id);
    const streak = store.getEffectiveStreak(m.id, now);
    const roleInfo = m.roles.cache.has(CONFIG.ROLES.FOUNDER)
      ? { key: "FOUNDER", mention: `<@&${CONFIG.ROLES.FOUNDER}>` }
      : m.roles.cache.has(CONFIG.ROLES.ADMIN)
        ? { key: "ADMIN", mention: `<@&${CONFIG.ROLES.ADMIN}>` }
        : m.roles.cache.has(CONFIG.ROLES.MODERATOR)
          ? { key: "MODERATOR", mention: `<@&${CONFIG.ROLES.MODERATOR}>` }
          : m.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE)
            ? { key: "INNER_CIRCLE", mention: `<@&${CONFIG.ROLES.INNER_CIRCLE}>` }
            : { key: "MEMBER", mention: `<@&${CONFIG.ROLES.MEMBER}>` };

    rows.push({
      member: m,
      roleInfo,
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
      a.member.displayName.localeCompare(b.member.displayName, "id")
  );

  const dateLabel = formatIndonesianDateWib(now);

  // Highlights
  const topPodium = rows.slice(0, 3).map((r, idx) => {
    const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : "🥉";
    return `${medal} **${r.member.displayName}** — **${r.xp.toLocaleString("id-ID")} XP** *(Lv. ${r.level})* · 🔥 **${r.streak}h** · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
  });

  const bestStreakRow = [...rows].sort((a, b) => b.streak - a.streak || b.bestStreak - a.bestStreak)[0];
  const activeStreaksCount = rows.filter((r) => r.streak > 0).length;
  const topVoiceRow = [...rows].sort((a, b) => b.totalVoiceMinutes - a.totalVoiceMinutes)[0];

  // Card 1: Editorial Daily Leaderboard Summary
  const leaderboardCard = new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({
      name: "22HOURS OFC  •  DAILY LEADERBOARD",
      iconURL: CONFIG.ICON_URL,
    })
    .setTitle(`🏆  Rekap Harian — ${dateLabel}`)
    .setDescription(
      "Ringkasan peringkat keaktifan, streak voice, dan progres seluruh penghuni **22Hours Ofc** per pergantian hari *(00:00 WIB)*."
    )
    .setThumbnail(CONFIG.ICON_URL)
    .addFields(
      {
        name: "✦  Top 3 Podium XP",
        value: topPodium.length ? topPodium.join("\n") : "Belum ada aktivitas tercatat.",
        inline: false,
      },
      {
        name: "🔥  Streak Tertinggi",
        value:
          bestStreakRow && bestStreakRow.streak > 0
            ? `**${bestStreakRow.member.displayName}** (${bestStreakRow.streak} hari)\n*${activeStreaksCount}/${rows.length} member aktif streak*`
            : `Belum ada streak aktif\n*0/${rows.length} member*`,
        inline: true,
      },
      {
        name: "🎙️  Voice Terlama",
        value:
          topVoiceRow && topVoiceRow.totalVoiceMinutes > 0
            ? `**${topVoiceRow.member.displayName}**\n${formatVoiceDuration(topVoiceRow.totalVoiceMinutes)}`
            : "Belum tercatat",
        inline: true,
      },
      {
        name: "🛡️  Kuota Moderator",
        value: `**${modCount} / ${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}** terisi\n*${Math.max(0, CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA - modCount)} slot tersisa*`,
        inline: true,
      }
    );

  // Card 2: Complete Progress Board for ALL active members (Rank, XP bar, Streak bar, Voice time)
  const progressBlocks = rows.map((r, idx) => {
    const rankTag = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `\`#${idx + 1}\``;
    const header = `${rankTag} **${r.member.displayName}** · ${r.roleInfo.mention}`;

    let progressLine;
    if (r.roleInfo.key === "MEMBER") {
      const xpTarget = CONFIG.PROGRESSION.INNER_CIRCLE.XP;
      const stTarget = CONFIG.PROGRESSION.INNER_CIRCLE.STREAK;
      progressLine = `↳ XP \`${miniBar(r.xp, xpTarget)}\` **${r.xp.toLocaleString("id-ID")}**/${xpTarget} · 🔥 \`${miniBar(r.streak, stTarget)}\` **${r.streak}**/${stTarget}h · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
    } else if (r.roleInfo.key === "INNER_CIRCLE") {
      const xpTarget = CONFIG.PROGRESSION.MODERATOR.XP;
      const stTarget = CONFIG.PROGRESSION.MODERATOR.STREAK;
      progressLine = `↳ XP \`${miniBar(r.xp, xpTarget)}\` **${r.xp.toLocaleString("id-ID")}**/${xpTarget.toLocaleString("id-ID")} · 🔥 \`${miniBar(r.streak, stTarget)}\` **${r.streak}**/${stTarget}h · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
    } else {
      progressLine = `↳ **${r.xp.toLocaleString("id-ID")} XP** *(Lv. ${r.level})* · 🔥 **${r.streak} hari** *(rekor: ${r.bestStreak})* · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
    }

    return `${header}\n${progressLine}`;
  });

  const progressCard = new EmbedBuilder()
    .setColor(CONFIG.COLORS.SLATE)
    .setTitle("📊  Progres Lengkap Semua Member (Rank • XP • Streak)")
    .setDescription(
      progressBlocks.length
        ? progressBlocks.join("\n\n").slice(0, 4090)
        : "Belum ada member aktif terdaftar."
    )
    .setFooter({
      text: "Inner Circle: 500 XP + 10h streak  •  Moderator: 1.500 XP + 25h streak (kuota 3)  •  Update 00:00 WIB",
      iconURL: CONFIG.ICON_URL,
    })
    .setTimestamp(now);

  return [leaderboardCard, progressCard];
}

export async function postDailyRecap(guild, store, now = new Date()) {
  const announcements = guild.channels.cache.get(CONFIG.CHANNELS.ANNOUNCEMENTS);
  if (!announcements?.isTextBased()) {
    throw new Error("Channel announcements tidak ditemukan.");
  }

  const embeds = await buildDailyRecapEmbeds(guild, store, now);
  const msg = await announcements.send({
    embeds,
    allowedMentions: { parse: [] },
  });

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

  // Save today's date FIRST so restarts never double-post on the same WIB day
  store.setLastDailyReportDate(todayWib);
  await postDailyRecap(guild, store, now);
  console.log(`[daily-recap] Leaderboard & progres harian (${todayWib} WIB) terkirim ke announcements.`);
  return true;
}
