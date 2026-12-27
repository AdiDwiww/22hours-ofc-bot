# 22Hours Ofc — Server Studio Bot

Bot custom untuk server Discord **22Hours Ofc** (sistem XP, Voice Streak harian WIB, auto-role, dan promosi otomatis Inner Circle & Moderator dengan kuota maksimal 3 orang).

## Cara Menjalankan Bot

```bash
npm start
```

Bot akan otomatis:
1. Menghubungkan ke Discord dan mendaftarkan slash commands (`/rank`, `/streak`, `/leaderboard`, `/info-xp`, `/give-xp`, `/set-streak`).
2. Memberikan role **Member** otomatis ke member baru yang bergabung.
3. Mencatat **Chat XP** (+15 XP / menit, kecuali di `🎛️┃bot-commands`) dan **Voice XP** (+10 XP / 5 menit di voice non-AFK).
4. Mencatat **Voice Streak Harian (WIB)** — minimal 5 menit join voice non-AFK per hari = `+1 streak` (reset ke 0 jika bolos 1 hari penuh).
5. Mempromosikan role otomatis:
   - **Inner Circle:** 500 XP + 10 hari streak voice
   - **Moderator (kuota maks. 3 orang):** 1.500 XP + 25 hari streak voice

Data progres tersimpan lokal di `data/progress.json`.
