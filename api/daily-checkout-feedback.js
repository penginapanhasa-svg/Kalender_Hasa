const {
  getSingkawangTodayKey,
  formatBookingDate,
  fetchDatabaseSnapshot,
  sendFonnteMessageWithRetry,
} = require("../lib/hasa_bot");

const DEFAULT_ADMIN_PHONE = "6285787387758";
const DEFAULT_MIMI_PHONE = "6285754898215";
const INSTAGRAM_URL = "https://www.instagram.com/penginapanhasa/";
const DAILY_LOCK_TTL_SECONDS = 72000;
const FEEDBACK_PENDING_TTL_SECONDS = 172800;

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
  const key = `penginapan-hasa:guest-checkout-feedback:${todayKey}`;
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
    console.error("Gagal cek daily lock feedback tamu di Redis:", error.message);
    return true;
  }
}

async function releaseDailyLock(todayKey) {
  const redis = getRedisConfig();
  if (!redis) return;
  const key = `penginapan-hasa:guest-checkout-feedback:${todayKey}`;
  try {
    await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["DEL", key]]),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Abaikan error pelepasan lock
  }
}

async function markGuestPendingFeedback(targetPhone, meta) {
  const redis = getRedisConfig();
  if (!redis || !targetPhone) return;
  const key = `penginapan-hasa:wa-feedback-pending:${targetPhone}`;
  try {
    await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["SET", key, JSON.stringify(meta), "EX", FEEDBACK_PENDING_TTL_SECONDS],
      ]),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.error("Gagal menandai pending feedback tamu di Redis:", error.message);
  }
}

async function sendFonnteMessage(target, message) {
  return sendFonnteMessageWithRetry(target, message, { retries: 2, timeoutMs: 20000 });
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

function buildCheckoutFeedbackMessage({ guestName }) {
  const greetingName = guestName ? `Kak *${guestName}*` : "Kak";
  return [
    `Halo ${greetingName}, terima kasih banyak sudah menginap di *Penginapan Hasa* 🙏`,
    "",
    "Untuk membantu kami meningkatkan pelayanan, boleh bantu pilih tingkat kepuasan selama menginap di sini?",
    "• *Sangat Puas*",
    "• *Puas*",
    "• *Tidak Puas*",
    "",
    "Jika ada saran atau masukan tambahan, silakan balas langsung di chat ini ya (boleh diabaikan jika belum sempat).",
    "",
    "Boleh juga bantu follow Instagram kami untuk info & promo terbaru di:",
    INSTAGRAM_URL,
    "",
    "Sampai jumpa kembali di Singkawang!",
  ].join("\n");
}

function buildFeedbackPlans({ todayKey, bookings, excludedPhones }) {
  const todayCheckouts = (bookings || []).filter((item) => item.checkOutKey === todayKey);
  const groupedByPhone = new Map();
  const missingPhoneGuests = [];

  for (const booking of todayCheckouts) {
    const targetPhone = formatIndonesianWaTarget(booking.guestPhone);
    if (!targetPhone || excludedPhones.has(targetPhone)) {
      missingPhoneGuests.push({
        room: booking.room,
        guestName: booking.guestName || "(Tanpa nama)",
        reason: targetPhone ? "nomor milik admin/staf" : "nomor WA belum tercantum di Booking/Tamu",
      });
      continue;
    }

    if (!groupedByPhone.has(targetPhone)) {
      groupedByPhone.set(targetPhone, {
        targetPhone,
        guestName: booking.guestName || "",
        rooms: [],
        checkIn: booking.checkInKey || "",
        checkOut: booking.checkOutKey || todayKey,
      });
    }
    const entry = groupedByPhone.get(targetPhone);
    if (!entry.guestName && booking.guestName) entry.guestName = booking.guestName;
    if (booking.room && !entry.rooms.includes(booking.room)) {
      entry.rooms.push(booking.room);
    }
  }

  const plans = Array.from(groupedByPhone.values()).map((entry) => ({
    ...entry,
    message: buildCheckoutFeedbackMessage({ guestName: entry.guestName }),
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

  let lockAcquired = false;
  try {
    const snapshot = await fetchDatabaseSnapshot({ includeGuests: true, fresh: true });
    const { totalCheckoutRows, plans, missingPhoneGuests } = buildFeedbackPlans({
      todayKey,
      bookings: snapshot.bookings,
      excludedPhones,
    });

    if (isPreview) {
      return response.status(200).json({
        ok: true,
        preview: true,
        date: todayKey,
        date_label: formatBookingDate(todayKey),
        total_checkout_rooms: totalCheckoutRows,
        guests_to_notify: plans,
        skipped_no_phone: missingPhoneGuests,
      });
    }

    if (!isForced) {
      lockAcquired = await acquireDailyLock(todayKey);
      if (!lockAcquired) {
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
        await markGuestPendingFeedback(plan.targetPhone, {
          guestName: plan.guestName,
          guestPhone: plan.targetPhone,
          rooms: plan.rooms,
          checkIn: plan.checkIn,
          checkOut: plan.checkOut,
          sentAt: new Date().toISOString(),
        });
        sent.push({
          target: plan.targetPhone,
          guestName: plan.guestName,
          rooms: plan.rooms,
        });
      } catch (sendError) {
        failed.push({
          target: plan.targetPhone,
          guestName: plan.guestName,
          error: sendError && sendError.message ? sendError.message : String(sendError),
        });
      }
    }

    if (sent.length === 0 && failed.length > 0 && lockAcquired) {
      await releaseDailyLock(todayKey);
    }

    if (adminPhone && (sent.length > 0 || failed.length > 0 || missingPhoneGuests.length > 0)) {
      const reportLines = [
        `*[Laporan Haifa · Permintaan Feedback Check-out (${formatBookingDate(todayKey)})]*`,
        ...sent.map((item) => (
          `• Terkirim ke *${item.guestName || item.target}* (${item.target}) — kamar ${item.rooms.join(" & ")} ✅`
        )),
        ...missingPhoneGuests.map((item) => (
          `• Tidak dikirim ke *${item.guestName}* (kamar ${item.room}): ${item.reason}`
        )),
        ...failed.map((item) => (
          `• Gagal kirim ke ${item.guestName || item.target} (${item.target}): ${item.error}`
        )),
      ].join("\n");
      try {
        await sendFonnteMessage(adminPhone, reportLines);
      } catch (notifyErr) {
        console.error("Gagal mengirim laporan feedback check-out ke admin:", notifyErr.message);
      }
    }

    return response.status(200).json({
      ok: true,
      date: todayKey,
      sent_count: sent.length,
      failed_count: failed.length,
      skipped_no_phone_count: missingPhoneGuests.length,
      sent,
      failed,
      skipped_no_phone: missingPhoneGuests,
    });
  } catch (error) {
    if (lockAcquired) {
      await releaseDailyLock(todayKey);
    }
    const detail = error && error.message ? error.message : String(error);
    console.error("Gagal menjalankan cron feedback check-out:", detail);
    if (adminPhone && !isPreview) {
      try {
        await sendFonnteMessage(
          adminPhone,
          [
            "*[ALERT Haifa · Permintaan Feedback Check-out Gagal]*",
            `Tanggal: *${formatBookingDate(todayKey)}*`,
            `Error: ${detail.slice(0, 260)}`,
          ].join("\n"),
        );
      } catch {
        // Abaikan jika notif alert juga gagal
      }
    }
    return response.status(500).json({ ok: false, error: detail });
  }
};
