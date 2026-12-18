const {
  getSingkawangTodayKey,
  formatBookingDate,
  fetchDatabaseSnapshot,
} = require("../lib/hasa_bot");

const DEFAULT_ADMIN_PHONE = "6285787387758";
const DEFAULT_MIMI_PHONE = "6285754898215";
const DAILY_LOCK_TTL_SECONDS = 72000;

function normalizePhone(raw) {
  return String(raw || "").split("@")[0].replace(/\D/g, "");
}

function formatIndonesianWaTarget(rawPhone) {
  const digits = normalizePhone(rawPhone);
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

async function acquireDailyLock(todayKey) {
  const redis = getRedisConfig();
  if (!redis) return true;
  const key = `penginapan-hasa:guest-checkout-daily:${todayKey}`;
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
    console.error("Gagal cek daily lock pengingat tamu di Redis:", error.message);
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

function buildGuestCheckoutMessage({ todayKey, guestName, roomStatuses }) {
  const todayLabel = formatBookingDate(todayKey);
  const greetingName = guestName ? `Kak *${guestName}*` : "Kak";
  const hasIncoming = roomStatuses.some((item) => item.hasCheckInToday);
  const hasEmpty = roomStatuses.some((item) => !item.hasCheckInToday);
  const roomCount = roomStatuses.length;

  const headerLines = [
    `Halo ${greetingName}, saya *Haifa* (asisten Penginapan Hasa).`,
    `Pengingat untuk hari ini (*${todayLabel}*): waktu check-out ${roomCount > 1 ? "kedua kamar " : ""}adalah pukul *12.00 WIB*.`,
  ];

  if (hasEmpty && !hasIncoming) {
    return [
      ...headerLines,
      "",
      "Kebetulan kamar yang Anda tempati hari ini sedang kosong (belum ada tamu lain yang check-in). Jika membutuhkan tambahan waktu (late check-out / perpanjangan), silakan kabari di chat ini atau hubungi Bang Arief di *085787387758* ya.",
      "Terima kasih banyak 🙏",
    ].join("\n");
  }

  if (hasIncoming && !hasEmpty) {
    return [
      ...headerLines,
      "",
      "Karena hari ini kamar tersebut sudah ada tamu lain yang akan check-in, mohon kesediaannya untuk bersiap-siap sebelum pukul *12.00 WIB* ya, karena staf kami membutuhkan waktu untuk membersihkan dan menyiapkan kamar untuk tamu lain.",
      "Terima kasih banyak 🙏",
    ].join("\n");
  }

  return [
    ...headerLines,
    "",
    "• Untuk 1 kamar yang hari ini ada tamu lain check-in: mohon kesediaannya untuk bersiap-siap sebelum pukul *12.00 WIB* ya, karena staf kami membutuhkan waktu untuk membersihkan dan menyiapkan kamar untuk tamu lain.",
    "• Untuk 1 kamar lainnya yang hari ini masih kosong: jika membutuhkan tambahan waktu, silakan kabari di chat ini atau hubungi Bang Arief di *085787387758* ya.",
    "Terima kasih banyak 🙏",
  ].join("\n");
}

function buildCheckoutPlans({ todayKey, bookings, checkInRoomsToday, excludedPhones }) {
  const todayCheckouts = (bookings || []).filter((item) => item.checkOutKey === todayKey);
  const groupedByPhone = new Map();
  const missingPhoneGuests = [];

  for (const booking of todayCheckouts) {
    const hasCheckInToday = checkInRoomsToday.has(booking.room);
    const targetPhone = formatIndonesianWaTarget(booking.guestPhone);
    if (!targetPhone || excludedPhones.has(targetPhone)) {
      missingPhoneGuests.push({
        room: booking.room,
        guestName: booking.guestName || "(Tanpa nama)",
        hasCheckInToday,
        reason: targetPhone ? "nomor milik admin/staf" : "nomor WA belum tercantum di Booking/Tamu",
      });
      continue;
    }

    if (!groupedByPhone.has(targetPhone)) {
      groupedByPhone.set(targetPhone, {
        targetPhone,
        guestName: booking.guestName || "",
        roomStatuses: [],
      });
    }
    const entry = groupedByPhone.get(targetPhone);
    if (!entry.guestName && booking.guestName) entry.guestName = booking.guestName;
    if (!entry.roomStatuses.some((r) => r.room === booking.room)) {
      entry.roomStatuses.push({ room: booking.room, hasCheckInToday });
    }
  }

  const plans = Array.from(groupedByPhone.values()).map((entry) => ({
    ...entry,
    message: buildGuestCheckoutMessage({
      todayKey,
      guestName: entry.guestName,
      roomStatuses: entry.roomStatuses,
    }),
  }));

  return {
    totalCheckoutRows: todayCheckouts.length,
    plans,
    missingPhoneGuests,
  };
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
  const adminPhone = formatIndonesianWaTarget(process.env.ADMIN_NOTIFY_PHONE || DEFAULT_ADMIN_PHONE);
  const mimiPhone = formatIndonesianWaTarget(process.env.MIMI_PHONE || DEFAULT_MIMI_PHONE);
  const excludedPhones = new Set([adminPhone, mimiPhone].filter(Boolean));

  try {
    const snapshot = await fetchDatabaseSnapshot({ includeGuests: true });
    const todayRecord = snapshot.recordMap.get(todayKey);
    const checkInRoomsToday = new Set(
      todayRecord && Array.isArray(todayRecord.checkInRooms) ? todayRecord.checkInRooms : [],
    );

    const { totalCheckoutRows, plans, missingPhoneGuests } = buildCheckoutPlans({
      todayKey,
      bookings: snapshot.bookings,
      checkInRoomsToday,
      excludedPhones,
    });

    if (isPreview) {
      return response.status(200).json({
        ok: true,
        preview: true,
        date: todayKey,
        date_label: formatBookingDate(todayKey),
        checkin_rooms_today: Array.from(checkInRoomsToday),
        total_checkout_rooms: totalCheckoutRows,
        guests_to_notify: plans,
        skipped_no_phone: missingPhoneGuests,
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

    const sent = [];
    const failed = [];
    for (const plan of plans) {
      try {
        await sendFonnteMessage(plan.targetPhone, plan.message);
        sent.push({
          target: plan.targetPhone,
          guestName: plan.guestName,
          rooms: plan.roomStatuses.map((r) => r.room),
          hasCheckInToday: plan.roomStatuses.some((r) => r.hasCheckInToday),
        });
      } catch (sendError) {
        failed.push({
          target: plan.targetPhone,
          guestName: plan.guestName,
          error: sendError && sendError.message ? sendError.message : String(sendError),
        });
      }
    }

    if (adminPhone && (sent.length > 0 || failed.length > 0 || missingPhoneGuests.length > 0)) {
      const alertLines = [
        `*[Laporan Haifa · Pengingat Check-out Tamu (${formatBookingDate(todayKey)})]*`,
        ...sent.map((item) => (
          `• Terkirim ke *${item.guestName || item.target}* (${item.target}) — kamar ${item.rooms.join(" & ")} (${item.hasCheckInToday ? "ada check-in hari ini" : "kosong / ditawarkan tambah waktu"}) ✅`
        )),
        ...missingPhoneGuests.map((item) => (
          `• Tidak dikirim ke *${item.guestName}* (kamar ${item.room}, ${item.hasCheckInToday ? "ada check-in hari ini" : "kosong hari ini"}): ${item.reason}`
        )),
        ...failed.map((item) => (
          `• Gagal kirim ke ${item.guestName || item.target} (${item.target}): ${item.error}`
        )),
      ];
      try {
        await sendFonnteMessage(adminPhone, alertLines.join("\n"));
      } catch (adminNotifyError) {
        console.error("Gagal mengirim ringkasan pengingat check-out ke admin:", adminNotifyError.message);
      }
    }

    return response.status(200).json({
      ok: true,
      date: todayKey,
      sent_count: sent.length,
      sent,
      failed,
      skipped_no_phone: missingPhoneGuests,
    });
  } catch (error) {
    console.error("Gagal memproses pengingat check-out tamu:", error);
    if (adminPhone && !isPreview) {
      try {
        await sendFonnteMessage(
          adminPhone,
          [
            "*[ALERT Haifa · Pengingat Check-out Tamu Gagal]*",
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
      error: error && error.message ? error.message : "Gagal memproses pengingat check-out tamu.",
    });
  }
};
