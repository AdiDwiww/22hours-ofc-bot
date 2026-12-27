import { EmbedBuilder } from "discord.js";
import { CONFIG } from "./config.mjs";

const BULAN_ID = [
  "",
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

// Data bawaan 8 member aktif 22Hours Ofc (otomatis ter-seed ke progress.json saat bot start)
export const DEFAULT_BIRTHDAYS = {
  "1134536891304247316": { label: "Khacili", day: 16, month: 5, year: 2006 },
  "1294559496114409565": { label: "whoami", day: 15, month: 9, year: 2005 },
  "1346860492697768067": { label: "mpiiin", day: 14, month: 1, year: 2006 },
  "1393585614762410016": { label: "kiiyyyy", day: 1, month: 9, year: 2006 },
  "1429345775971995648": { label: "nyanyaa", day: 14, month: 7, year: 2006 },
  "1489999382224048312": { label: "orang lucu", day: 3, month: 4, year: 2005 },
  "1491845071690010788": { label: "rani aja lo", day: 10, month: 10, year: 2005 },
  "1566402436724162693": { label: "Achachuu", day: 17, month: 2, year: 2006 },
};

export function getWibDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
  return { year: map.year, month: map.month, day: map.day };
}

export function formatBirthdayId(b) {
  const monthName = BULAN_ID[b.month] || String(b.month);
  return b.year ? `${b.day} ${monthName} ${b.year}` : `${b.day} ${monthName}`;
}

export function getUpcomingBirthdayYear(day, month, now = new Date()) {
  const { year, month: curMonth, day: curDay } = getWibDateParts(now);
  const todayUtc = Date.UTC(year, curMonth - 1, curDay);
  const thisYearUtc = Date.UTC(year, month - 1, day);
  return thisYearUtc < todayUtc ? year + 1 : year;
}

export function daysUntilBirthday(day, month, now = new Date()) {
  const { year, month: curMonth, day: curDay } = getWibDateParts(now);
  const todayUtc = Date.UTC(year, curMonth - 1, curDay);
  const targetYear = getUpcomingBirthdayYear(day, month, now);
  const targetUtc = Date.UTC(targetYear, month - 1, day);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export function isValidCalendarDate(day, month, year = 2000) {
  if (!Number.isInteger(day) || !Number.isInteger(month)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const checkYear = Number.isInteger(year) ? year : 2000;
  const d = new Date(Date.UTC(checkYear, month - 1, day));
  return d.getUTCFullYear() === checkYear && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function seedDefaultBirthdays(store) {
  let added = 0;
  const birthdays = store.getBirthdaysMap();
  for (const [userId, info] of Object.entries(DEFAULT_BIRTHDAYS)) {
    if (!birthdays[userId]) {
      birthdays[userId] = {
        day: info.day,
        month: info.month,
        year: info.year,
        label: info.label,
        lastCelebratedYear: null,
      };
      added += 1;
    }
  }
  if (added > 0) {
    store.save();
    console.log(`[birthday] ${added} data ulang tahun bawaan dimuat.`);
  }
}

export function buildBirthdayCardEmbed(userId, displayName, avatarUrl, entry, currentYear) {
  const age = entry.year ? currentYear - entry.year : null;
  const title = age
    ? `🎂  Selamat Ulang Tahun ke-${age}, ${displayName}!`
    : `🎂  Selamat Ulang Tahun, ${displayName}!`;

  const wish = age
    ? [
        `Semoga di usia yang ke-**${age}** ini selalu diberi kesehatan, kelancaran di setiap langkah, rezeki yang berkah, dan hal-hal baik yang terus menghampiri.`,
        "",
        `Terima kasih sudah jadi bagian dari keluarga kecil **22Hours Ofc** — yuk ramaikan ucapan buat <@${userId}>! ✨`,
      ].join("\n")
    : [
        "Semoga selalu diberi kesehatan, kelancaran di setiap langkah, rezeki yang berkah, dan hal-hal baik yang terus menghampiri.",
        "",
        `Terima kasih sudah jadi bagian dari keluarga kecil **22Hours Ofc** — yuk ramaikan ucapan buat <@${userId}>! ✨`,
      ].join("\n");

  const embed = new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({
      name: "22HOURS OFC  •  HAPPY BIRTHDAY",
      iconURL: CONFIG.ICON_URL,
    })
    .setTitle(title)
    .setDescription(wish)
    .addFields({
      name: "📅 Tanggal Lahir",
      value: formatBirthdayId(entry),
      inline: true,
    });

  if (age) {
    embed.addFields({
      name: "🎈 Usia Baru",
      value: `**${age} tahun**`,
      inline: true,
    });
  }

  if (avatarUrl) {
    embed.setThumbnail(avatarUrl);
  }

  embed
    .setFooter({
      text: "22Hours Ofc  •  Birthday Celebration",
      iconURL: CONFIG.ICON_URL,
    })
    .setTimestamp();

  return embed;
}

export function buildBirthdayListEmbed(guild, store, now = new Date()) {
  const { year: curYear } = getWibDateParts(now);
  const birthdays = store.getBirthdaysMap();

  const rows = Object.entries(birthdays).map(([userId, entry]) => {
    const days = daysUntilBirthday(entry.day, entry.month, now);
    const member = guild?.members?.cache?.get(userId);
    const name = member?.displayName || entry.label || userId;
    const nextAge = entry.year
      ? curYear + (days === 0 ? 0 : Date.UTC(curYear, entry.month - 1, entry.day) < Date.UTC(curYear, getWibDateParts(now).month - 1, getWibDateParts(now).day) ? 1 : 0) - entry.year
      : null;
    return { userId, name, entry, days, nextAge };
  });

  rows.sort((a, b) => a.days - b.days);

  const lines = rows.map((r) => {
    const countdown = r.days === 0 ? "**Hari ini! 🎂**" : `${r.days} hari lagi`;
    const ageStr = r.nextAge ? ` → ${r.nextAge} thn` : "";
    return `• **${r.name}** (<@${r.userId}>) — ${formatBirthdayId(r.entry)}${ageStr} *(${countdown})*`;
  });

  return new EmbedBuilder()
    .setColor(CONFIG.COLORS.GOLD)
    .setAuthor({ name: "22HOURS OFC  •  DAFTAR ULANG TAHUN", iconURL: CONFIG.ICON_URL })
    .setTitle("🎂  Kalender Ulang Tahun Member")
    .setDescription(lines.length ? lines.join("\n") : "Belum ada data ulang tahun tersimpan.")
    .setFooter({
      text: "Ucapan otomatis dikirim jam 00:00 WIB di ☕┃lounge  •  Khusus Founder",
      iconURL: CONFIG.ICON_URL,
    });
}

export async function checkAndCelebrateBirthdays(guild, store, now = new Date()) {
  const { year, month, day } = getWibDateParts(now);
  const birthdays = store.getBirthdaysMap();
  const celebrated = [];

  for (const [userId, entry] of Object.entries(birthdays)) {
    if (entry.month !== month || entry.day !== day) continue;
    if (entry.lastCelebratedYear === year) continue;

    // Mark celebrated & persist FIRST so restarts never double-post
    entry.lastCelebratedYear = year;
    store.save();

    const member =
      guild.members.cache.get(userId) ??
      (await guild.members.fetch(userId).catch(() => null));
    const displayName = member?.displayName || entry.label || "Member";
    const avatarUrl = member?.displayAvatarURL?.({ size: 256 }) || CONFIG.ICON_URL;

    const embed = buildBirthdayCardEmbed(userId, displayName, avatarUrl, entry, year);
    const lounge = guild.channels.cache.get(CONFIG.CHANNELS.LOUNGE);
    const logs = guild.channels.cache.get(CONFIG.CHANNELS.SERVER_LOGS);

    if (lounge?.isTextBased()) {
      const msg = await lounge
        .send({
          content: `🎉 Selamat ulang tahun <@${userId}>! @everyone yuk ucapin!`,
          allowedMentions: { parse: ["everyone", "users"] },
          embeds: [embed],
        })
        .catch((err) => {
          console.error(`[birthday] Gagal kirim ucapan untuk ${userId}:`, err.message);
          return null;
        });

      if (msg) {
        await msg.react("🎂").catch(() => {});
        await msg.react("🎉").catch(() => {});
        await msg.react("✨").catch(() => {});
      }
    }

    if (logs?.isTextBased()) {
      await logs
        .send(`🎂 **Ulang Tahun:** Ucapan otomatis terkirim untuk <@${userId}> (${formatBirthdayId(entry)}).`)
        .catch(() => {});
    }

    celebrated.push(userId);
  }

  return celebrated;
}
