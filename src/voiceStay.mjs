import { GatewayOpcodes, Status } from "discord.js";
import { CONFIG } from "./config.mjs";

const REJOIN_DELAY_MS = 3_000;
const MIN_REJOIN_INTERVAL_MS = 15_000;

export class VoiceStayManager {
  constructor(store) {
    this.store = store;
    this.rejoinTimer = null;
    this.lastAttemptAt = 0;
  }

  getSettings() {
    const saved = this.store.getBotAfkVoice();
    if (!saved) {
      return {
        enabled: true,
        channelId: CONFIG.CHANNELS.VC_LIGA_SUBUH,
      };
    }
    return saved;
  }

  sendVoiceState(guild, channelId) {
    if (!guild?.shard) return false;
    if (typeof guild.shard.status === "number" && guild.shard.status !== Status.Ready) {
      return false;
    }
    guild.shard.send({
      op: GatewayOpcodes.VoiceStateUpdate,
      d: {
        guild_id: guild.id,
        channel_id: channelId,
        self_mute: Boolean(channelId),
        self_deaf: Boolean(channelId),
      },
    });
    return true;
  }

  ensureConnected(guild, force = false) {
    const { enabled, channelId } = this.getSettings();
    if (!enabled || !channelId) return false;

    const botId = guild.client?.user?.id;
    const currentChId = botId ? guild.voiceStates?.cache?.get(botId)?.channelId ?? null : null;
    if (!force && currentChId === channelId) return false;

    const now = Date.now();
    if (!force && now - this.lastAttemptAt < MIN_REJOIN_INTERVAL_MS) return false;
    this.lastAttemptAt = now;

    const ok = this.sendVoiceState(guild, channelId);
    if (ok) {
      const chName = guild.channels?.cache?.get(channelId)?.name || channelId;
      console.log(`[voice-afk] Server Studio standby AFK di ${chName}`);
    }
    return ok;
  }

  handleVoiceStateUpdate(oldState, newState) {
    const guild = newState.guild || oldState.guild;
    if (!guild || guild.id !== CONFIG.GUILD_ID) return;

    const botId = guild.client?.user?.id;
    const userId = newState.id || oldState.id;
    if (!botId || userId !== botId) return;

    const { enabled, channelId } = this.getSettings();
    if (!enabled || !channelId) return;

    if (newState.channelId === channelId) {
      if (this.rejoinTimer) {
        clearTimeout(this.rejoinTimer);
        this.rejoinTimer = null;
      }
      return;
    }

    // Bot was moved (e.g. to AFK channel) or disconnected -> smoothly return to target channel
    if (this.rejoinTimer) clearTimeout(this.rejoinTimer);
    this.rejoinTimer = setTimeout(() => {
      this.rejoinTimer = null;
      this.ensureConnected(guild);
    }, REJOIN_DELAY_MS);
  }

  setChannel(guild, channelId) {
    if (this.rejoinTimer) {
      clearTimeout(this.rejoinTimer);
      this.rejoinTimer = null;
    }
    this.store.setBotAfkVoice({ enabled: true, channelId });
    this.lastAttemptAt = Date.now();
    const ok = this.sendVoiceState(guild, channelId);
    if (ok) {
      const chName = guild.channels?.cache?.get(channelId)?.name || channelId;
      console.log(`[voice-afk] Target AFK diubah -> ${chName}`);
    }
    return ok;
  }

  disable(guild) {
    if (this.rejoinTimer) {
      clearTimeout(this.rejoinTimer);
      this.rejoinTimer = null;
    }
    this.store.setBotAfkVoice({ enabled: false, channelId: null });
    const ok = this.sendVoiceState(guild, null);
    if (ok) {
      console.log("[voice-afk] Mode AFK voice dimatikan, bot keluar dari voice.");
    }
    return ok;
  }

  cleanup() {
    if (this.rejoinTimer) {
      clearTimeout(this.rejoinTimer);
      this.rejoinTimer = null;
    }
  }
}
