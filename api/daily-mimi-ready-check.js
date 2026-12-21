const {
  ROOM_NAMES,
  getSingkawangTodayKey,
  formatBookingDate,
  fetchDatabaseSnapshot,
} = require("../lib/hasa_bot");

const DEFAULT_MIMI_PHONE = "6285754898215";
const DEFAULT_ADMIN_PHONE = "6285787387758";
const DAILY_LOCK_TTL_SECONDS = 72000;

function normalizePhone(raw) {
  return String(raw || "").split("@")[0].replace(/\D/g, "");
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

async function acquireDailyLock(todayKey) {
  const redis = getRedisConfig();
  if (!redis) return true;
  const key = `penginapan-hasa:mimi-ready-prompt:${todayKey}`;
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
    console.error("Gagal cek daily lock konfirmasi kesiapan Kak Mimi di Redis:", error.message);
    return true;
  }
}

async function sendFonnteMessage(target, message) {
  const token = String(process.env.FONNTE_TOKEN || "").trim();
  if (!token) {
    throw new Error("FONNTE_TOKEN belum dikonfigurasi di Environment Variables Vercel.");
  }

  const body = new URLSearchParams();
  body.set("target", target);
  body.set("message", message);

  const response = await fetch("https://api.fonnte.com/send", {
    method: "POST",
    headers: {
      Authorization: token,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Fonnte API merespons ${response.status}: ${detail.slice(0, 200)}`);
  }
  const data = await response.json().catch(() => ({}));
  if (data && data.status === false) {
    throw new Error(`Fonnte menolak pengiriman: ${data.reason || "status false"}`);
  }
  return data;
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

function formatRoomList(rooms) {
  if (!rooms || rooms.length === 0) return "";
  if (rooms.length === 1) return `kamar *${rooms[0]}*`;
  return `kedua kamar (*${rooms[0]} dan ${rooms[1]}*)`;
}

function buildMimiReadyCheckMessage({ todayKey, roomsToCheck, checkoutRooms, checkInRooms }) {
  const todayLabel = formatBookingDate(todayKey);
  const roomText = formatRoomList(roomsToCheck);
  const replyHints = roomsToCheck.length > 1
    ? [
      "• *alma sudah* (jika Almaheera sudah siap)",
      "• *dena sudah* (jika Deenaya sudah siap)",
      "• *keduanya sudah* (jika kedua kamar sudah siap)",
    ]
    : [
      roomsToCheck[0] === "Almaheera"
        ? "• *alma sudah*"
        : "• *dena sudah*",
    ];

  const contextNotes = [];
  if (checkoutRooms.length > 0) {
    contextNotes.push(`• Check-out hari ini: ${formatRoomList(checkoutRooms)}`);
  }
  if (checkInRooms.length > 0) {
    contextNotes.push(`• Check-in hari ini: ${formatRoomList(checkInRooms)}`);
  }

  return [
    "Halo Kak Mimi, saya *Haifa* (asisten Penginapan Hasa) 🌷",
    `Mohon konfirmasi untuk hari ini (*${todayLabel}*): apakah ${roomText} sudah selesai disiapkan/dibersihkan?`,
    ...contextNotes,
    "",
    "Konfirmasi ini juga untuk Haifa bantu catat penagihan ke Bang Arief dan langsung menginfokan ke tamu kalau kamarnya sudah siap ya 🙏",
    "",
    "Kak Mimi cukup balas singkat saja:",
    ...replyHints,
  ].join("\n");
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
  const requestedDate = String(parsedUrl.searchParams.get("date") || "").trim();

  const todayKey = (isPreview && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate))
    ? requestedDate
    : getSingkawangTodayKey();
  const mimiPhone = normalizePhone(process.env.MIMI_PHONE || DEFAULT_MIMI_PHONE);
  const adminPhone = normalizePhone(process.env.ADMIN_NOTIFY_PHONE || DEFAULT_ADMIN_PHONE);

  try {
    const snapshot = await fetchDatabaseSnapshot();
    const todayRecord = snapshot.recordMap.get(todayKey);
    const checkoutRooms = todayRecord && Array.isArray(todayRecord.checkoutRooms)
      ? todayRecord.checkoutRooms
      : [];
    const checkInRooms = todayRecord && Array.isArray(todayRecord.checkInRooms)
      ? todayRecord.checkInRooms
      : [];
    const roomsToCheck = ROOM_NAMES.filter(
      (room) => checkoutRooms.includes(room) || checkInRooms.includes(room),
    );

    if (roomsToCheck.length === 0) {
      return response.status(200).json({
        ok: true,
        preview: isPreview,
        skipped: true,
        reason: "no_checkout_or_checkin_today",
        date: todayKey,
        date_label: formatBookingDate(todayKey),
        checkout_rooms: checkoutRooms,
        checkin_rooms: checkInRooms,
      });
    }

    const message = buildMimiReadyCheckMessage({
      todayKey,
      roomsToCheck,
      checkoutRooms,
      checkInRooms,
    });

    if (isPreview) {
      return response.status(200).json({
        ok: true,
        preview: true,
        date: todayKey,
        date_label: formatBookingDate(todayKey),
        target: mimiPhone,
        rooms_to_check: roomsToCheck,
        checkout_rooms: checkoutRooms,
        checkin_rooms: checkInRooms,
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
    }

    await sendFonnteMessage(mimiPhone, message);
    return response.status(200).json({
      ok: true,
      sent: true,
      date: todayKey,
      target: mimiPhone,
      rooms_to_check: roomsToCheck,
      checkout_rooms: checkoutRooms,
      checkin_rooms: checkInRooms,
      message,
    });
  } catch (error) {
    console.error("Gagal mengirim konfirmasi kesiapan kamar ke Kak Mimi:", error);
    if (adminPhone && !isPreview) {
      try {
        await sendFonnteMessage(
          adminPhone,
          [
            "*[ALERT Haifa · Cek Kesiapan Kamar Kak Mimi Gagal]*",
            `Tanggal: ${formatBookingDate(todayKey)}`,
            `Error: ${error && error.message ? error.message : String(error)}`,
          ].join("\n"),
        );
      } catch (notifyError) {
        console.error("Gagal mengirim alert error ke admin:", notifyError.message);
      }
    }
    return response.status(500).json({
      ok: false,
      error: error && error.message ? error.message : "Gagal mengirim konfirmasi kesiapan kamar ke Kak Mimi.",
    });
  }
};
