import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const DATA_FILE = path.join(DATA_DIR, "progress.json");

export function loadEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1).trim();
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

export function getWibDateString(date = new Date()) {
  // Format YYYY-MM-DD in Asia/Jakarta (WIB, UTC+7)
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function getPreviousDateString(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() - 1);
  return utc.toISOString().slice(0, 10);
}

export class ProgressStore {
  constructor() {
    this.data = {
      users: {},
      birthdays: {},
      voiceSession: null,
      botAfkVoice: null,
      lastDailyReportDate: null,
      lastStreakReminderDate: null,
    };
    this.load();
  }

  load() {
    if (!fs.existsSync(DATA_FILE)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      if (parsed && typeof parsed === "object") {
        this.data = {
          users: parsed.users && typeof parsed.users === "object" ? parsed.users : {},
          birthdays: parsed.birthdays && typeof parsed.birthdays === "object" ? parsed.birthdays : {},
          voiceSession: parsed.voiceSession && typeof parsed.voiceSession === "object" ? parsed.voiceSession : null,
          botAfkVoice: parsed.botAfkVoice && typeof parsed.botAfkVoice === "object" ? parsed.botAfkVoice : null,
          lastDailyReportDate: typeof parsed.lastDailyReportDate === "string" ? parsed.lastDailyReportDate : null,
          lastStreakReminderDate: typeof parsed.lastStreakReminderDate === "string" ? parsed.lastStreakReminderDate : null,
        };
      }
    } catch (err) {
      console.error("[storage] Gagal membaca progress.json, membuat baru:", err.message);
    }
  }

  save() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmpFile, DATA_FILE);
  }

  getUser(userId) {
    if (!this.data.users[userId]) {
      this.data.users[userId] = {
        xp: 0,
        messagesCount: 0,
        totalVoiceMinutes: 0,
        voiceMinutesBuffer: 0,
        todayVoiceDate: null,
        todayVoiceMinutes: 0,
        voiceStreak: 0,
        bestVoiceStreak: 0,
        lastStreakDate: null,
        lastChatXpAt: 0,
        modWaitlistNotified: false,
        voiceDmMuted: false,
      };
    }
    if (typeof this.data.users[userId].voiceDmMuted !== "boolean") {
      this.data.users[userId].voiceDmMuted = false;
    }
    return this.data.users[userId];
  }

  isVoiceDmMuted(userId) {
    return Boolean(this.getUser(userId).voiceDmMuted);
  }

  toggleVoiceDm(userId) {
    const u = this.getUser(userId);
    u.voiceDmMuted = !u.voiceDmMuted;
    this.save();
    return u.voiceDmMuted;
  }

  getEffectiveStreak(userId, now = new Date()) {
    const user = this.getUser(userId);
    if (!user.lastStreakDate || user.voiceStreak <= 0) return 0;
    const today = getWibDateString(now);
    const yesterday = getPreviousDateString(today);
    if (user.lastStreakDate === today || user.lastStreakDate === yesterday) {
      return user.voiceStreak;
    }
    return 0;
  }

  getBirthdaysMap() {
    if (!this.data.birthdays || typeof this.data.birthdays !== "object") {
      this.data.birthdays = {};
    }
    return this.data.birthdays;
  }

  setBirthday(userId, { day, month, year = null, label = null }) {
    const map = this.getBirthdaysMap();
    const prev = map[userId];
    map[userId] = {
      day,
      month,
      year,
      label: label ?? prev?.label ?? null,
      lastCelebratedYear: prev?.lastCelebratedYear ?? null,
    };
    this.save();
    return map[userId];
  }

  removeBirthday(userId) {
    const map = this.getBirthdaysMap();
    if (!(userId in map)) return false;
    delete map[userId];
    this.save();
    return true;
  }

  getVoiceSession() {
    return this.data.voiceSession ?? null;
  }

  setVoiceSession(session) {
    this.data.voiceSession = session;
    this.save();
  }

  getBotAfkVoice() {
    return this.data.botAfkVoice ?? null;
  }

  setBotAfkVoice(config) {
    this.data.botAfkVoice = config;
    this.save();
  }

  getLastDailyReportDate() {
    return this.data.lastDailyReportDate ?? null;
  }

  setLastDailyReportDate(dateStr) {
    this.data.lastDailyReportDate = dateStr;
    this.save();
  }

  getLastStreakReminderDate() {
    return this.data.lastStreakReminderDate ?? null;
  }

  setLastStreakReminderDate(dateStr) {
    this.data.lastStreakReminderDate = dateStr;
    this.save();
  }

  getAllUsers() {
    return Object.entries(this.data.users).map(([userId, stats]) => ({
      userId,
      ...stats,
      effectiveStreak: this.getEffectiveStreak(userId),
    }));
  }
}
