import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from "discord.js";
import { CONFIG } from "./config.mjs";
import { getGuildMembersCached } from "./progression.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ACTIVE_MEMBER_ROLES = [
  CONFIG.ROLES.FOUNDER,
  CONFIG.ROLES.ADMIN,
  CONFIG.ROLES.MODERATOR,
  CONFIG.ROLES.INNER_CIRCLE,
  CONFIG.ROLES.MEMBER,
];

export const VOICE_DM_TOGGLE_ID = "toggle_voice_dm";

export function isActiveServerMember(member) {
  if (!member || member.user.bot) return false;
  return ACTIVE_MEMBER_ROLES.some((roleId) => member.roles.cache.has(roleId));
}

/**
 * Resolve ALL human (non-bot) members currently in each non-AFK voice channel
 * directly from guild.voiceStates.cache so uncached voiceChannel.members never miss anyone.
 */
export async function getOccupiedVoiceChannels(guild) {
  const displayOrder = CONFIG.VOICE_NOTIFY.DISPLAY_CHANNEL_IDS;
  const displaySet = new Set(displayOrder);
  const byChannel = new Map();

  for (const vs of guild.voiceStates.cache.values()) {
    if (!vs.channelId || !displaySet.has(vs.channelId)) continue;
    let member = vs.member ?? guild.members.cache.get(vs.id);
    if (!member) {
      member = await guild.members.fetch(vs.id).catch(() => null);
    }
    if (!member || member.user?.bot) continue;

    if (!byChannel.has(vs.channelId)) byChannel.set(vs.channelId, []);
    byChannel.get(vs.channelId).push(member);
  }

  const occupied = [];
  for (const chId of displayOrder) {
    const humans = byChannel.get(chId);
    if (!humans || humans.length === 0) continue;
    const channel = guild.channels.cache.get(chId);
    if (!channel) continue;
    humans.sort((a, b) => a.displayName.localeCompare(b.displayName, "id"));
    occupied.push({ channel, humans });
  }
  return occupied;
}

function shortChannelLabel(name) {
  // e.g. "🌙 │ Liga Subuh" -> "🌙 Liga Subuh"
  return name.replace(/\s*│\s*/g, " ").trim().slice(0, 28);
}

export function buildUnifiedVoiceInvitePayload(occupiedChannels, isMuted = false) {
  const totalHumans = occupiedChannels.reduce((sum, c) => sum + c.humans.length, 0);
  const isActive = totalHumans > 0;

  const embed = new EmbedBuilder()
    .setColor(isActive ? CONFIG.COLORS.GOLD : CONFIG.COLORS.SLATE)
    .setAuthor({
      name: isActive ? "22HOURS OFC  •  VOICE LIVE" : "22HOURS OFC  •  VOICE SELESAI",
      iconURL: CONFIG.ICON_URL,
    });

  if (isActive) {
    const headline =
      occupiedChannels.length === 1
        ? occupiedChannels[0].channel.id === CONFIG.CHANNELS.VC_MOVIE
          ? `🟢  Ada sesi nobar di ${occupiedChannels[0].channel.name}`
          : `🟢  Ada yang nongkrong di ${occupiedChannels[0].channel.name}`
        : `🟢  ${occupiedChannels.length} Voice Channel sedang aktif!`;

    embed
      .setTitle(headline)
      .setDescription(
        `Total **${totalHumans} orang** sedang di voice 22Hours Ofc. Yuk mampir ngobrol — pesan ini diperbarui otomatis tanpa kirim pesan ulang.`
      );

    for (const { channel, humans } of occupiedChannels) {
      const names = humans
        .slice(0, 12)
        .map((m) => `**${m.displayName}**`)
        .join(", ");
      const extra = humans.length > 12 ? ` +${humans.length - 12} lainnya` : "";
      embed.addFields({
        name: `${channel.name}  •  ${humans.length} orang`,
        value: `🎙️ ${names}${extra}`,
        inline: false,
      });
    }
  } else {
    embed
      .setTitle("⚫  Semua Voice Channel saat ini kosong")
      .setDescription(
        "Sesi nongkrong voice sudah selesai (**0 orang**). Sampai ketemu di tongkrongan berikutnya!"
      );
  }

  embed
    .setFooter({
      text: "22Hours Ofc  •  Live radar semua voice channel",
      iconURL: CONFIG.ICON_URL,
    })
    .setTimestamp();

  const row = new ActionRowBuilder();
  if (isActive) {
    // Max 4 link buttons + 1 toggle button = 5 buttons (Discord ActionRow max)
    for (const { channel } of occupiedChannels.slice(0, 4)) {
      row.addComponents(
        new ButtonBuilder()
          .setLabel(shortChannelLabel(channel.name))
          .setStyle(ButtonStyle.Link)
          .setURL(`https://discord.com/channels/${CONFIG.GUILD_ID}/${channel.id}`)
      );
    }
  } else {
    row.addComponents(
      new ButtonBuilder()
        .setLabel("🌙 Buka Liga Subuh")
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${CONFIG.GUILD_ID}/${CONFIG.CHANNELS.VC_LIGA_SUBUH}`)
    );
  }

  row.addComponents(
    new ButtonBuilder()
      .setCustomId(VOICE_DM_TOGGLE_ID)
      .setLabel(isMuted ? "🔔 Aktifkan Notif" : "🔕 Matikan Notif")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export class VoiceNotifier {
  constructor(store) {
    this.store = store;
    this.triggerIds = new Set(CONFIG.VOICE_NOTIFY.TRIGGER_CHANNEL_IDS);
    this.displayIds = new Set(CONFIG.VOICE_NOTIFY.DISPLAY_CHANNEL_IDS);

    // Unified single session across all voice channels (persisted in store)
    this.session = null;
    this.pendingStartTimer = null;
    this.editTimer = null;
    this.isSending = false;
  }

  async restoreOnReady(client, guild) {
    const saved = this.store.getVoiceSession();
    if (!saved || !Array.isArray(saved.dmMessages) || saved.dmMessages.length === 0) return;

    const now = Date.now();
    const expired =
      saved.endedAt !== null && now - saved.endedAt >= CONFIG.VOICE_NOTIFY.SESSION_COOLDOWN_MS;
    if (expired) {
      this.store.setVoiceSession(null);
      return;
    }

    this.session = {
      startedAt: saved.startedAt,
      endedAt: saved.endedAt ?? null,
      dmMessages: saved.dmMessages.map((e) => ({
        userId: e.userId,
        dmChannelId: e.dmChannelId,
        messageId: e.messageId,
      })),
    };
    console.log(`[voice-dm] Memulihkan ${this.session.dmMessages.length} kartu DM live aktif.`);
    await this.flushLiveEdit(client, guild);
  }

  persistSession() {
    if (!this.session) {
      this.store.setVoiceSession(null);
      return;
    }
    this.store.setVoiceSession({
      startedAt: this.session.startedAt,
      endedAt: this.session.endedAt,
      dmMessages: this.session.dmMessages.map((e) => ({
        userId: e.userId,
        dmChannelId: e.dmChannelId,
        messageId: e.messageId,
      })),
    });
  }

  handleVoiceStateUpdate(oldState, newState) {
    const guild = newState.guild || oldState.guild;
    if (!guild || guild.id !== CONFIG.GUILD_ID) return;

    const member = newState.member || oldState.member;
    if (member?.user?.bot) return;

    const oldChId = oldState.channelId;
    const newChId = newState.channelId;
    if (oldChId === newChId) return;

    const relevant =
      (oldChId && this.displayIds.has(oldChId)) ||
      (newChId && this.displayIds.has(newChId));
    if (!relevant) return;

    this.onVoiceActivity(guild.client, guild).catch((err) => {
      console.error("[voice-dm] Error menangani voice state:", err.message);
    });
  }

  async onVoiceActivity(client, guild) {
    const occupied = await getOccupiedVoiceChannels(guild);
    const hasTriggerChannelOccupied = occupied.some((c) => this.triggerIds.has(c.channel.id));
    const totalHumans = occupied.reduce((sum, c) => sum + c.humans.length, 0);
    const now = Date.now();

    // Cancel pending 10s confirmation timer if nobody is left in trigger chat channels
    if (!hasTriggerChannelOccupied && this.pendingStartTimer) {
      clearTimeout(this.pendingStartTimer);
      this.pendingStartTimer = null;
    }

    // If a live/cooldown session exists, ONLY edit those existing DM cards (zero new DM spam!)
    if (this.session) {
      const withinCooldown =
        this.session.endedAt === null ||
        now - this.session.endedAt < CONFIG.VOICE_NOTIFY.SESSION_COOLDOWN_MS;

      if (withinCooldown) {
        if (totalHumans > 0) {
          this.session.endedAt = null;
        } else if (this.session.endedAt === null) {
          this.session.endedAt = now;
        }
        this.persistSession();
        this.scheduleLiveEdit(client, guild);
        return;
      }

      // Expired past cooldown -> reset so a brand-new session can be created
      if (this.editTimer) {
        clearTimeout(this.editTimer);
        this.editTimer = null;
      }
      this.session = null;
      this.persistSession();
    }

    // Start a fresh DM session ONLY when a chat voice channel (Nongkrong/Liga Subuh/Podcast) is occupied
    if (hasTriggerChannelOccupied && !this.pendingStartTimer && !this.isSending) {
      this.pendingStartTimer = setTimeout(() => {
        this.pendingStartTimer = null;
        this.startSessionAndNotify(client, guild).catch((err) => {
          console.error("[voice-dm] Gagal memulai sesi live DM:", err.message);
        });
      }, CONFIG.VOICE_NOTIFY.CONFIRM_DELAY_MS);
    }
  }

  async startSessionAndNotify(client, guild) {
    if (this.isSending) return;

    const occupied = await getOccupiedVoiceChannels(guild);
    const hasTriggerChannelOccupied = occupied.some((c) => this.triggerIds.has(c.channel.id));
    if (!hasTriggerChannelOccupied) return;

    this.isSending = true;
    this.session = {
      startedAt: Date.now(),
      endedAt: null,
      dmMessages: [],
    };

    const inVoiceIds = new Set();
    for (const { humans } of occupied) {
      for (const h of humans) inVoiceIds.add(h.id);
    }

    const allMembers = await getGuildMembersCached(guild);
    const recipients = [];
    for (const m of allMembers.values()) {
      if (!isActiveServerMember(m)) continue;
      if (inVoiceIds.has(m.id)) continue;
      if (this.store.isVoiceDmMuted(m.id)) continue;
      recipients.push(m);
    }

    let sentCount = 0;
    for (const recipient of recipients) {
      const liveOccupied = await getOccupiedVoiceChannels(guild);
      const payload = buildUnifiedVoiceInvitePayload(
        liveOccupied,
        this.store.isVoiceDmMuted(recipient.id)
      );
      try {
        const msg = await recipient.send(payload);
        this.session.dmMessages.push({
          userId: recipient.id,
          dmChannelId: msg.channelId,
          messageId: msg.id,
        });
        sentCount += 1;
      } catch (err) {
        if (err?.code !== 50007) {
          console.error(`[voice-dm] Gagal DM ke ${recipient.user.username}:`, err.message);
        }
      }
      if (CONFIG.VOICE_NOTIFY.SEND_SPACING_MS > 0) {
        await sleep(CONFIG.VOICE_NOTIFY.SEND_SPACING_MS);
      }
    }

    this.isSending = false;
    const finalOccupied = await getOccupiedVoiceChannels(guild);
    const finalTotal = finalOccupied.reduce((s, c) => s + c.humans.length, 0);
    if (finalTotal === 0) {
      this.session.endedAt = Date.now();
    }
    this.persistSession();

    const summary = finalOccupied.map((c) => `${c.channel.name}=${c.humans.length}`).join(", ");
    console.log(`[voice-dm] Kartu live terkirim ke ${sentCount}/${recipients.length} member (${summary || "kosong"}).`);

    // Sync all cards so everyone has the exact latest count even if someone joined mid-send
    this.scheduleLiveEdit(client, guild);
  }

  scheduleLiveEdit(client, guild) {
    if (!this.session || this.isSending) return;
    if (this.editTimer) clearTimeout(this.editTimer);
    this.editTimer = setTimeout(() => {
      this.editTimer = null;
      this.flushLiveEdit(client, guild).catch((err) => {
        console.error("[voice-dm] Gagal update live DM:", err.message);
      });
    }, CONFIG.VOICE_NOTIFY.EDIT_DEBOUNCE_MS);
  }

  async flushLiveEdit(client, guild) {
    if (!this.session || this.session.dmMessages.length === 0) return;

    const occupied = await getOccupiedVoiceChannels(guild);
    const totalHumans = occupied.reduce((s, c) => s + c.humans.length, 0);

    if (totalHumans === 0 && this.session.endedAt === null) {
      this.session.endedAt = Date.now();
      this.persistSession();
    } else if (totalHumans > 0 && this.session.endedAt !== null) {
      this.session.endedAt = null;
      this.persistSession();
    }

    let pruned = false;
    for (const entry of [...this.session.dmMessages]) {
      const payload = buildUnifiedVoiceInvitePayload(
        occupied,
        this.store.isVoiceDmMuted(entry.userId)
      );
      try {
        const dmChannel =
          client.channels.cache.get(entry.dmChannelId) ??
          (await client.channels.fetch(entry.dmChannelId));
        if (!dmChannel?.isTextBased()) continue;
        await dmChannel.messages.edit(entry.messageId, payload);
      } catch (err) {
        if (err?.code === 10008 || err?.code === 10003 || err?.code === 50007) {
          this.session.dmMessages = this.session.dmMessages.filter((e) => e !== entry);
          pruned = true;
        } else {
          console.error(`[voice-dm] Gagal edit DM user ${entry.userId}:`, err.message);
        }
      }
      if (CONFIG.VOICE_NOTIFY.EDIT_SPACING_MS > 0) {
        await sleep(CONFIG.VOICE_NOTIFY.EDIT_SPACING_MS);
      }
    }

    if (pruned) this.persistSession();

    const summary = occupied
      .map((c) => `${c.channel.name}: ${c.humans.map((h) => h.displayName).join(", ")}`)
      .join(" | ");
    console.log(`[voice-dm] Live update (${totalHumans} orang): ${summary || "semua kosong"}`);
  }

  cleanup() {
    if (this.pendingStartTimer) {
      clearTimeout(this.pendingStartTimer);
      this.pendingStartTimer = null;
    }
    if (this.editTimer) {
      clearTimeout(this.editTimer);
      this.editTimer = null;
    }
  }
}
