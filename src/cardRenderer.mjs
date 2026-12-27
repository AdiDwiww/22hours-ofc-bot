import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import { CONFIG } from "./config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

let wasmReadyPromise = null;
let cachedFontBuffers = null;
const avatarCache = new Map(); // url -> { dataUri, expiresAt }

const ROLE_STYLES = {
  FOUNDER: { label: "Founder", hex: "#D4AF37", bg: "rgba(212,175,55,0.16)", border: "rgba(212,175,55,0.45)" },
  ADMIN: { label: "Admin", hex: "#C98A6B", bg: "rgba(201,138,107,0.16)", border: "rgba(201,138,107,0.45)" },
  MODERATOR: { label: "Moderator", hex: "#6C8EAD", bg: "rgba(108,142,173,0.18)", border: "rgba(108,142,173,0.48)" },
  INNER_CIRCLE: { label: "Inner Circle", hex: "#81B29A", bg: "rgba(129,178,154,0.16)", border: "rgba(129,178,154,0.45)" },
  MEMBER: { label: "Member", hex: "#A8B2C1", bg: "rgba(168,178,193,0.14)", border: "rgba(168,178,193,0.36)" },
};

async function ensureRendererReady() {
  if (!wasmReadyPromise) {
    wasmReadyPromise = (async () => {
      const wasmPath = path.join(ROOT_DIR, "node_modules", "@resvg", "resvg-wasm", "index_bg.wasm");
      const wasmBuf = fs.readFileSync(wasmPath);
      await initWasm(wasmBuf);

      const fontDir = path.join(ROOT_DIR, "node_modules", "@expo-google-fonts", "plus-jakarta-sans");
      const fontRelPaths = [
        ["400Regular", "PlusJakartaSans_400Regular.ttf"],
        ["500Medium", "PlusJakartaSans_500Medium.ttf"],
        ["600SemiBold", "PlusJakartaSans_600SemiBold.ttf"],
        ["700Bold", "PlusJakartaSans_700Bold.ttf"],
        ["800ExtraBold", "PlusJakartaSans_800ExtraBold.ttf"],
      ];
      cachedFontBuffers = fontRelPaths.map(([dir, file]) =>
        new Uint8Array(fs.readFileSync(path.join(fontDir, dir, file)))
      );
    })();
  }
  await wasmReadyPromise;
}

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cleanText(str, maxLen = 22) {
  // Strip emoji / astral symbols that Latin TTF fonts cannot render cleanly
  const cleaned = String(str ?? "")
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = cleaned || "Member";
  if (base.length <= maxLen) return base;
  return `${base.slice(0, maxLen - 1).trimEnd()}…`;
}

function initialsOf(name) {
  const clean = cleanText(name, 20);
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

async function fetchImageDataUri(url) {
  if (!url) return null;
  const now = Date.now();
  const cached = avatarCache.get(url);
  if (cached && cached.expiresAt > now) return cached.dataUri;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/png";
    // resvg natively supports png/jpeg/gif; skip webp if encountered
    if (contentType.includes("webp")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const dataUri = `data:${contentType.split(";")[0]};base64,${buf.toString("base64")}`;
    avatarCache.set(url, { dataUri, expiresAt: now + 10 * 60_000 });
    return dataUri;
  } catch {
    return null;
  }
}

function renderAvatarSvg(clipId, cx, cy, r, dataUri, name, ringColor) {
  const d = r * 2;
  const x = cx - r;
  const y = cy - r;
  if (dataUri) {
    return `
      <defs><clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath></defs>
      <circle cx="${cx}" cy="${cy}" r="${r + 2.5}" fill="none" stroke="${ringColor}" stroke-width="2" opacity="0.85"/>
      <image href="${dataUri}" x="${x}" y="${y}" width="${d}" height="${d}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>
    `;
  }
  const init = escapeXml(initialsOf(name));
  const fontSize = Math.round(r * 0.72);
  return `
    <circle cx="${cx}" cy="${cy}" r="${r + 2.5}" fill="none" stroke="${ringColor}" stroke-width="2" opacity="0.8"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1C2130"/>
    <text x="${cx}" y="${cy + fontSize * 0.36}" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="700" font-size="${fontSize}" fill="${ringColor}">${init}</text>
  `;
}

// Crisp inline SVG icons (zero emoji boxes!)
function iconFlame(x, y, size = 16, color = "#F59E0B") {
  return `<g transform="translate(${x},${y}) scale(${size / 24})">
    <path d="M12 2c.6 3.5-1.4 5.5-2.8 7.1-1.3 1.5-2.2 2.9-2.2 4.9a5 5 0 0 0 10 0c0-3.2-2.2-5.6-3.1-6.5-.2 1.4-1 2.2-1.8 2.6.8-2.3.9-5.3-.1-8.1z" fill="${color}"/>
    <path d="M12 19a2.5 2.5 0 0 1-2.5-2.5c0-1.3.9-2.2 1.7-3 .5 1.1 1.4 1.7 2.2 2 .6.3 1.1.9 1.1 1.6A2.5 2.5 0 0 1 12 19z" fill="#FEF3C7" opacity="0.85"/>
  </g>`;
}

function iconMic(x, y, size = 16, color = "#81B29A") {
  return `<g transform="translate(${x},${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <rect x="9" y="2" width="6" height="12" rx="3" fill="${color}" fill-opacity="0.22"/>
    <path d="M5 10a7 7 0 0 0 14 0"/>
    <line x1="12" y1="17" x2="12" y2="21"/>
    <line x1="9" y1="21" x2="15" y2="21"/>
  </g>`;
}

function iconShield(x, y, size = 16, color = "#6C8EAD") {
  return `<g transform="translate(${x},${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3l7 3v5c0 4.6-3 8.5-7 10-4-1.5-7-5.4-7-10V6l7-3z" fill="${color}" fill-opacity="0.2"/>
    <path d="M9.5 12l1.8 1.8 3.5-3.6"/>
  </g>`;
}

function iconCrown(x, y, size = 16, color = "#D4AF37") {
  return `<g transform="translate(${x},${y}) scale(${size / 24})">
    <path d="M3 17l1.5-9.5L9.5 12 12 5l2.5 7 5-4.5L21 17H3z" fill="${color}"/>
    <rect x="4" y="18.5" width="16" height="2" rx="1" fill="${color}" opacity="0.85"/>
  </g>`;
}

function iconCalendar(x, y, size = 14, color = "#D4AF37") {
  return `<g transform="translate(${x},${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="5" width="18" height="16" rx="3"/>
    <line x1="16" y1="3" x2="16" y2="7"/>
    <line x1="8" y1="3" x2="8" y2="7"/>
    <line x1="3" y1="10" x2="21" y2="10"/>
  </g>`;
}

function iconChat(x, y, size = 15, color = "#A8B2C1") {
  return `<g transform="translate(${x},${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M21 12a8 8 0 0 1-8 8H6l-3 2 1-4a8 8 0 1 1 17-6z" fill="${color}" fill-opacity="0.16"/>
  </g>`;
}

function formatCompactVoice(totalMinutes) {
  if (totalMinutes < 60) return `${totalMinutes} mnt`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h}j ${m}m` : `${h} jam`;
}

function estimatePillWidth(text, fontSize = 11, padX = 10) {
  return Math.round(text.length * fontSize * 0.58 + padX * 2);
}

function renderRolePill(x, y, roleKey) {
  const st = ROLE_STYLES[roleKey] || ROLE_STYLES.MEMBER;
  const w = estimatePillWidth(st.label, 11, 9);
  const h = 21;
  return {
    width: w,
    svg: `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10.5" fill="${st.bg}" stroke="${st.border}" stroke-width="1"/>
      <text x="${x + w / 2}" y="${y + 14.5}" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="700" font-size="10.5" fill="${st.hex}">${escapeXml(st.label)}</text>
    `,
  };
}

function renderProgressBar(x, y, w, h, current, target, gradId) {
  const ratio = Math.max(0, Math.min(1, target > 0 ? current / target : 1));
  const fillW = ratio > 0 ? Math.max(h, Math.round(w * ratio)) : 0;
  const rx = h / 2;
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="#1E2332"/>
    ${fillW > 0 ? `<rect x="${x}" y="${y}" width="${fillW}" height="${h}" rx="${rx}" fill="url(#${gradId})"/>` : ""}
  `;
}

function svgToPngBuffer(svgString, targetWidth) {
  const resvg = new Resvg(svgString, {
    fitTo: { mode: "width", value: targetWidth },
    font: {
      fontBuffers: cachedFontBuffers,
      defaultFontFamily: "Plus Jakarta Sans",
    },
  });
  const rendered = resvg.render();
  const png = Buffer.from(rendered.asPng());
  rendered.free();
  return png;
}

/**
 * Render the Daily Leaderboard & All-Member Progress Board as a luxury high-res PNG.
 */
export async function renderDailyRecapPng({
  dateLabel,
  rows,
  modCount,
  maxModQuota,
  formatVoiceDuration,
}) {
  await ensureRendererReady();

  // Fetch server icon + member avatars concurrently (png format for resvg compatibility)
  const serverIconUri = await fetchImageDataUri(CONFIG.ICON_URL);
  const avatarUris = await Promise.all(
    rows.map((r) => fetchImageDataUri(r.avatarUrl))
  );

  const W = 1080;
  const rowH = 74;
  const rowGap = 10;
  const rosterStartY = 472;
  const rosterHeight = Math.max(1, rows.length) * rowH + Math.max(0, rows.length - 1) * rowGap;
  const footerY = rosterStartY + rosterHeight + 34;
  const H = footerY + 46;

  // Compute highlights
  const bestStreakRow = [...rows].sort((a, b) => b.streak - a.streak || b.bestStreak - a.bestStreak)[0];
  const activeStreaksCount = rows.filter((r) => r.streak > 0).length;
  const topVoiceRow = [...rows].sort((a, b) => b.totalVoiceMinutes - a.totalVoiceMinutes)[0];
  const totalCommunityVoice = rows.reduce((sum, r) => sum + r.totalVoiceMinutes, 0);

  // Date pill width calculation
  const dateText = escapeXml(dateLabel);
  const datePartW = Math.round(dateLabel.length * 7.2);
  const datePillW = Math.max(280, datePartW + 138);
  const datePillX = W - 40 - datePillW;
  const dateSepX = datePillX + datePillW - 88;

  // Build Top 3 Podium cards
  const podiumAccents = [
    { rank: "01", accent: "#D4AF37", soft: "rgba(212,175,55,0.16)", border: "rgba(212,175,55,0.42)", text: "#F5DC84" },
    { rank: "02", accent: "#CBD5E1", soft: "rgba(203,213,225,0.12)", border: "rgba(203,213,225,0.34)", text: "#E2E8F0" },
    { rank: "03", accent: "#C98A6B", soft: "rgba(201,138,107,0.14)", border: "rgba(201,138,107,0.38)", text: "#E6B59C" },
  ];

  let podiumSvg = "";
  for (let i = 0; i < 3; i++) {
    const r = rows[i];
    const px = 40 + i * 340;
    const py = 248;
    const pw = 320;
    const ph = 164;
    const pa = podiumAccents[i];

    if (!r) {
      podiumSvg += `
        <rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="18" fill="#131620" stroke="#222736" stroke-width="1"/>
        <text x="${px + pw / 2}" y="${py + 88}" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="600" font-size="14" fill="#475569">Slot #${i + 1} kosong</text>
      `;
      continue;
    }

    const name = escapeXml(cleanText(r.displayName, 15));
    const pill = renderRolePill(px + 94, py + 58, r.roleKey);
    const avSvg = renderAvatarSvg(`pod_av_${i}`, px + 50, py + 56, 28, avatarUris[i], r.displayName, pa.accent);

    podiumSvg += `
      <g>
        <rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="18" fill="#141822" stroke="${pa.border}" stroke-width="1.2"/>
        <rect x="${px + 24}" y="${py}" width="${pw - 48}" height="3" rx="1.5" fill="${pa.accent}" opacity="0.9"/>
        ${avSvg}
        <!-- Rank pill top-right -->
        <rect x="${px + pw - 56}" y="${py + 16}" width="40" height="24" rx="12" fill="${pa.soft}" stroke="${pa.border}" stroke-width="1"/>
        <text x="${px + pw - 36}" y="${py + 32}" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="800" font-size="12" fill="${pa.text}">${pa.rank}</text>
        ${i === 0 ? iconCrown(px + pw - 80, py + 20, 16, "#D4AF37") : ""}
        <!-- Name & Role -->
        <text x="${px + 94}" y="${py + 47}" font-family="Plus Jakarta Sans" font-weight="700" font-size="17" fill="#F8FAFC">${name}</text>
        ${pill.svg}
        <!-- Divider -->
        <line x1="${px + 18}" y1="${py + 102}" x2="${px + pw - 18}" y2="${py + 102}" stroke="#232838" stroke-width="1"/>
        <!-- Bottom 3 stats -->
        <text x="${px + 20}" y="${py + 123}" font-family="Plus Jakarta Sans" font-weight="600" font-size="10.5" fill="#7C879B" letter-spacing="0.8">TOTAL XP</text>
        <text x="${px + 20}" y="${py + 145}" font-family="Plus Jakarta Sans" font-weight="800" font-size="15.5" fill="${pa.text}">${r.xp.toLocaleString("id-ID")} XP</text>

        <text x="${px + 124}" y="${py + 123}" font-family="Plus Jakarta Sans" font-weight="600" font-size="10.5" fill="#7C879B" letter-spacing="0.8">STREAK</text>
        ${iconFlame(px + 122, py + 130, 15, r.streak > 0 ? "#F59E0B" : "#475569")}
        <text x="${px + 141}" y="${py + 145}" font-family="Plus Jakarta Sans" font-weight="700" font-size="14.5" fill="#F1F5F9">${r.streak} hari</text>

        <text x="${px + 224}" y="${py + 123}" font-family="Plus Jakarta Sans" font-weight="600" font-size="10.5" fill="#7C879B" letter-spacing="0.8">VOICE</text>
        <text x="${px + 224}" y="${py + 145}" font-family="Plus Jakarta Sans" font-weight="700" font-size="14.5" fill="#CBD5E1">${escapeXml(formatCompactVoice(r.totalVoiceMinutes))}</text>
      </g>
    `;
  }

  // Build Full Roster Progress Rows
  let rowsSvg = "";
  rows.forEach((r, idx) => {
    const ry = rosterStartY + idx * (rowH + rowGap);
    const rx = 40;
    const rw = 1000;
    const st = ROLE_STYLES[r.roleKey] || ROLE_STYLES.MEMBER;

    const rankBadgeColor =
      idx === 0 ? "#D4AF37" : idx === 1 ? "#CBD5E1" : idx === 2 ? "#C98A6B" : "#94A3B8";
    const rankBadgeBg =
      idx === 0
        ? "rgba(212,175,55,0.16)"
        : idx === 1
          ? "rgba(203,213,225,0.12)"
          : idx === 2
            ? "rgba(201,138,107,0.14)"
            : "#1B202E";
    const rankLabel = idx < 3 ? `0${idx + 1}` : `#${idx + 1}`;

    const name = escapeXml(cleanText(r.displayName, 16));
    const avSvg = renderAvatarSvg(`row_av_${idx}`, rx + 88, ry + 37, 20, avatarUris[idx], r.displayName, st.hex);
    const rolePill = renderRolePill(rx + 124, ry + 41, r.roleKey);
    const voiceStr = escapeXml(formatVoiceDuration(r.totalVoiceMinutes));

    // XP & Streak bar modules depending on tier
    let xpModule = "";
    let streakModule = "";

    if (r.roleKey === "MEMBER" || r.roleKey === "INNER_CIRCLE") {
      const isInner = r.roleKey === "INNER_CIRCLE";
      const xpTarget = isInner ? CONFIG.PROGRESSION.MODERATOR.XP : CONFIG.PROGRESSION.INNER_CIRCLE.XP;
      const stTarget = isInner ? CONFIG.PROGRESSION.MODERATOR.STREAK : CONFIG.PROGRESSION.INNER_CIRCLE.STREAK;
      const targetTier = isInner ? "Mod" : "Inner";
      const streakGrad = isInner ? "gradBlue" : "gradSage";
      const streakTextColor = isInner ? "#8FB8DF" : "#97D4B6";

      xpModule = `
        <text x="${rx + 364}" y="${ry + 27}" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="0.7">XP → ${targetTier.toUpperCase()}</text>
        <text x="${rx + 654}" y="${ry + 27}" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="12.5" fill="#F3D97E">${r.xp.toLocaleString("id-ID")} <tspan fill="#64748B" font-weight="600">/ ${xpTarget.toLocaleString("id-ID")}</tspan></text>
        ${renderProgressBar(rx + 364, ry + 39, 290, 10, r.xp, xpTarget, "gradGold")}
      `;

      streakModule = `
        ${iconFlame(rx + 686, ry + 14, 15, r.streak > 0 ? "#F59E0B" : "#475569")}
        <text x="${rx + 705}" y="${ry + 27}" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="0.7">VOICE STREAK</text>
        <text x="${rx + 976}" y="${ry + 27}" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="12.5" fill="${streakTextColor}">${r.streak} <tspan fill="#64748B" font-weight="600">/ ${stTarget} hari</tspan></text>
        ${renderProgressBar(rx + 688, ry + 39, 288, 10, r.streak, stTarget, streakGrad)}
      `;
    } else {
      const topLabel = r.roleKey === "FOUNDER" ? "Puncak Hierarki" : r.roleKey === "MODERATOR" ? "Moderator Aktif" : "Pengelola Server";
      xpModule = `
        <text x="${rx + 364}" y="${ry + 27}" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="0.7">LEVEL &amp; XP</text>
        <text x="${rx + 654}" y="${ry + 27}" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="12.5" fill="${st.hex}">Lv. ${r.level} · ${r.xp.toLocaleString("id-ID")} XP</text>
        <rect x="${rx + 364}" y="${ry + 39}" width="290" height="10" rx="5" fill="${st.bg}" stroke="${st.border}" stroke-width="1"/>
        <text x="${rx + 509}" y="${ry + 62}" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="600" font-size="10" fill="${st.hex}" opacity="0.85">${topLabel}</text>
      `;

      streakModule = `
        ${iconFlame(rx + 686, ry + 14, 15, r.streak > 0 ? "#F59E0B" : "#475569")}
        <text x="${rx + 705}" y="${ry + 27}" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="0.7">VOICE STREAK</text>
        <text x="${rx + 976}" y="${ry + 27}" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="12.5" fill="#F8FAFC">${r.streak} hari <tspan fill="#64748B" font-weight="600">(rekor ${r.bestStreak})</tspan></text>
        ${renderProgressBar(rx + 688, ry + 39, 288, 10, Math.min(r.streak, 25), 25, "gradGold")}
      `;
    }

    rowsSvg += `
      <g>
        <rect x="${rx}" y="${ry}" width="${rw}" height="${rowH}" rx="15" fill="#131722" stroke="#222838" stroke-width="1"/>
        <rect x="${rx}" y="${ry + 16}" width="3.5" height="${rowH - 32}" rx="2" fill="${st.hex}" opacity="0.85"/>
        <!-- Rank -->
        <rect x="${rx + 18}" y="${ry + 23}" width="38" height="28" rx="9" fill="${rankBadgeBg}"/>
        <text x="${rx + 37}" y="${ry + 41.5}" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="800" font-size="12.5" fill="${rankBadgeColor}">${rankLabel}</text>
        <!-- Avatar -->
        ${avSvg}
        <!-- Name, Role Pill, Voice -->
        <text x="${rx + 124}" y="${ry + 31}" font-family="Plus Jakarta Sans" font-weight="700" font-size="15.5" fill="#F8FAFC">${name}</text>
        ${rolePill.svg}
        ${iconMic(rx + 124 + rolePill.width + 10, ry + 44, 14, "#64748B")}
        <text x="${rx + 124 + rolePill.width + 27}" y="${ry + 55.5}" font-family="Plus Jakarta Sans" font-weight="600" font-size="11.5" fill="#94A3B8">${voiceStr}</text>
        <!-- Progress Modules -->
        ${xpModule}
        ${streakModule}
      </g>
    `;
  });

  // Moderator 3-slot visual indicator bars
  let modSlotBars = "";
  for (let s = 0; s < maxModQuota; s++) {
    const filled = s < modCount;
    modSlotBars += `<rect x="${794 + s * 74}" y="200" width="66" height="7" rx="3.5" fill="${filled ? "url(#gradBlue)" : "#242B3D"}"/>`;
  }

  const topStreakVal =
    bestStreakRow && bestStreakRow.streak > 0
      ? `${cleanText(bestStreakRow.displayName, 12)} · ${bestStreakRow.streak} hari`
      : "Belum ada streak";
  const topVoiceVal =
    topVoiceRow && topVoiceRow.totalVoiceMinutes > 0
      ? `${cleanText(topVoiceRow.displayName, 11)} · ${formatVoiceDuration(topVoiceRow.totalVoiceMinutes)}`
      : "Belum tercatat";

  const svg = `
  <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0E1118"/>
        <stop offset="55%" stop-color="#0A0C12"/>
        <stop offset="100%" stop-color="#0D1119"/>
      </linearGradient>
      <radialGradient id="goldGlow" cx="12%" cy="8%" r="48%">
        <stop offset="0%" stop-color="#D4AF37" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#D4AF37" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="blueGlow" cx="90%" cy="92%" r="45%">
        <stop offset="0%" stop-color="#6C8EAD" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#6C8EAD" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="topAccent" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#D4AF37"/>
        <stop offset="50%" stop-color="#F5DC84"/>
        <stop offset="100%" stop-color="#81B29A"/>
      </linearGradient>
      <linearGradient id="gradGold" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#B99024"/>
        <stop offset="100%" stop-color="#F5DC84"/>
      </linearGradient>
      <linearGradient id="gradSage" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#5B9177"/>
        <stop offset="100%" stop-color="#9BE2BE"/>
      </linearGradient>
      <linearGradient id="gradBlue" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#4F7394"/>
        <stop offset="100%" stop-color="#8FC0EA"/>
      </linearGradient>
      <clipPath id="outerClip"><rect x="0" y="0" width="${W}" height="${H}" rx="28"/></clipPath>
    </defs>

    <g clip-path="url(#outerClip)">
      <rect width="${W}" height="${H}" fill="url(#bgGrad)"/>
      <rect width="${W}" height="${H}" fill="url(#goldGlow)"/>
      <rect width="${W}" height="${H}" fill="url(#blueGlow)"/>
      <rect x="0" y="0" width="${W}" height="4" fill="url(#topAccent)"/>

      <!-- Header -->
      ${renderAvatarSvg("srv_icon", 69, 74, 28, serverIconUri, "22", "#D4AF37")}
      <text x="116" y="54" font-family="Plus Jakarta Sans" font-weight="700" font-size="11.5" fill="#D4AF37" letter-spacing="2.4">22HOURS OFC  •  DAILY RECAP</text>
      <text x="116" y="84" font-family="Plus Jakarta Sans" font-weight="800" font-size="27" fill="#F8FAFC">Daily Leaderboard &amp; Progress</text>
      <text x="116" y="105" font-family="Plus Jakarta Sans" font-weight="500" font-size="13" fill="#8B95A7">Rekap peringkat, streak voice, dan progres seluruh member per 00:00 WIB</text>

      <!-- Date Pill -->
      <rect x="${datePillX}" y="52" width="${datePillW}" height="42" rx="21" fill="#151924" stroke="#283044" stroke-width="1"/>
      ${iconCalendar(datePillX + 16, 65, 15, "#D4AF37")}
      <text x="${datePillX + 38}" y="77.5" font-family="Plus Jakarta Sans" font-weight="600" font-size="13" fill="#E2E8F0">${dateText}</text>
      <line x1="${dateSepX}" y1="62" x2="${dateSepX}" y2="84" stroke="#2B3347" stroke-width="1"/>
      <text x="${datePillX + datePillW - 16}" y="77.5" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="12" fill="#D4AF37">00:00 WIB</text>

      <!-- KPI Strip (3 cards) -->
      <!-- KPI 1: Streak -->
      <rect x="40" y="138" width="320" height="86" rx="16" fill="#141822" stroke="#232939" stroke-width="1"/>
      <circle cx="76" cy="181" r="20" fill="rgba(245,158,11,0.12)" stroke="rgba(245,158,11,0.32)" stroke-width="1"/>
      ${iconFlame(66, 171, 20, "#F59E0B")}
      <text x="110" y="163" font-family="Plus Jakarta Sans" font-weight="700" font-size="10.5" fill="#8B95A7" letter-spacing="1.2">STREAK TERTINGGI</text>
      <text x="110" y="187" font-family="Plus Jakarta Sans" font-weight="700" font-size="16" fill="#F8FAFC">${escapeXml(topStreakVal)}</text>
      <text x="110" y="207" font-family="Plus Jakarta Sans" font-weight="500" font-size="12" fill="#7C879B">${activeStreaksCount} dari ${rows.length} member aktif streak</text>

      <!-- KPI 2: Voice -->
      <rect x="380" y="138" width="320" height="86" rx="16" fill="#141822" stroke="#232939" stroke-width="1"/>
      <circle cx="416" cy="181" r="20" fill="rgba(129,178,154,0.13)" stroke="rgba(129,178,154,0.34)" stroke-width="1"/>
      ${iconMic(406, 171, 20, "#81B29A")}
      <text x="450" y="163" font-family="Plus Jakarta Sans" font-weight="700" font-size="10.5" fill="#8B95A7" letter-spacing="1.2">VOICE TERLAMA</text>
      <text x="450" y="187" font-family="Plus Jakarta Sans" font-weight="700" font-size="16" fill="#F8FAFC">${escapeXml(topVoiceVal)}</text>
      <text x="450" y="207" font-family="Plus Jakarta Sans" font-weight="500" font-size="12" fill="#7C879B">Total komunitas: ${escapeXml(formatVoiceDuration(totalCommunityVoice))}</text>

      <!-- KPI 3: Moderator Quota -->
      <rect x="720" y="138" width="320" height="86" rx="16" fill="#141822" stroke="#232939" stroke-width="1"/>
      <circle cx="756" cy="181" r="20" fill="rgba(108,142,173,0.14)" stroke="rgba(108,142,173,0.36)" stroke-width="1"/>
      ${iconShield(746, 171, 20, "#6C8EAD")}
      <text x="794" y="163" font-family="Plus Jakarta Sans" font-weight="700" font-size="10.5" fill="#8B95A7" letter-spacing="1.2">KUOTA MODERATOR</text>
      <text x="794" y="187" font-family="Plus Jakarta Sans" font-weight="700" font-size="16" fill="#F8FAFC">${modCount} / ${maxModQuota} slot terisi</text>
      ${modSlotBars}

      <!-- Top 3 Podium Cards -->
      ${podiumSvg}

      <!-- Full Roster Header -->
      <text x="40" y="452" font-family="Plus Jakarta Sans" font-weight="700" font-size="12" fill="#D4AF37" letter-spacing="2">PROGRES SELURUH PENGHUNI (${rows.length})</text>
      <text x="1040" y="452" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="500" font-size="12" fill="#7C879B">Inner Circle: 500 XP + 10 hari  •  Moderator: 1.500 XP + 25 hari</text>

      <!-- Member Progress Rows -->
      ${rowsSvg}

      <!-- Footer -->
      <line x1="40" y1="${footerY}" x2="1040" y2="${footerY}" stroke="#202534" stroke-width="1"/>
      <text x="40" y="${footerY + 26}" font-family="Plus Jakarta Sans" font-weight="600" font-size="11.5" fill="#64748B">22Hours Ofc  •  Auto-update otomatis setiap pergantian hari (00:00 WIB)</text>
      <text x="1040" y="${footerY + 26}" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="600" font-size="11.5" fill="#64748B">/rank   •   /streak   •   /leaderboard</text>
    </g>

    <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="27.5" fill="none" stroke="#252B3B" stroke-width="1.5"/>
  </svg>
  `;

  return svgToPngBuffer(svg, W);
}

/**
 * Render Personal Profile & Streak Card (/rank & /streak) as a luxury high-res PNG.
 */
export async function renderRankCardPng({
  displayName,
  avatarUrl,
  roleKey,
  xp,
  level,
  streak,
  bestStreak,
  todayVoiceMinutes,
  streakDoneToday,
  messagesCount,
  totalVoiceMinutes,
  modCount,
  maxModQuota,
  formatVoiceDuration,
}) {
  await ensureRendererReady();

  const avUri = await fetchImageDataUri(avatarUrl);
  const W = 900;
  const H = 330;
  const st = ROLE_STYLES[roleKey] || ROLE_STYLES.MEMBER;
  const name = escapeXml(cleanText(displayName, 20));
  const rolePill = renderRolePill(192, 68, roleKey);

  const statusText = streakDoneToday
    ? "Streak hari ini aman"
    : `${todayVoiceMinutes}/${CONFIG.PROGRESSION.VOICE_STREAK_MIN_MINUTES} mnt voice hari ini`;
  const statusColor = streakDoneToday ? "#81B29A" : "#E5B85C";
  const statusBg = streakDoneToday ? "rgba(129,178,154,0.14)" : "rgba(229,184,92,0.13)";
  const statusBorder = streakDoneToday ? "rgba(129,178,154,0.4)" : "rgba(229,184,92,0.38)";
  const statusW = Math.round(statusText.length * 6.9 + 42);
  const statusX = W - 36 - statusW;

  let bodySvg = "";
  if (roleKey === "MEMBER" || roleKey === "INNER_CIRCLE") {
    const isInner = roleKey === "INNER_CIRCLE";
    const xpTarget = isInner ? CONFIG.PROGRESSION.MODERATOR.XP : CONFIG.PROGRESSION.INNER_CIRCLE.XP;
    const stTarget = isInner ? CONFIG.PROGRESSION.MODERATOR.STREAK : CONFIG.PROGRESSION.INNER_CIRCLE.STREAK;
    const targetName = isInner ? "Moderator" : "Inner Circle";
    const xpPct = Math.min(100, Math.round((xp / xpTarget) * 100));
    const stPct = Math.min(100, Math.round((streak / stTarget) * 100));
    const stGrad = isInner ? "gradBlue" : "gradSage";
    const stCol = isInner ? "#8FC0EA" : "#97D4B6";

    bodySvg = `
      <!-- XP Panel -->
      <rect x="192" y="114" width="672" height="58" rx="14" fill="#141822" stroke="#232939" stroke-width="1"/>
      <text x="212" y="137" font-family="Plus Jakarta Sans" font-weight="700" font-size="11.5" fill="#8B95A7" letter-spacing="1">PROGRES XP  →  ${targetName.toUpperCase()}</text>
      <text x="844" y="137" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="13.5" fill="#F5DC84">${xp.toLocaleString("id-ID")} <tspan fill="#64748B" font-weight="600">/ ${xpTarget.toLocaleString("id-ID")} XP  (${xpPct}%)</tspan></text>
      ${renderProgressBar(212, 149, 632, 11, xp, xpTarget, "gradGold")}

      <!-- Streak Panel -->
      <rect x="192" y="184" width="672" height="58" rx="14" fill="#141822" stroke="#232939" stroke-width="1"/>
      ${iconFlame(210, 195, 16, streak > 0 ? "#F59E0B" : "#475569")}
      <text x="230" y="207" font-family="Plus Jakarta Sans" font-weight="700" font-size="11.5" fill="#8B95A7" letter-spacing="1">VOICE STREAK  →  ${targetName.toUpperCase()}</text>
      <text x="844" y="207" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="13.5" fill="${stCol}">${streak} <tspan fill="#64748B" font-weight="600">/ ${stTarget} hari  (${stPct}%)</tspan></text>
      ${renderProgressBar(212, 219, 632, 11, streak, stTarget, stGrad)}
    `;
  } else {
    // Founder / Admin / Moderator: 3 luxury stat tiles
    bodySvg = `
      <rect x="192" y="122" width="214" height="114" rx="16" fill="#141822" stroke="${st.border}" stroke-width="1"/>
      <text x="212" y="148" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="1.2">TOTAL XP</text>
      <text x="212" y="186" font-family="Plus Jakarta Sans" font-weight="800" font-size="26" fill="#F5DC84">${xp.toLocaleString("id-ID")}</text>
      <text x="212" y="214" font-family="Plus Jakarta Sans" font-weight="600" font-size="12.5" fill="#94A3B8">Level ${level}  •  ${st.label}</text>

      <rect x="421" y="122" width="214" height="114" rx="16" fill="#141822" stroke="#232939" stroke-width="1"/>
      ${iconFlame(440, 134, 16, streak > 0 ? "#F59E0B" : "#475569")}
      <text x="460" y="148" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="1.2">VOICE STREAK</text>
      <text x="441" y="186" font-family="Plus Jakarta Sans" font-weight="800" font-size="26" fill="#F8FAFC">${streak} hari</text>
      <text x="441" y="214" font-family="Plus Jakarta Sans" font-weight="600" font-size="12.5" fill="#94A3B8">Rekor terbaik: ${bestStreak} hari</text>

      <rect x="650" y="122" width="214" height="114" rx="16" fill="#141822" stroke="#232939" stroke-width="1"/>
      ${iconMic(669, 134, 16, "#81B29A")}
      <text x="690" y="148" font-family="Plus Jakarta Sans" font-weight="700" font-size="11" fill="#8B95A7" letter-spacing="1.2">TOTAL VOICE</text>
      <text x="670" y="184" font-family="Plus Jakarta Sans" font-weight="800" font-size="21" fill="#9BE2BE">${escapeXml(formatVoiceDuration(totalVoiceMinutes))}</text>
      <text x="670" y="214" font-family="Plus Jakarta Sans" font-weight="600" font-size="12.5" fill="#94A3B8">Chat tercatat: ${messagesCount}</text>
    `;
  }

  const svg = `
  <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="pBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0E1118"/>
        <stop offset="100%" stop-color="#0B0E15"/>
      </linearGradient>
      <radialGradient id="roleGlow" cx="14%" cy="35%" r="52%">
        <stop offset="0%" stop-color="${st.hex}" stop-opacity="0.2"/>
        <stop offset="100%" stop-color="${st.hex}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="gradGold" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#B99024"/>
        <stop offset="100%" stop-color="#F5DC84"/>
      </linearGradient>
      <linearGradient id="gradSage" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#5B9177"/>
        <stop offset="100%" stop-color="#9BE2BE"/>
      </linearGradient>
      <linearGradient id="gradBlue" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#4F7394"/>
        <stop offset="100%" stop-color="#8FC0EA"/>
      </linearGradient>
      <clipPath id="pClip"><rect x="0" y="0" width="${W}" height="${H}" rx="24"/></clipPath>
    </defs>

    <g clip-path="url(#pClip)">
      <rect width="${W}" height="${H}" fill="url(#pBg)"/>
      <rect width="${W}" height="${H}" fill="url(#roleGlow)"/>
      <rect x="0" y="0" width="${W}" height="4" fill="${st.hex}"/>

      <!-- Left Avatar & Level Pill -->
      ${renderAvatarSvg("prof_av", 104, 134, 54, avUri, displayName, st.hex)}
      <rect x="64" y="176" width="80" height="26" rx="13" fill="#151924" stroke="${st.hex}" stroke-width="1.3"/>
      <text x="104" y="193.5" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="800" font-size="12" fill="${st.hex}">LV. ${level}</text>

      <!-- Header -->
      <text x="192" y="56" font-family="Plus Jakarta Sans" font-weight="800" font-size="27" fill="#F8FAFC">${name}</text>
      ${rolePill.svg}
      <text x="${192 + rolePill.width + 12}" y="82.5" font-family="Plus Jakarta Sans" font-weight="600" font-size="12" fill="#7C879B">Rekor Streak: ${bestStreak} hari</text>

      <!-- Today status pill -->
      <rect x="${statusX}" y="34" width="${statusW}" height="32" rx="16" fill="${statusBg}" stroke="${statusBorder}" stroke-width="1"/>
      <circle cx="${statusX + 14}" cy="50" r="4" fill="${statusColor}"/>
      <text x="${statusX + 25}" y="54.5" font-family="Plus Jakarta Sans" font-weight="700" font-size="12" fill="${statusColor}">${escapeXml(statusText)}</text>

      <!-- Body -->
      ${bodySvg}

      <!-- Bottom Strip -->
      <line x1="36" y1="268" x2="${W - 36}" y2="268" stroke="#1F2433" stroke-width="1"/>
      ${iconChat(38, 286, 15, "#8B95A7")}
      <text x="58" y="298" font-family="Plus Jakarta Sans" font-weight="600" font-size="12.5" fill="#94A3B8">${messagesCount} chat</text>

      ${iconMic(152, 286, 15, "#81B29A")}
      <text x="172" y="298" font-family="Plus Jakarta Sans" font-weight="600" font-size="12.5" fill="#94A3B8">${escapeXml(formatVoiceDuration(totalVoiceMinutes))} voice</text>

      ${iconShield(340, 286, 15, "#6C8EAD")}
      <text x="360" y="298" font-family="Plus Jakarta Sans" font-weight="600" font-size="12.5" fill="#94A3B8">Kuota Moderator: ${modCount}/${maxModQuota}</text>

      <text x="${W - 36}" y="298" text-anchor="end" font-family="Plus Jakarta Sans" font-weight="700" font-size="12" fill="#D4AF37" letter-spacing="1.2">22HOURS OFC  •  WIB</text>
    </g>

    <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="23.5" fill="none" stroke="#252B3B" stroke-width="1.5"/>
  </svg>
  `;

  return svgToPngBuffer(svg, W);
}
