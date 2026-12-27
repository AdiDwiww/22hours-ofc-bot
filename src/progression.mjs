import { AttachmentBuilder, EmbedBuilder } from "discord.js";
import { CONFIG } from "./config.mjs";
import { getWibDateString, getPreviousDateString } from "./storage.mjs";
import { renderRankCardPng } from "./cardRenderer.mjs";

export function makeProgressBar(current, target, length = 12) {
  const ratio = Math.max(0, Math.min(1, target > 0 ? current / target : 1));
  const filled = Math.round(ratio * length);
  return `${"█".repeat(filled)}${"░".repeat(length - filled)} ${Math.round(ratio * 100)}%`;
}

export function getXpLevel(xp) {
  return Math.floor(xp / 100);
}

let lastFullMemberFetchAt = 0;

export async function warmMemberCache(guild) {
  lastFullMemberFetchAt = Date.now();
  try {
    await guild.members.fetch();
    console.log(`[cache] ${guild.members.cache.size} member berhasil dimuat ke cache.`);
  } catch (err) {
    console.warn("[cache] Gagal pre-fetch member:", err.message);
  }
}

export async function getGuildMembersCached(guild) {
  const now = Date.now();
  // Fetch full member list only if cache is empty/nearly empty and at most once per minute
  // Prevents Discord Gateway Opcode 8 rate limits on /leaderboard, /rank, and voice invites
  if ((guild.members.cache?.size ?? 0) <= 2 && now - lastFullMemberFetchAt > 60_000) {
    await warmMemberCache(guild);
  }
  return guild.members.cache;
}

export async function getModeratorCount(guild) {
  const members = await getGuildMembersCached(guild);
  let count = 0;
  for (const m of members.values()) {
    if (m.user.bot) continue;
    if (m.roles.cache.has(CONFIG.ROLES.MODERATOR)) count += 1;
  }
  return count;
}

export function formatVoiceDuration(totalMinutes) {
  if (totalMinutes < 60) return `${totalMinutes} menit`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} jam ${mins} menit` : `${hours} jam`;
}

export function isEligibleForTracking(member) {
  if (!member || member.user.bot) return false;
  return (
    member.id === CONFIG.OWNER_ID ||
    member.roles.cache.has(CONFIG.ROLES.FOUNDER) ||
    member.roles.cache.has(CONFIG.ROLES.ADMIN) ||
    member.roles.cache.has(CONFIG.ROLES.MODERATOR) ||
    member.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE) ||
    member.roles.cache.has(CONFIG.ROLES.MEMBER)
  );
}

export function isEligibleForProgression(member) {
  if (!member || member.user.bot) return false;
  if (member.id === CONFIG.OWNER_ID) return false;
  if (member.roles.cache.has(CONFIG.ROLES.FOUNDER)) return false;
  if (member.roles.cache.has(CONFIG.ROLES.ADMIN)) return false;
  // Hanya member yang ikut jenjang promosi otomatis
  return (
    member.roles.cache.has(CONFIG.ROLES.MEMBER) ||
    member.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE) ||
    member.roles.cache.has(CONFIG.ROLES.MODERATOR)
  );
}

export async function evaluatePromotion(guild, member, store) {
  if (!isEligibleForProgression(member)) return null;

  const user = store.getUser(member.id);
  const streak = store.getEffectiveStreak(member.id);
  const hasInner = member.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE);
  const hasMod = member.roles.cache.has(CONFIG.ROLES.MODERATOR);

  const lounge = guild.channels.cache.get(CONFIG.CHANNELS.LOUNGE);
  const logs = guild.channels.cache.get(CONFIG.CHANNELS.SERVER_LOGS);
  const staff = guild.channels.cache.get(CONFIG.CHANNELS.STAFF_ROOM);

  // 1. Check Inner Circle promotion
  if (
    !hasInner &&
    !hasMod &&
    user.xp >= CONFIG.PROGRESSION.INNER_CIRCLE.XP &&
    streak >= CONFIG.PROGRESSION.INNER_CIRCLE.STREAK
  ) {
    await member.roles.add(CONFIG.ROLES.INNER_CIRCLE, "Capai 500 XP + 10 hari streak voice");
    const embed = new EmbedBuilder()
      .setColor(CONFIG.COLORS.SAGE)
      .setAuthor({ name: "22HOURS OFC  •  NAIK JENJANG", iconURL: CONFIG.ICON_URL })
      .setTitle("Selamat! Member Baru Inner Circle")
      .setDescription(
        `<@${member.id}> resmi naik ke role <@&${CONFIG.ROLES.INNER_CIRCLE}> setelah mencapai **${user.xp.toLocaleString("id-ID")} XP** dan **${streak} hari streak join voice**!`
      )
      .addFields({
        name: "Target Berikutnya",
        value: `Capai **${CONFIG.PROGRESSION.MODERATOR.XP.toLocaleString("id-ID")} XP** + **${CONFIG.PROGRESSION.MODERATOR.STREAK} hari streak voice** untuk peluang naik ke <@&${CONFIG.ROLES.MODERATOR}> *(kuota maks. ${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA} orang)*.`,
      })
      .setFooter({ text: "22Hours Ofc  •  Progression System", iconURL: CONFIG.ICON_URL })
      .setTimestamp();

    if (lounge?.isTextBased()) {
      await lounge.send({ content: `<@${member.id}>`, embeds: [embed] }).catch(() => {});
    }
    if (logs?.isTextBased()) {
      await logs
        .send(`✦ **Promosi:** <@${member.id}> naik ke **Inner Circle** (${user.xp} XP, ${streak} hari streak voice).`)
        .catch(() => {});
    }
    return "INNER_CIRCLE";
  }

  // 2. Check Moderator promotion (quota max 3)
  if (
    !hasMod &&
    user.xp >= CONFIG.PROGRESSION.MODERATOR.XP &&
    streak >= CONFIG.PROGRESSION.MODERATOR.STREAK
  ) {
    const modCount = await getModeratorCount(guild);
    if (modCount < CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA) {
      if (!hasInner) {
        await member.roles.add(CONFIG.ROLES.INNER_CIRCLE, "Syarat Inner Circle terpenuhi").catch(() => {});
      }
      await member.roles.add(CONFIG.ROLES.MODERATOR, "Capai 1.500 XP + 25 hari streak voice (kuota tersedia)");
      user.modWaitlistNotified = false;
      store.save();

      const newCount = modCount + 1;
      const embed = new EmbedBuilder()
        .setColor(CONFIG.COLORS.BLUE)
        .setAuthor({ name: "22HOURS OFC  •  PROMOSI MODERATOR", iconURL: CONFIG.ICON_URL })
        .setTitle("Selamat! Moderator Baru 22Hours Ofc")
        .setDescription(
          `<@${member.id}> resmi diangkat menjadi <@&${CONFIG.ROLES.MODERATOR}> setelah mencapai **${user.xp.toLocaleString("id-ID")} XP** dan **${streak} hari streak join voice**!`
        )
        .addFields({
          name: "Status Kuota Moderator",
          value: `**${newCount} / ${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}** slot terisi.`,
        })
        .setFooter({ text: "22Hours Ofc  •  Progression System", iconURL: CONFIG.ICON_URL })
        .setTimestamp();

      if (lounge?.isTextBased()) {
        await lounge.send({ content: `<@${member.id}>`, embeds: [embed] }).catch(() => {});
      }
      if (logs?.isTextBased()) {
        await logs
          .send(
            `✦ **Promosi Moderator (${newCount}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}):** <@${member.id}> (${user.xp} XP, ${streak} hari streak voice).`
          )
          .catch(() => {});
      }
      return "MODERATOR";
    } else if (!user.modWaitlistNotified) {
      user.modWaitlistNotified = true;
      store.save();

      if (lounge?.isTextBased()) {
        await lounge
          .send(
            `✦ <@${member.id}> sudah memenuhi syarat <@&${CONFIG.ROLES.MODERATOR}> (**${user.xp.toLocaleString("id-ID")} XP** & **${streak} hari streak voice**), namun kuota Moderator (**${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA}**) saat ini penuh. Kamu otomatis masuk daftar tunggu jika ada slot kosong!`
          )
          .catch(() => {});
      }
      if (staff?.isTextBased()) {
        await staff
          .send(
            `📋 **Waitlist Moderator:** <@${member.id}> telah memenuhi syarat (${user.xp} XP, ${streak} streak voice), menunggu slot Moderator kosong.`
          )
          .catch(() => {});
      }
      return "MODERATOR_WAITLIST";
    }
  }

  return null;
}

export async function recordVoiceMinute(guild, member, store, now = new Date()) {
  if (!isEligibleForTracking(member)) return;

  const user = store.getUser(member.id);
  const today = getWibDateString(now);
  const yesterday = getPreviousDateString(today);

  if (user.todayVoiceDate !== today) {
    user.todayVoiceDate = today;
    user.todayVoiceMinutes = 0;
  }

  user.todayVoiceMinutes += 1;
  user.totalVoiceMinutes += 1;
  user.voiceMinutesBuffer += 1;

  let changed = false;

  // Award voice XP every 5 minutes
  if (user.voiceMinutesBuffer >= 5) {
    const blocks = Math.floor(user.voiceMinutesBuffer / 5);
    user.xp += blocks * CONFIG.PROGRESSION.VOICE_XP_PER_5_MIN;
    user.voiceMinutesBuffer = user.voiceMinutesBuffer % 5;
    changed = true;
  }

  // Lock daily voice streak after 5 minutes in a WIB day
  if (
    user.todayVoiceMinutes >= CONFIG.PROGRESSION.VOICE_STREAK_MIN_MINUTES &&
    user.lastStreakDate !== today
  ) {
    if (user.lastStreakDate === yesterday) {
      user.voiceStreak += 1;
    } else {
      user.voiceStreak = 1;
    }
    user.lastStreakDate = today;
    if (user.voiceStreak > user.bestVoiceStreak) {
      user.bestVoiceStreak = user.voiceStreak;
    }
    changed = true;

    const logs = guild.channels.cache.get(CONFIG.CHANNELS.SERVER_LOGS);
    if (logs?.isTextBased()) {
      await logs
        .send(`🔥 **Voice Streak:** <@${member.id}> mencapai streak hari ke-**${user.voiceStreak}** (${today} WIB).`)
        .catch(() => {});
    }
  }

  store.save();

  if (changed) {
    await evaluatePromotion(guild, member, store);
  }
}

export async function buildRankEmbed(guild, targetMember, store) {
  const user = store.getUser(targetMember.id);
  const today = getWibDateString();
  const effectiveStreak = store.getEffectiveStreak(targetMember.id);
  const todayMins = user.todayVoiceDate === today ? user.todayVoiceMinutes : 0;
  const streakDoneToday = user.lastStreakDate === today;
  const modCount = await getModeratorCount(guild);

  const hasFounder = targetMember.roles.cache.has(CONFIG.ROLES.FOUNDER);
  const hasAdmin = targetMember.roles.cache.has(CONFIG.ROLES.ADMIN);
  const hasMod = targetMember.roles.cache.has(CONFIG.ROLES.MODERATOR);
  const hasInner = targetMember.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE);

  let tierLabel = `<@&${CONFIG.ROLES.MEMBER}>`;
  let nextLabel = `<@&${CONFIG.ROLES.INNER_CIRCLE}>`;
  let targetXp = CONFIG.PROGRESSION.INNER_CIRCLE.XP;
  let targetStreak = CONFIG.PROGRESSION.INNER_CIRCLE.STREAK;
  let color = CONFIG.COLORS.GOLD;

  if (hasFounder) {
    tierLabel = `<@&${CONFIG.ROLES.FOUNDER}>`;
    nextLabel = "Puncak Hierarki";
  } else if (hasAdmin) {
    tierLabel = `<@&${CONFIG.ROLES.ADMIN}>`;
    nextLabel = "Pengelola Server";
  } else if (hasMod) {
    tierLabel = `<@&${CONFIG.ROLES.MODERATOR}>`;
    nextLabel = "Jenjang Tertinggi Member";
    targetXp = CONFIG.PROGRESSION.MODERATOR.XP;
    targetStreak = CONFIG.PROGRESSION.MODERATOR.STREAK;
    color = CONFIG.COLORS.BLUE;
  } else if (hasInner) {
    tierLabel = `<@&${CONFIG.ROLES.INNER_CIRCLE}>`;
    nextLabel = `<@&${CONFIG.ROLES.MODERATOR}> *(kuota ${modCount}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA})*`;
    targetXp = CONFIG.PROGRESSION.MODERATOR.XP;
    targetStreak = CONFIG.PROGRESSION.MODERATOR.STREAK;
    color = CONFIG.COLORS.SAGE;
  }

  const todayStatus = streakDoneToday
    ? "✅ Streak hari ini sudah aman"
    : `⏳ ${todayMins}/${CONFIG.PROGRESSION.VOICE_STREAK_MIN_MINUTES} menit voice hari ini`;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setAuthor({
      name: `${targetMember.displayName}  •  22Hours Ofc Profile`,
      iconURL: targetMember.displayAvatarURL({ size: 128 }),
    })
    .setThumbnail(targetMember.displayAvatarURL({ size: 128 }))
    .addFields(
      { name: "Role Saat Ini", value: tierLabel, inline: true },
      { name: "Level & XP", value: `Lv. **${getXpLevel(user.xp)}** · **${user.xp.toLocaleString("id-ID")} XP**`, inline: true },
      { name: "🔥 Voice Streak", value: `**${effectiveStreak} hari** *(rekor: ${user.bestVoiceStreak})*`, inline: true }
    );

  if (!hasFounder && !hasAdmin && !hasMod) {
    embed.addFields(
      {
        name: `Target Berikutnya → ${hasInner ? "Moderator" : "Inner Circle"}`,
        value: [
          `Target: ${nextLabel}`,
          `**XP:** \`${makeProgressBar(user.xp, targetXp)}\` (${user.xp.toLocaleString("id-ID")}/${targetXp.toLocaleString("id-ID")})`,
          `**Streak:** \`${makeProgressBar(effectiveStreak, targetStreak)}\` (${effectiveStreak}/${targetStreak} hari)`,
        ].join("\n"),
      }
    );
  }

  embed
    .addFields({
      name: "Aktivitas",
      value: `${todayStatus}\n💬 Total chat tercatat: **${user.messagesCount}** · 🎙️ Total voice: **${formatVoiceDuration(user.totalVoiceMinutes)}**`,
    })
    .setFooter({
      text: `22Hours Ofc  •  Kuota Moderator: ${modCount}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA} • Waktu WIB`,
      iconURL: CONFIG.ICON_URL,
    });

  return embed;
}

export async function buildRankReplyPayload(guild, targetMember, store) {
  const user = store.getUser(targetMember.id);
  const today = getWibDateString();
  const effectiveStreak = store.getEffectiveStreak(targetMember.id);
  const todayMins = user.todayVoiceDate === today ? user.todayVoiceMinutes : 0;
  const streakDoneToday = user.lastStreakDate === today;
  const modCount = await getModeratorCount(guild);

  const roleKey = targetMember.roles.cache.has(CONFIG.ROLES.FOUNDER)
    ? "FOUNDER"
    : targetMember.roles.cache.has(CONFIG.ROLES.ADMIN)
      ? "ADMIN"
      : targetMember.roles.cache.has(CONFIG.ROLES.MODERATOR)
        ? "MODERATOR"
        : targetMember.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE)
          ? "INNER_CIRCLE"
          : "MEMBER";

  try {
    const pngBuffer = await renderRankCardPng({
      displayName: targetMember.displayName,
      avatarUrl: targetMember.displayAvatarURL?.({ extension: "png", size: 256 }) ?? null,
      roleKey,
      xp: user.xp,
      level: getXpLevel(user.xp),
      streak: effectiveStreak,
      bestStreak: user.bestVoiceStreak,
      todayVoiceMinutes: todayMins,
      streakDoneToday,
      messagesCount: user.messagesCount,
      totalVoiceMinutes: user.totalVoiceMinutes,
      modCount,
      maxModQuota: CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA,
      formatVoiceDuration,
    });
    const attachment = new AttachmentBuilder(pngBuffer, { name: "22hours-profile.png" });
    return { files: [attachment] };
  } catch (err) {
    console.error("[rank-card] Render PNG gagal, fallback ke embed:", err.message);
    const embed = await buildRankEmbed(guild, targetMember, store);
    return { embeds: [embed] };
  }
}
