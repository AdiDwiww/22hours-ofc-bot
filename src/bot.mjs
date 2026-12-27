import {
  Client,
  ChannelType,
  Events,
  GatewayIntentBits,
  EmbedBuilder,
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActivityType,
} from "discord.js";
import { CONFIG } from "./config.mjs";
import { loadEnv, ProgressStore, getWibDateString } from "./storage.mjs";
import {
  evaluatePromotion,
  recordVoiceMinute,
  buildRankReplyPayload,
  getModeratorCount,
  getGuildMembersCached,
  warmMemberCache,
  isEligibleForTracking,
} from "./progression.mjs";
import { VoiceNotifier, VOICE_DM_TOGGLE_ID } from "./voiceNotifier.mjs";
import { VoiceStayManager } from "./voiceStay.mjs";
import {
  buildDailyRecapPayload,
  checkAndPostDailyRecap,
  postDailyRecap,
} from "./dailyRecap.mjs";
import { checkAndSendStreakReminders } from "./streakReminder.mjs";
import {
  seedDefaultBirthdays,
  checkAndCelebrateBirthdays,
  buildBirthdayListEmbed,
  buildBirthdayCardEmbed,
  formatBirthdayId,
  getUpcomingBirthdayYear,
  isValidCalendarDate,
} from "./birthdays.mjs";

loadEnv();
let token = (process.env.DISCORD_BOT_TOKEN || process.env.DISCORD_TOKEN || "").trim();
if (token.toLowerCase().startsWith("bot ")) token = token.slice(4).trim();
if (!token) {
  console.error("ERROR: DISCORD_BOT_TOKEN (atau DISCORD_TOKEN) belum diisi di .env / Environment Variables");
  process.exit(1);
}

const VERIFY_ONLY = process.argv.includes("--verify");

const store = new ProgressStore();
seedDefaultBirthdays(store);
const voiceNotifier = new VoiceNotifier(store);
const voiceStay = new VoiceStayManager(store);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

const slashCommands = [
  new SlashCommandBuilder()
    .setName("rank")
    .setDescription("Lihat XP, level, voice streak, dan progres naik role kamu")
    .addUserOption((opt) =>
      opt.setName("member").setDescription("Cek progres member lain (opsional)").setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("streak")
    .setDescription("Cek status voice streak harian (WIB) kamu atau member lain")
    .addUserOption((opt) =>
      opt.setName("member").setDescription("Member yang ingin dicek (opsional)").setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("Lihat peringkat XP & voice streak penghuni 22Hours Ofc"),
  new SlashCommandBuilder()
    .setName("info-xp")
    .setDescription("Lihat aturan lengkap XP, Voice Streak, Inner Circle, dan kuota Moderator"),
  new SlashCommandBuilder()
    .setName("notif-voice")
    .setDescription("Aktifkan atau matikan DM ajakan join voice dari 22Hours Ofc"),
  new SlashCommandBuilder()
    .setName("give-xp")
    .setDescription("[Admin] Tambah atau kurangi XP member secara manual")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) => opt.setName("member").setDescription("Target member").setRequired(true))
    .addIntegerOption((opt) =>
      opt.setName("jumlah").setDescription("Jumlah XP (boleh negatif untuk mengurangi)").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("set-streak")
    .setDescription("[Admin] Atur jumlah hari voice streak member secara manual")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) => opt.setName("member").setDescription("Target member").setRequired(true))
    .addIntegerOption((opt) =>
      opt.setName("hari").setDescription("Jumlah hari streak (minimal 0)").setMinValue(0).setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("ultah")
    .setDescription("[Khusus Founder] Kelola daftar & ucapan ulang tahun otomatis 22Hours Ofc")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("Lihat semua tanggal lahir member urut dari yang terdekat")
        .addBooleanOption((opt) =>
          opt.setName("publik").setDescription("Tampilkan di channel (default: hanya kamu yang lihat)").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Tambah atau ubah tanggal lahir member")
        .addUserOption((opt) => opt.setName("member").setDescription("Target member").setRequired(true))
        .addIntegerOption((opt) =>
          opt.setName("tanggal").setDescription("Tanggal (1-31)").setMinValue(1).setMaxValue(31).setRequired(true)
        )
        .addIntegerOption((opt) =>
          opt.setName("bulan").setDescription("Bulan (1-12)").setMinValue(1).setMaxValue(12).setRequired(true)
        )
        .addIntegerOption((opt) =>
          opt.setName("tahun").setDescription("Tahun lahir, mis. 2006 (opsional)").setMinValue(1950).setMaxValue(2025).setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("hapus")
        .setDescription("Hapus data ulang tahun member")
        .addUserOption((opt) => opt.setName("member").setDescription("Target member").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("preview")
        .setDescription("Lihat contoh kartu ucapan ulang tahun (hanya tampil ke kamu)")
        .addUserOption((opt) => opt.setName("member").setDescription("Target member").setRequired(true))
    ),
  new SlashCommandBuilder()
    .setName("bot-afk")
    .setDescription("[Khusus Founder] Atur posisi AFK Server Studio di voice channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("join")
        .setDescription("Pindahkan bot AFK ke voice channel pilihan (default: Liga Subuh)")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("Voice channel tujuan (kosongkan untuk Liga Subuh)")
            .addChannelTypes(ChannelType.GuildVoice)
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub.setName("off").setDescription("Keluarkan bot Server Studio dari voice channel")
    ),
  new SlashCommandBuilder()
    .setName("rekap-harian")
    .setDescription("[Khusus Founder] Preview atau kirim manual papan Leaderboard & Progres Harian")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption((opt) =>
      opt
        .setName("kirim")
        .setDescription("True = langsung kirim ke 🔔┃announcements (default: False / preview privat)")
        .setRequired(false)
    ),
].map((c) => c.toJSON());

async function registerSlashCommands(appId) {
  const rest = new REST({ version: "10" }).setToken(token);
  await rest.put(Routes.applicationGuildCommands(appId, CONFIG.GUILD_ID), {
    body: slashCommands,
  });
  console.log(`[commands] ${slashCommands.length} slash commands terdaftar di 22Hours Ofc.`);
}

async function buildLeaderboardEmbed(guild) {
  const members = await getGuildMembersCached(guild);
  const modCount = await getModeratorCount(guild);

  const rows = [];
  for (const m of members.values()) {
    if (m.user.bot) continue;
    if (
      !m.roles.cache.has(CONFIG.ROLES.MEMBER) &&
      !m.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE) &&
      !m.roles.cache.has(CONFIG.ROLES.MODERATOR) &&
      !m.roles.cache.has(CONFIG.ROLES.FOUNDER)
    ) {
      continue;
    }
    const stats = store.getUser(m.id);
    const streak = store.getEffectiveStreak(m.id);
    rows.push({
      member: m,
      xp: stats.xp,
      streak,
      totalVoiceMinutes: stats.totalVoiceMinutes,
    });
  }

  rows.sort((a, b) => b.xp - a.xp || b.streak - a.streak || b.totalVoiceMinutes - a.totalVoiceMinutes);

  const lines = rows.slice(0, 10).map((r, i) => {
    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `\`#${i + 1}\``;
    const badge = r.member.roles.cache.has(CONFIG.ROLES.FOUNDER)
      ? "Founder"
      : r.member.roles.cache.has(CONFIG.ROLES.MODERATOR)
        ? "Moderator"
        : r.member.roles.cache.has(CONFIG.ROLES.INNER_CIRCLE)
          ? "Inner Circle"
          : "Member";
    return `${medal} <@${r.member.id}> · **${r.xp.toLocaleString("id-ID")} XP** · 🔥 **${r.streak}d** *(${badge})*`;
  });

  return new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({ name: "22HOURS OFC  •  LEADERBOARD", iconURL: CONFIG.ICON_URL })
    .setTitle("Peringkat XP & Voice Streak")
    .setDescription(lines.length ? lines.join("\n") : "Belum ada aktivitas tercatat.")
    .setFooter({
      text: `Kuota Moderator: ${modCount}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA} terisi  •  22Hours Ofc`,
      iconURL: CONFIG.ICON_URL,
    });
}

function buildInfoXpEmbed(modCount) {
  return new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({ name: "22HOURS OFC  •  PROGRESSION SYSTEM", iconURL: CONFIG.ICON_URL })
    .setTitle("Aturan XP & Voice Streak")
    .setDescription(
      "Setiap member aktif mulai dari role **Member** dan bisa naik jenjang secara otomatis lewat keaktifan chat & konsistensi nongkrong di voice."
    )
    .addFields(
      {
        name: "✦  Syarat Naik Role",
        value: [
          `• <@&${CONFIG.ROLES.INNER_CIRCLE}> — **${CONFIG.PROGRESSION.INNER_CIRCLE.XP.toLocaleString("id-ID")} XP** + **${CONFIG.PROGRESSION.INNER_CIRCLE.STREAK} hari** streak join voice`,
          `• <@&${CONFIG.ROLES.MODERATOR}> *(kuota ${modCount}/${CONFIG.PROGRESSION.MODERATOR.MAX_QUOTA})* — **${CONFIG.PROGRESSION.MODERATOR.XP.toLocaleString("id-ID")} XP** + **${CONFIG.PROGRESSION.MODERATOR.STREAK} hari** streak join voice`,
        ].join("\n"),
      },
      {
        name: "✦  Cara Dapat XP",
        value: [
          `• **Chat aktif:** +${CONFIG.PROGRESSION.CHAT_XP} XP / pesan *(cooldown 60 detik, tidak dihitung di bot-commands)*`,
          `• **Nongkrong di Voice (non-AFK):** +${CONFIG.PROGRESSION.VOICE_XP_PER_5_MIN} XP setiap 5 menit`,
        ].join("\n"),
      },
      {
        name: "✦  Aturan Voice Streak Harian (WIB)",
        value: [
          `• Join voice channel mana pun (selain AFK) minimal **${CONFIG.PROGRESSION.VOICE_STREAK_MIN_MINUTES} menit** dalam sehari (WIB) → \`+1 streak\`.`,
          "• Jika bolos 1 hari penuh (WIB) tidak join voice, streak akan reset ke **0**.",
        ].join("\n"),
      }
    )
    .setFooter({ text: "Cek progresmu kapan saja dengan /rank, /streak, atau /leaderboard", iconURL: CONFIG.ICON_URL });
}

let voiceInterval = null;

client.once(Events.ClientReady, async (c) => {
  console.log(`[ready] Bot online sebagai ${c.user.tag}`);
  c.user.setActivity("22Hours Ofc  •  /rank", { type: ActivityType.Watching });

  try {
    await registerSlashCommands(c.user.id);
  } catch (err) {
    console.error("[commands] Gagal mendaftarkan slash commands:", err.message);
  }

  if (VERIFY_ONLY) {
    console.log("[verify] Verifikasi koneksi Gateway & pendaftaran slash commands BERHASIL!");
    await client.destroy();
    process.exit(0);
  }

  // Warm member cache once on startup so /leaderboard & /rank never hit Gateway Opcode 8 rate limits
  const guild = c.guilds.cache.get(CONFIG.GUILD_ID);
  if (guild) {
    await warmMemberCache(guild);
    voiceStay.ensureConnected(guild, true);
    await voiceNotifier.restoreOnReady(c, guild).catch((err) => {
      console.error("[voice-dm] Error pemulihan sesi:", err.message);
    });
    await checkAndCelebrateBirthdays(guild, store).catch((err) => {
      console.error("[birthday] Error cek awal:", err.message);
    });
    await checkAndPostDailyRecap(guild, store).catch((err) => {
      console.error("[daily-recap] Error cek awal:", err.message);
    });
  }

  // 1-minute ticker for Voice XP, Daily Voice Streak, Bot AFK check, Daily Recap & Birthday (00:00 WIB)
  voiceInterval = setInterval(async () => {
    try {
      const guild = client.guilds.cache.get(CONFIG.GUILD_ID);
      if (!guild) return;

      voiceStay.ensureConnected(guild);

      await checkAndCelebrateBirthdays(guild, store).catch((err) => {
        console.error("[birthday-tick] Error:", err.message);
      });

      await checkAndPostDailyRecap(guild, store).catch((err) => {
        console.error("[daily-recap-tick] Error:", err.message);
      });

      await checkAndSendStreakReminders(guild, store).catch((err) => {
        console.error("[streak-reminder-tick] Error:", err.message);
      });

      const activeMembers = [];
      for (const vs of guild.voiceStates.cache.values()) {
        if (!vs.channelId || vs.channelId === CONFIG.CHANNELS.VC_AFK) continue;
        const member = vs.member ?? (await guild.members.fetch(vs.id).catch(() => null));
        if (!member || member.user.bot) continue;
        activeMembers.push(member);
      }

      for (const member of activeMembers) {
        await recordVoiceMinute(guild, member, store);
      }
    } catch (err) {
      console.error("[voice-tick] Error:", err.message);
    }
  }, 60_000);
});

// Auto-role Member & friendly greeting for new joins
client.on(Events.GuildMemberAdd, async (member) => {
  if (member.guild.id !== CONFIG.GUILD_ID || member.user.bot) return;
  try {
    await member.roles.add(CONFIG.ROLES.MEMBER, "Auto-role member baru 22Hours Ofc");
    const lounge = member.guild.channels.cache.get(CONFIG.CHANNELS.LOUNGE);
    if (lounge?.isTextBased()) {
      const embed = new EmbedBuilder()
        .setColor(CONFIG.COLORS.GOLD)
        .setAuthor({ name: "22HOURS OFC  •  NEW MEMBER", iconURL: CONFIG.ICON_URL })
        .setDescription(
          `Selamat datang <@${member.id}> di **22Hours Ofc**!\nRole <@&${CONFIG.ROLES.MEMBER}> sudah otomatis dipasang. Cek aturan singkat di <#${CONFIG.CHANNELS.WELCOME}> & panduan di <#${CONFIG.CHANNELS.GUIDE}>, lalu langsung santai di sini.`
        )
        .setThumbnail(member.displayAvatarURL({ size: 128 }));
      await lounge.send({ content: `<@${member.id}>`, embeds: [embed] });
    }
  } catch (err) {
    console.error("[guildMemberAdd] Error:", err.message);
  }
});

// Chat XP + simple prefix shortcuts (!rank, !streak, !lb)
client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.guild.id !== CONFIG.GUILD_ID) return;
  if (message.author.bot) return;

  const content = (message.content || "").trim().toLowerCase();
  if (content === "!rank" || content === "!streak") {
    const payload = await buildRankReplyPayload(message.guild, message.member, store);
    await message.reply(payload).catch(() => {});
    return;
  }
  if (content === "!lb" || content === "!leaderboard" || content === "!levels") {
    const payload = await buildDailyRecapPayload(message.guild, store);
    await message.reply(payload).catch(() => {});
    return;
  }

  // Ignore bot-commands channel for Chat XP so spam commands don't farm XP
  if (message.channel.id === CONFIG.CHANNELS.BOT_COMMANDS) return;
  if (!isEligibleForTracking(message.member)) return;

  const user = store.getUser(message.author.id);
  const now = Date.now();
  if (now - user.lastChatXpAt < CONFIG.PROGRESSION.CHAT_COOLDOWN_MS) return;

  user.lastChatXpAt = now;
  user.xp += CONFIG.PROGRESSION.CHAT_XP;
  user.messagesCount += 1;
  store.save();

  await evaluatePromotion(message.guild, message.member, store).catch((err) => {
    console.error("[chat-promo] Error:", err.message);
  });
});

// Live DM invite + auto-update jumlah orang + jaga posisi AFK bot di Liga Subuh
client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  voiceStay.handleVoiceStateUpdate(oldState, newState);
  voiceNotifier.handleVoiceStateUpdate(oldState, newState);
});

client.on(Events.ShardResume, () => {
  const guild = client.guilds.cache.get(CONFIG.GUILD_ID);
  if (guild) voiceStay.ensureConnected(guild, true);
});

// Slash command & DM button handler
client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isButton() && interaction.customId.startsWith("selfrole:")) {
    try {
      if (!interaction.guild || interaction.guildId !== CONFIG.GUILD_ID) return;
      const roleId = interaction.customId.slice("selfrole:".length);
      const allowedTagRoleIds = new Set(Object.values(CONFIG.TAG_ROLES));
      if (!allowedTagRoleIds.has(roleId)) {
        await interaction.reply({
          content: "❌ Role ini tidak tersedia untuk dipilih mandiri.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const member =
        interaction.guild.members.cache.get(interaction.user.id) ??
        (await interaction.guild.members.fetch(interaction.user.id));

      if (member.roles.cache.has(roleId)) {
        await member.roles.remove(roleId, "Self-role tag dilepas oleh member");
        await interaction.reply({
          content: `❌ Role tag <@&${roleId}> berhasil **dilepas** dari profilmu.`,
          flags: MessageFlags.Ephemeral,
        });
      } else {
        await member.roles.add(roleId, "Self-role tag diambil oleh member");
        await interaction.reply({
          content: `✅ Role tag <@&${roleId}> berhasil **dipasang**! Kamu sekarang bisa di-mention saat ada ajakan sesuai minat ini.`,
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch (err) {
      console.error("[button:selfrole] Error:", err.message);
      if (!interaction.replied && !interaction.deferred) {
        await interaction
          .reply({ content: "Gagal memperbarui role tag. Coba lagi sebentar.", flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
    }
    return;
  }

  if (interaction.isButton() && interaction.customId === VOICE_DM_TOGGLE_ID) {
    try {
      const nowMuted = store.toggleVoiceDm(interaction.user.id);
      await interaction.reply({
        content: nowMuted
          ? "🔕 Notifikasi DM ajakan join voice **dimatikan**. Kamu bisa aktifkan lagi kapan saja lewat `/notif-voice` di server atau klik tombol lagi."
          : "🔔 Notifikasi DM ajakan join voice **diaktifkan kembali**! Kamu akan mendapat kartu live saat ada yang nongkrong di voice.",
        flags: MessageFlags.Ephemeral,
      });
      // Flip toggle button label immediately while keeping all channel link buttons intact
      const firstRow = interaction.message?.components?.[0];
      if (firstRow?.components?.length) {
        const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = await import("discord.js");
        const updatedRow = new ActionRowBuilder();
        for (const comp of firstRow.components) {
          if (comp.url) {
            updatedRow.addComponents(
              new ButtonBuilder()
                .setLabel(comp.label || "🎙️ Buka Voice")
                .setStyle(ButtonStyle.Link)
                .setURL(comp.url)
            );
          } else if (comp.customId === VOICE_DM_TOGGLE_ID) {
            updatedRow.addComponents(
              new ButtonBuilder()
                .setCustomId(VOICE_DM_TOGGLE_ID)
                .setLabel(nowMuted ? "🔔 Aktifkan Notif" : "🔕 Matikan Notif")
                .setStyle(ButtonStyle.Secondary)
            );
          }
        }
        if (updatedRow.components.length > 0) {
          await interaction.message.edit({ components: [updatedRow] }).catch(() => {});
        }
      }
    } catch (err) {
      console.error("[button:toggle_voice_dm] Error:", err.message);
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;
  if (interaction.guildId !== CONFIG.GUILD_ID) return;

  try {
    if (interaction.commandName === "rank" || interaction.commandName === "streak") {
      const targetUser = interaction.options.getUser("member") || interaction.user;
      const targetMember =
        interaction.guild.members.cache.get(targetUser.id) ??
        (await interaction.guild.members.fetch(targetUser.id));
      const payload = await buildRankReplyPayload(interaction.guild, targetMember, store);
      await interaction.reply(payload);
      return;
    }

    if (interaction.commandName === "leaderboard") {
      const payload = await buildDailyRecapPayload(interaction.guild, store);
      await interaction.reply(payload);
      return;
    }

    if (interaction.commandName === "info-xp") {
      const modCount = await getModeratorCount(interaction.guild);
      await interaction.reply({ embeds: [buildInfoXpEmbed(modCount)] });
      return;
    }

    if (interaction.commandName === "notif-voice") {
      const nowMuted = store.toggleVoiceDm(interaction.user.id);
      await interaction.reply({
        content: nowMuted
          ? "🔕 Notifikasi DM ajakan join voice untuk akunmu sekarang **dimatikan**. Jalankan `/notif-voice` lagi kapan saja untuk menyalakannya kembali."
          : "🔔 Notifikasi DM ajakan join voice untuk akunmu sekarang **aktif**! Kamu akan mendapat kartu live saat ada yang mulai nongkrong/nobar di `🌙 │ Liga Subuh`, `🎙️ │ Podcast`, atau `🎬 │ Movie`.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.commandName === "give-xp") {
      const targetUser = interaction.options.getUser("member", true);
      const amount = interaction.options.getInteger("jumlah", true);
      const targetMember = await interaction.guild.members.fetch(targetUser.id);
      const stats = store.getUser(targetMember.id);
      stats.xp = Math.max(0, stats.xp + amount);
      store.save();

      const promo = await evaluatePromotion(interaction.guild, targetMember, store);
      await interaction.reply({
        content: `✅ XP <@${targetMember.id}> diperbarui (${amount >= 0 ? "+" : ""}${amount}) → total **${stats.xp.toLocaleString("id-ID")} XP**.${promo ? ` Status promosi: **${promo}**` : ""}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.commandName === "set-streak") {
      const targetUser = interaction.options.getUser("member", true);
      const days = interaction.options.getInteger("hari", true);
      const targetMember = await interaction.guild.members.fetch(targetUser.id);
      const stats = store.getUser(targetMember.id);
      stats.voiceStreak = days;
      stats.lastStreakDate = days > 0 ? getWibDateString() : null;
      if (days > stats.bestVoiceStreak) stats.bestVoiceStreak = days;
      store.save();

      const promo = await evaluatePromotion(interaction.guild, targetMember, store);
      await interaction.reply({
        content: `✅ Voice Streak <@${targetMember.id}> diatur ke **${days} hari**.${promo ? ` Status promosi: **${promo}**` : ""}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.commandName === "ultah") {
      if (interaction.user.id !== CONFIG.OWNER_ID) {
        await interaction.reply({
          content: "⛔ Perintah `/ultah` hanya dapat digunakan oleh Founder.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const sub = interaction.options.getSubcommand();
      if (sub === "list") {
        const isPublic = interaction.options.getBoolean("publik") ?? false;
        const embed = buildBirthdayListEmbed(interaction.guild, store);
        await interaction.reply({
          embeds: [embed],
          flags: isPublic ? undefined : MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "set") {
        const targetUser = interaction.options.getUser("member", true);
        const day = interaction.options.getInteger("tanggal", true);
        const month = interaction.options.getInteger("bulan", true);
        const year = interaction.options.getInteger("tahun") ?? null;

        if (!isValidCalendarDate(day, month, year ?? 2000)) {
          await interaction.reply({
            content: `❌ Tanggal **${day}/${month}${year ? `/${year}` : ""}** tidak valid di kalender.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const targetMember =
          interaction.guild.members.cache.get(targetUser.id) ??
          (await interaction.guild.members.fetch(targetUser.id).catch(() => null));
        const saved = store.setBirthday(targetUser.id, {
          day,
          month,
          year,
          label: targetMember?.displayName || targetUser.username,
        });

        await interaction.reply({
          content: `✅ Tanggal lahir <@${targetUser.id}> disimpan: **${formatBirthdayId(saved)}**.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "hapus") {
        const targetUser = interaction.options.getUser("member", true);
        const removed = store.removeBirthday(targetUser.id);
        await interaction.reply({
          content: removed
            ? `✅ Data ulang tahun <@${targetUser.id}> berhasil dihapus.`
            : `ℹ️ Data ulang tahun <@${targetUser.id}> belum terdaftar.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "preview") {
        const targetUser = interaction.options.getUser("member", true);
        const entry = store.getBirthdaysMap()[targetUser.id];
        if (!entry) {
          await interaction.reply({
            content: `ℹ️ Data ulang tahun <@${targetUser.id}> belum terdaftar. Gunakan \`/ultah set\` dulu.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const targetMember =
          interaction.guild.members.cache.get(targetUser.id) ??
          (await interaction.guild.members.fetch(targetUser.id).catch(() => null));
        const upcomingYear = getUpcomingBirthdayYear(entry.day, entry.month);
        const embed = buildBirthdayCardEmbed(
          targetUser.id,
          targetMember?.displayName || entry.label || targetUser.username,
          targetMember?.displayAvatarURL?.({ size: 256 }) || targetUser.displayAvatarURL({ size: 256 }),
          entry,
          upcomingYear
        );
        await interaction.reply({
          content: "*(Preview kartu ulang tahun — hanya tampil ke kamu)*",
          embeds: [embed],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }

    if (interaction.commandName === "bot-afk") {
      if (interaction.user.id !== CONFIG.OWNER_ID) {
        await interaction.reply({
          content: "⛔ Perintah `/bot-afk` hanya dapat digunakan oleh Founder.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const sub = interaction.options.getSubcommand();
      if (sub === "join") {
        const chosen = interaction.options.getChannel("channel");
        const targetId = chosen?.id || CONFIG.CHANNELS.VC_LIGA_SUBUH;
        voiceStay.setChannel(interaction.guild, targetId);
        await interaction.reply({
          content: `✅ **Server Studio** sekarang standby AFK (mute & deafen) di <#${targetId}>.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "off") {
        voiceStay.disable(interaction.guild);
        await interaction.reply({
          content: "✅ Mode AFK voice dimatikan — **Server Studio** keluar dari voice channel.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }

    if (interaction.commandName === "rekap-harian") {
      if (interaction.user.id !== CONFIG.OWNER_ID) {
        await interaction.reply({
          content: "⛔ Perintah `/rekap-harian` hanya dapat digunakan oleh Founder.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const sendNow = interaction.options.getBoolean("kirim") ?? false;
      if (sendNow) {
        await postDailyRecap(interaction.guild, store);
        await interaction.reply({
          content: `✅ Papan Leaderboard & Progres Harian berhasil dikirim ke <#${CONFIG.CHANNELS.ANNOUNCEMENTS}>.`,
          flags: MessageFlags.Ephemeral,
        });
      } else {
        const payload = await buildDailyRecapPayload(interaction.guild, store);
        await interaction.reply({
          content: "*(Preview Papan Leaderboard & Progres Harian — hanya tampil ke kamu)*",
          ...payload,
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }
  } catch (err) {
    console.error(`[interaction:${interaction.commandName}] Error:`, err);
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content: "Terjadi kesalahan saat memproses perintah.", flags: MessageFlags.Ephemeral }).catch(() => {});
    } else {
      await interaction.reply({ content: "Terjadi kesalahan saat memproses perintah.", flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

function shutdown() {
  if (voiceInterval) clearInterval(voiceInterval);
  voiceStay.cleanup();
  voiceNotifier.cleanup();
  store.save();
  client.destroy();
  process.exit(0);
}

client.on(Events.ShardError, (error) => {
  console.error("[shardError] Koneksi WebSocket bermasalah:", error.message);
});

process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

client.login(token);
