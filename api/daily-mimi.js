const {
  getSingkawangTodayKey,
  formatBookingDate,
  fetchDatabaseSnapshot,
  sendFonnteMessageWithRetry,
} = require("../lib/hasa_bot");

const DEFAULT_MIMI_PHONE = "6285754898215";
const DEFAULT_ADMIN_PHONE = "6285787387758";
const DAILY_LOCK_TTL_SECONDS = 72000;

function normalizePhone(raw) {
  return String(raw || "").split("@")[0].replace(/\D/g, "");
}

function formatLocalIndonesianPhone(rawPhone) {
  const digits = normalizePhone(rawPhone);
  if (!digits) return "";
  if (digits.startsWith("62")) return `0${digits.slice(2)}`;
  if (digits.startsWith("0")) return digits;
  return digits;
}

function extractCheckInGuests(bookings, targetDateKey) {
  const seen = new Set();
  const guests = [];
  for (const item of bookings || []) {
    if (!item || item.checkInKey !== targetDateKey) continue;
    const room = String(item.room || "").trim();
    const guestName = String(item.guestName || "").trim();
    const guestPhone = formatLocalIndonesianPhone(item.guestPhone);
    const dedupKey = `${room}|${guestName.toLowerCase()}|${guestPhone}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    guests.push({ room, guestName, guestPhone });
  }
  return guests;
}

function buildCheckInContactLines(checkInGuests = []) {
  if (!checkInGuests || checkInGuests.length === 0) return [];
  const lines = ["*Nomor HP tamu check-in hari ini:*"];
  for (const guest of checkInGuests) {
    const namePart = guest.guestName ? ` (${guest.guestName})` : "";
    const phonePart = guest.guestPhone ? `*${guest.guestPhone}*` : "belum tercatat di data tamu";
    lines.push(`• Kamar *${guest.room}*${namePart}: ${phonePart}`);
  }
  return lines;
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

async function acquireDailyLock(todayKey) {
  const redis = getRedisConfig();
  if (!redis) return true;
  const key = `penginapan-hasa:mimi-daily:${todayKey}`;
  try {
    const response = await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["SET", key, "1", "EX", DAILY_LOCK_TTL_SECONDS, "NX"],
      ]),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return true;
    const results = await response.json();
    return Boolean(results && results[0] && results[0].result === "OK");
  } catch (error) {
    console.error("Gagal cek daily lock Kak Mimi di Redis:", error.message);
    return true;
  }
}

async function releaseDailyLock(todayKey) {
  const redis = getRedisConfig();
  if (!redis) return;
  const key = `penginapan-hasa:mimi-daily:${todayKey}`;
  try {
    await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["DEL", key]]),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.error("Gagal melepas daily lock Kak Mimi di Redis:", error.message);
  }
}

async function sendFonnteMessage(target, message) {
  return sendFonnteMessageWithRetry(target, message, { retries: 2, timeoutMs: 20000 });
}

function formatRoomNames(rooms) {
  if (!rooms || rooms.length === 0) return "";
  if (rooms.length === 1) return `*${rooms[0]}*`;
  return `kedua kamar (*${rooms[0]} dan ${rooms[1]}*)`;
}

function buildMimiMessage(todayKey, checkoutRooms, checkInRooms = [], checkInGuests = []) {
  const todayLabel = formatBookingDate(todayKey);
  const hasCheckOut = checkoutRooms.length > 0;
  const hasCheckIn = checkInRooms.length > 0;
  const contactLines = hasCheckIn ? buildCheckInContactLines(checkInGuests) : [];

  if (!hasCheckOut && !hasCheckIn) {
    return [
      "Selamat pagi Kak Mimi ☀️",
      `Informasi untuk hari ini (*${todayLabel}*):`,
      "Hari ini tidak ada kamar yang check-out maupun check-in ya Kak Mimi. Terima kasih banyak 🙏",
    ].join("\n");
  }

  const lines = [
    "Selamat pagi Kak Mimi ☀️",
    `Pengingat untuk hari ini (*${todayLabel}*):`,
  ];

  if (hasCheckOut && hasCheckIn) {
    lines.push(`• Check-out hari ini: kamar ${formatRoomNames(checkoutRooms)}.`);
    lines.push(`• Check-in hari ini: ada tamu masuk di kamar ${formatRoomNames(checkInRooms)}, jadi mohon Kak Mimi bersiap-siap ya.`);
    if (contactLines.length > 0) {
      lines.push(...contactLines);
    }
    lines.push("Tolong disiapkan kamarnya, jangan lupa cek air dan pastikan WC dalam kondisi bersih. Terima kasih banyak 🙏");
    return lines.join("\n");
  }

  if (hasCheckOut) {
    lines.push(`Hari ini kamar yang check-out adalah kamar ${formatRoomNames(checkoutRooms)}.`);
    lines.push("Tolong disiapkan kamarnya ya Kak Mimi. Jangan lupa cek air dan pastikan WC dalam kondisi bersih. Terima kasih banyak 🙏");
    return lines.join("\n");
  }

  lines.push(`Hari ini tidak ada yang check-out, namun ada tamu yang akan check-in di kamar ${formatRoomNames(checkInRooms)}.`);
  if (contactLines.length > 0) {
    lines.push(...contactLines);
  }
  lines.push("Mohon Kak Mimi bersiap-siap dan tolong pastikan kamarnya sudah siap menyambut tamu (cek air serta pastikan WC dalam kondisi bersih). Terima kasih banyak 🙏");
  return lines.join("\n");
}

function isAuthorizedRequest(request) {
  const parsedUrl = new URL(request.url || "/", "http://localhost");
  const querySecret = String(parsedUrl.searchParams.get("secret") || "").trim();
  const allowedQuerySecrets = [
    process.env.FONNTE_WEBHOOK_SECRET,
    process.env.GSHEET_WEBHOOK_SECRET,
    process.env.CRON_SECRET,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  const cronSecret = String(process.env.CRON_SECRET || "").trim();
  const authHeader = String(request.headers.authorization || "").trim();
  const userAgent = String(request.headers["user-agent"] || "").toLowerCase();
  const isVercelCronHeader = Boolean(request.headers["x-vercel-cron"]) || userAgent.includes("vercel-cron");

  if (querySecret && allowedQuerySecrets.includes(querySecret)) return true;
  if (cronSecret) {
    return authHeader === `Bearer ${cronSecret}`;
  }
  return isVercelCronHeader;
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET" && request.method !== "POST") {
    response.setHeader("Allow", "GET, POST");
    return response.status(405).json({ ok: false, error: "Metode tidak diizinkan." });
  }

  if (!isAuthorizedRequest(request)) {
    return response.status(401).json({ ok: false, error: "Akses tidak diizinkan." });
  }

  const parsedUrl = new URL(request.url || "/", "http://localhost");
  const isPreview = parsedUrl.searchParams.get("preview") === "1";
  const isForced = parsedUrl.searchParams.get("force") === "1";

  const todayKey = getSingkawangTodayKey();
  const mimiPhone = normalizePhone(process.env.MIMI_PHONE || DEFAULT_MIMI_PHONE);
  const adminPhone = normalizePhone(process.env.ADMIN_NOTIFY_PHONE || DEFAULT_ADMIN_PHONE);

  let lockAcquired = false;
  try {
    const snapshot = await fetchDatabaseSnapshot({ includeGuests: true });
    const todayRecord = snapshot.recordMap.get(todayKey);
    const checkoutRooms = todayRecord && Array.isArray(todayRecord.checkoutRooms)
      ? todayRecord.checkoutRooms
      : [];
    const checkInRooms = todayRecord && Array.isArray(todayRecord.checkInRooms)
      ? todayRecord.checkInRooms
      : [];
    const checkInGuests = extractCheckInGuests(snapshot.bookings, todayKey);
    const message = buildMimiMessage(todayKey, checkoutRooms, checkInRooms, checkInGuests);

    if (isPreview) {
      return response.status(200).json({
        ok: true,
        preview: true,
        date: todayKey,
        date_label: formatBookingDate(todayKey),
        target: mimiPhone,
        checkout_rooms: checkoutRooms,
        checkin_rooms: checkInRooms,
        checkin_guests: checkInGuests,
        message,
      });
    }

    if (!isForced) {
      const acquired = await acquireDailyLock(todayKey);
      if (!acquired) {
        return response.status(200).json({
          ok: true,
          skipped: true,
          reason: "already_sent_today",
          date: todayKey,
        });
      }
      lockAcquired = true;
    }

    await sendFonnteMessage(mimiPhone, message);
    return response.status(200).json({
      ok: true,
      sent: true,
      date: todayKey,
      target: mimiPhone,
      checkout_rooms: checkoutRooms,
      checkin_rooms: checkInRooms,
      checkin_guests: checkInGuests,
      message,
    });
  } catch (error) {
    console.error("Gagal mengirim pengingat harian ke Kak Mimi:", error);
    if (lockAcquired) {
      await releaseDailyLock(todayKey);
    }
    if (adminPhone && !isPreview) {
      try {
        await sendFonnteMessage(
          adminPhone,
          [
            "*[ALERT Haifa · Pengingat Kak Mimi Gagal]*",
            `Tanggal: ${formatBookingDate(todayKey)}`,
            `Error: ${error && error.message ? error.message : String(error)}`,
          ].join("\n"),
        );
      } catch (notifyError) {
        console.error("Gagal mengirim alert error Kak Mimi ke admin:", notifyError.message);
      }
    }
    return response.status(500).json({
      ok: false,
      error: error && error.message ? error.message : "Gagal mengirim pengingat harian.",
    });
  }
};
