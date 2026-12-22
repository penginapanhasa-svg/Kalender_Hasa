const {
  getSingkawangTodayKey,
  formatBookingDate,
  fetchDatabaseSnapshot,
} = require("../lib/hasa_bot");

const DEFAULT_ADMIN_PHONE = "6285787387758";
const DEFAULT_MIMI_PHONE = "6285754898215";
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
  const key = `penginapan-hasa:guest-feedback-daily:${todayKey}`;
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
    console.error("Gagal cek daily lock permintaan saran tamu di Redis:", error.message);
    return true;
  }
}

async function markFeedbackInvited(targetPhone, payload) {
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
        ["SET", key, JSON.stringify(payload), "EX", FEEDBACK_PENDING_TTL_SECONDS],
      ]),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.error("Gagal menandai status permintaan saran tamu di Redis:", error.message);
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

function buildGuestFeedbackMessage({ guestName }) {
  const greetingName = guestName ? `Kak *${guestName}*` : "Kak";

  return [
    `Halo ${greetingName}, saya *Haifa* (asisten Penginapan Hasa).`,
    "Terima kasih sudah menginap di Penginapan Hasa 🙏",
    "",
    "Jika berkenan, bagaimana penilaian Kakak selama menginap di sini? Cukup balas angka atau pilihannya ya:",
    "1. *Sangat Puas*",
    "2. *Puas*",
    "3. *Tidak Puas*",
    "",
    "Boleh juga sekalian tuliskan saran singkat untuk perbaikan pelayanan kami (misal: *1, kamar bersih & nyaman* atau *3, air agak kecil*).",
    "Pesan ini boleh diabaikan apabila Kakak sedang sibuk atau tidak bersedia menjawab. Terima kasih banyak 🙏",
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
      });
    }
    const entry = groupedByPhone.get(targetPhone);
    if (!entry.guestName && booking.guestName) entry.guestName = booking.guestName;
    if (!entry.rooms.includes(booking.room)) {
      entry.rooms.push(booking.room);
    }
  }

  const plans = Array.from(groupedByPhone.values()).map((entry) => ({
    ...entry,
    message: buildGuestFeedbackMessage({ guestName: entry.guestName }),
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
    const todayLabel = formatBookingDate(todayKey);
    for (const plan of plans) {
      try {
        await sendFonnteMessage(plan.targetPhone, plan.message);
        await markFeedbackInvited(plan.targetPhone, {
          date: todayKey,
          dateLabel: todayLabel,
          guestName: plan.guestName,
          rooms: plan.rooms,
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

    if (adminPhone && (sent.length > 0 || failed.length > 0)) {
      const alertLines = [
        `*[Laporan Haifa · Permintaan Saran Tamu (${todayLabel})]*`,
        ...sent.map((item) => (
          `• Terkirim ke *${item.guestName || item.target}* (${item.target}) — eks kamar ${item.rooms.join(" & ")} ✅`
        )),
        ...failed.map((item) => (
          `• Gagal kirim ke ${item.guestName || item.target} (${item.target}): ${item.error}`
        )),
      ];
      try {
        await sendFonnteMessage(adminPhone, alertLines.join("\n"));
      } catch (adminNotifyError) {
        console.error("Gagal mengirim ringkasan permintaan saran tamu ke admin:", adminNotifyError.message);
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
    console.error("Gagal memproses permintaan saran tamu:", error);
    if (adminPhone && !isPreview) {
      try {
        await sendFonnteMessage(
          adminPhone,
          [
            "*[ALERT Haifa · Permintaan Saran Tamu Gagal]*",
            `Tanggal: ${formatBookingDate(todayKey)}`,
            `Error: ${error && error.message ? error.message : String(error)}`,
          ].join("\n"),
        );
      } catch (notifyError) {
        console.error("Gagal mengirim alert error permintaan saran ke admin:", notifyError.message);
      }
    }
    return response.status(500).json({
      ok: false,
      error: error && error.message ? error.message : "Gagal memproses permintaan saran tamu.",
    });
  }
};
