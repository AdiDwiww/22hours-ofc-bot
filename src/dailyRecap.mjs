import { AttachmentBuilder, EmbedBuilder } from "discord.js";
import { CONFIG } from "./config.mjs";
import { getWibDateString } from "./storage.mjs";
import {
  formatVoiceDuration,
  getGuildMembersCached,
  getModeratorCount,
  getXpLevel,
  isEligibleForTracking,
} from "./progression.mjs";
import { renderDailyRecapPng } from "./cardRenderer.mjs";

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

async function collectMemberRows(guild, store, now = new Date()) {
  const members = await getGuildMembersCached(guild);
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
      displayName: m.displayName,
      avatarUrl: m.displayAvatarURL?.({ extension: "png", size: 128 }) ?? null,
      roleKey: roleInfo.key,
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
      a.displayName.localeCompare(b.displayName, "id")
  );

  return rows;
}

export async function buildDailyRecapEmbeds(guild, store, now = new Date()) {
  const rows = await collectMemberRows(guild, store, now);
  const modCount = await getModeratorCount(guild);
  const dateLabel = formatIndonesianDateWib(now);

  const progressBlocks = rows.map((r, idx) => {
    const rankTag = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `\`#${idx + 1}\``;
    const header = `${rankTag} **${r.displayName}** · ${r.roleInfo.mention}`;

    let progressLine;
    if (r.roleKey === "MEMBER") {
      const xpTarget = CONFIG.PROGRESSION.INNER_CIRCLE.XP;
      const stTarget = CONFIG.PROGRESSION.INNER_CIRCLE.STREAK;
      progressLine = `↳ XP \`${miniBar(r.xp, xpTarget)}\` **${r.xp.toLocaleString("id-ID")}**/${xpTarget} · 🔥 \`${miniBar(r.streak, stTarget)}\` **${r.streak}**/${stTarget}h · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
    } else if (r.roleKey === "INNER_CIRCLE") {
      const xpTarget = CONFIG.PROGRESSION.MODERATOR.XP;
      const stTarget = CONFIG.PROGRESSION.MODERATOR.STREAK;
      progressLine = `↳ XP \`${miniBar(r.xp, xpTarget)}\` **${r.xp.toLocaleString("id-ID")}**/${xpTarget.toLocaleString("id-ID")} · 🔥 \`${miniBar(r.streak, stTarget)}\` **${r.streak}**/${stTarget}h · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
    } else {
      progressLine = `↳ **${r.xp.toLocaleString("id-ID")} XP** *(Lv. ${r.level})* · 🔥 **${r.streak} hari** *(rekor: ${r.bestStreak})* · 🎙️ ${formatVoiceDuration(r.totalVoiceMinutes)}`;
    }

    return `${header}\n${progressLine}`;
  });

  const fallbackCard = new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({ name: "22HOURS OFC  •  DAILY LEADERBOARD", iconURL: CONFIG.ICON_URL })
    .setTitle(`🏆  Rekap Harian — ${dateLabel}`)
    .setDescription(
      progressBlocks.length ? progressBlocks.join("\n\n").slice(0, 4090) : "Belum ada member aktif."
    )
    .setFooter({
      text: `Kuota Moderator: ${modCount}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}  •  Update 00:00 WIB`,
      iconURL: CONFIG.ICON_URL,
    })
    .setTimestamp(now);

  return [fallbackCard];
}

export async function buildDailyRecapPayload(guild, store, now = new Date()) {
  const rows = await collectMemberRows(guild, store, now);
  const modCount = await getModeratorCount(guild);
  const dateLabel = formatIndonesianDateWib(now);

  try {
    const pngBuffer = await renderDailyRecapPng({
      dateLabel,
      rows,
      modCount,
      maxModQuota: CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA,
      formatVoiceDuration,
    });

    const attachment = new AttachmentBuilder(pngBuffer, {
      name: "22hours-daily-board.png",
    });

    return {
      files: [attachment],
      allowedMentions: { parse: [] },
    };
  } catch (err) {
    console.error("[daily-recap] Render PNG gagal, fallback ke embed:", err.message);
    const embeds = await buildDailyRecapEmbeds(guild, store, now);
    return {
      embeds,
      allowedMentions: { parse: [] },
    };
  }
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
      .send(`📊 **Daily Recap:** Kartu visual Leaderboard & progres harian (${todayWib} WIB) terkirim ke <#${CONFIG.CHANNELS.ANNOUNCEMENTS}>.`)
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
  console.log(`[daily-recap] Kartu visual Leaderboard & progres harian (${todayWib} WIB) terkirim ke announcements.`);
  return true;
}
