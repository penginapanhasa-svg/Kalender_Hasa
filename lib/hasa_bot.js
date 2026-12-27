const SHEET_ID = "1z4kvC14xiNYgykv_8X3R70SGmDsIK2yUWZn7b1YYTOI";
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=Booking&tq=select%20D%2CE%2CF%2CG`;
const ROOM_NAMES = ["Almaheera", "Deenaya"];
const ROOM_BY_NUMBER = { "5": "Almaheera", "6": "Deenaya" };

const DAY_MS = 86400000;
const MIMI_FEE_PER_ROOM_IDR = 30000;
const MIMI_FEE_START_MONTH = "2026-12";
const SNAPSHOT_CACHE_KEY = "penginapan-hasa:snapshot-cache:v2";
const SNAPSHOT_CACHE_TTL_SECONDS = 45;
const GUEST_MEMORY_CACHE_PREFIX = "penginapan-hasa:guest-mem:v1:";
const GUEST_MEMORY_CACHE_TTL_SECONDS = 1800;
const HOLIDAY_SURCHARGE = 100000;
let memorySnapshotCache = null;
const memoryGuestCache = new Map();

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

async function readSnapshotCache() {
  const now = Date.now();
  if (memorySnapshotCache && memorySnapshotCache.expiresAt > now) {
    return memorySnapshotCache.data;
  }
  const redis = getRedisConfig();
  if (!redis) return null;
  try {
    const response = await fetch(`${redis.url}/get/${encodeURIComponent(SNAPSHOT_CACHE_KEY)}`, {
      headers: { Authorization: `Bearer ${redis.token}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data && typeof data.result === "string") {
      const parsed = JSON.parse(data.result);
      if (parsed && Array.isArray(parsed.bookings)) {
        memorySnapshotCache = {
          expiresAt: now + SNAPSHOT_CACHE_TTL_SECONDS * 1000,
          data: parsed,
        };
        return parsed;
      }
    }
  } catch (error) {
    console.error("Gagal membaca cache snapshot Redis:", error.message);
  }
  return null;
}

async function writeSnapshotCache(data) {
  memorySnapshotCache = {
    expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_SECONDS * 1000,
    data,
  };
  const redis = getRedisConfig();
  if (!redis) return;
  try {
    await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["SET", SNAPSHOT_CACHE_KEY, JSON.stringify(data), "EX", SNAPSHOT_CACHE_TTL_SECONDS],
      ]),
      signal: AbortSignal.timeout(2500),
    });
  } catch (error) {
    console.error("Gagal menyimpan cache snapshot Redis:", error.message);
  }
}

async function invalidateSnapshotCache() {
  memorySnapshotCache = null;
  const redis = getRedisConfig();
  if (!redis) return;
  try {
    await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["DEL", SNAPSHOT_CACHE_KEY]]),
      signal: AbortSignal.timeout(2500),
    });
  } catch (error) {
    console.error("Gagal menghapus cache snapshot Redis:", error.message);
  }
}
const SPECIAL_NIGHTLY_RATES = new Map([
  ["2026-12-31", 230000], // Malam Tahun Baru 2027
  ["2027-02-19", 250000], // Sehari sebelum Cap Go Meh 2027 (Jumat, 19 Februari 2027)
  ["2027-02-20", 180000], // Hari Cap Go Meh 2027 (Sabtu, 20 Februari 2027)
]);
const SHORT_HOLIDAY_NIGHTLY_RATE = 180000;
const DAILY_WEEKDAY_RATE = 150000;
const DAILY_PEAK_RATE = 180000;
const MEDIUM_STAY_NIGHTLY_RATE = 125000;
const LONG_STAY_NIGHTLY_RATE = 100000;
const PUBLIC_HOLIDAY_DATES = [
  "2027-02-06", // Tahun Baru Imlek
  "2027-03-08", // Hari Suci Nyepi
  "2027-03-10", // Idulfitri 1448 H
  "2027-03-11", // Idulfitri 1448 H
  "2027-03-26", // Wafat Yesus Kristus
  "2027-03-28", // Paskah
  "2027-05-01", // Hari Buruh
  "2027-05-06", // Kenaikan Yesus Kristus
  "2027-05-17", // Iduladha 1448 H
  "2027-05-20", // Waisak
  "2027-06-01", // Hari Lahir Pancasila
  "2027-06-06", // Tahun Baru Islam 1449 H
  "2027-08-15", // Maulid Nabi Muhammad SAW
  "2027-08-17", // Proklamasi Kemerdekaan
];

function parseDateKey(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const [, year, month, day] = match;
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() !== Number(month) - 1
    || date.getUTCDate() !== Number(day)
  ) return null;
  return timestamp;
}

function dateKeyFromTimestamp(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function addDaysToDateKey(value, days) {
  const timestamp = parseDateKey(value);
  return timestamp === null ? "" : dateKeyFromTimestamp(timestamp + days * DAY_MS);
}

const HOLIDAY_EVE_DATES = new Set(
  PUBLIC_HOLIDAY_DATES.map((holidayDate) => addDaysToDateKey(holidayDate, -1)),
);

function getSingkawangTodayKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Pontianak",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatBookingDate(value) {
  const timestamp = parseDateKey(value);
  return timestamp === null
    ? String(value || "")
    : new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(timestamp));
}

function formatCurrency(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function isHolidayNight(timestamp) {
  const date = new Date(timestamp);
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return (month === 12 && day >= 24) || (month === 1 && day <= 4);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }
  return rows;
}

function parseSheetDate(value) {
  const trimmed = String(value || "").trim();
  const isoTimestamp = parseDateKey(trimmed);
  if (isoTimestamp !== null) return isoTimestamp;

  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;

  const [, day, month, year] = match;
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (date.getUTCDate() !== Number(day) || date.getUTCMonth() !== Number(month) - 1) return null;
  return timestamp;
}

function rowsToBookings(csv) {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];

  const headers = rows[0].map((header) => header.replace(/^\uFEFF/, "").trim());
  const lowerHeaders = headers.map((header) => header.toLowerCase());
  const column = (name) => lowerHeaders.indexOf(name.toLowerCase());
  const labelColumn = column("label_kalender") !== -1
    ? column("label_kalender")
    : column("label_kalendar");
  const roomColumn = column("kamar");
  const checkInCol = column("Check_in");
  const checkOutCol = column("Check_out");
  if (checkInCol === -1 || checkOutCol === -1) return [];

  return rows.slice(1).flatMap((cells) => {
    const labelRoom = labelColumn === -1 ? "" : String(cells[labelColumn] || "").trim();
    const roomNumber = roomColumn === -1 ? "" : String(cells[roomColumn] || "").trim();
    const room = ROOM_NAMES.includes(labelRoom) ? labelRoom : ROOM_BY_NUMBER[roomNumber];
    if (!ROOM_NAMES.includes(room)) return [];

    const checkIn = parseSheetDate(cells[checkInCol]);
    const checkOut = parseSheetDate(cells[checkOutCol]);
    if (checkIn === null || checkOut === null || checkOut <= checkIn) return [];
    return [{ room, checkIn, checkOut }];
  });
}

function bookingsToRecordMap(bookings) {
  const todayKey = getSingkawangTodayKey();
  const today = parseDateKey(todayKey);
  const firstDay = bookings.length > 0
    ? Math.min(today, ...bookings.map((booking) => booking.checkIn))
    : today;
  const lastDay = bookings.length > 0
    ? Math.max(today + 365 * DAY_MS, ...bookings.map((booking) => booking.checkOut))
    : today + 365 * DAY_MS;

  const recordMap = new Map();
  for (let timestamp = firstDay; timestamp <= lastDay; timestamp += DAY_MS) {
    const key = dateKeyFromTimestamp(timestamp);
    const rooms = Object.fromEntries(ROOM_NAMES.map((room) => [
      room,
      bookings.some((booking) => (
        booking.room === room && booking.checkIn <= timestamp && booking.checkOut > timestamp
      )),
    ]));
    const checkInRooms = ROOM_NAMES.filter((room) => (
      bookings.some((booking) => booking.room === room && booking.checkIn === timestamp)
    ));
    const checkoutRooms = ROOM_NAMES.filter((room) => (
      bookings.some((booking) => booking.room === room && booking.checkOut === timestamp)
    ));
    recordMap.set(key, { date: key, rooms, checkInRooms, checkoutRooms });
  }
  return recordMap;
}

async function fetchDatabaseSnapshot({ includeGuests = false, fresh = false } = {}) {
  if (!includeGuests && !fresh) {
    const cached = await readSnapshotCache();
    if (cached) {
      return {
        recordMap: bookingsToRecordMap(cached.bookings),
        bookings: cached.bookings,
        extraInfo: Array.isArray(cached.extraInfo) ? cached.extraInfo : [],
        memories: Array.isArray(cached.memories) ? cached.memories : [],
        source: `${cached.source || "apps_script"}_cache`,
      };
    }
  }

  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();

  if (webhookUrl) {
    try {
      const url = new URL(webhookUrl);
      if (webhookSecret) url.searchParams.set("secret", webhookSecret);
      if (includeGuests) url.searchParams.set("include_guests", "1");
      const response = await fetch(url.toString(), {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) {
        const payload = await response.json();
        if (payload && payload.ok && Array.isArray(payload.bookings)) {
          const bookings = payload.bookings.flatMap((item) => {
            const room = ROOM_NAMES.includes(item.room)
              ? item.room
              : ROOM_BY_NUMBER[String(item.room || "").trim()];
            const checkIn = parseSheetDate(item.checkIn);
            const checkOut = parseSheetDate(item.checkOut);
            if (!ROOM_NAMES.includes(room) || checkIn === null || checkOut === null || checkOut <= checkIn) {
              return [];
            }
            return [{
              room,
              checkIn,
              checkOut,
              checkInKey: dateKeyFromTimestamp(checkIn),
              checkOutKey: dateKeyFromTimestamp(checkOut),
              ...(includeGuests
                ? {
                  guestName: String(item.guestName || "").trim(),
                  guestPhone: String(item.guestPhone || "").trim(),
                }
                : {}),
            }];
          });
          const extraInfo = Array.isArray(payload.info) ? payload.info : [];
          const memories = Array.isArray(payload.memories) ? payload.memories : [];
          if (!includeGuests) {
            await writeSnapshotCache({ bookings, extraInfo, memories, source: "apps_script" });
          }
          return {
            recordMap: bookingsToRecordMap(bookings),
            bookings,
            extraInfo,
            memories,
            source: "apps_script",
          };
        }
      }
    } catch (error) {
      console.error("Gagal membaca Google Apps Script, fallback ke CSV:", error.message);
    }
  }

  let upstream = null;
  let lastCsvError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      upstream = await fetch(CSV_URL, {
        headers: { Accept: "text/csv", "Cache-Control": "no-cache" },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (upstream.ok) break;
      lastCsvError = new Error(`Google Sheets CSV merespons status ${upstream.status}.`);
    } catch (error) {
      lastCsvError = error;
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  if (!upstream || !upstream.ok) {
    const reason = lastCsvError && lastCsvError.message ? lastCsvError.message : "timeout";
    throw new Error(`Gagal membaca Google Sheets CSV: ${reason}`);
  }
  const bookings = rowsToBookings(await upstream.text());
  if (!includeGuests) {
    await writeSnapshotCache({ bookings, extraInfo: [], memories: [], source: "csv" });
  }
  return {
    recordMap: bookingsToRecordMap(bookings),
    bookings,
    extraInfo: [],
    memories: [],
    source: "csv",
  };
}

function calculateRoomStayQuote(checkInValue, checkOutValue, requestedRooms = 1) {
  const checkInTimestamp = parseDateKey(checkInValue);
  const checkOutTimestamp = parseDateKey(checkOutValue);
  if (checkInTimestamp === null || checkOutTimestamp === null || checkOutTimestamp <= checkInTimestamp) {
    return { ok: false, nights: 0, room_count: 0, per_room_idr: 0, total_idr: 0 };
  }
  const nights = Math.round((checkOutTimestamp - checkInTimestamp) / DAY_MS);
  const roomCount = Math.max(1, Number(requestedRooms) || 1);
  if (nights > 14) {
    return { ok: false, nights, room_count: roomCount, per_room_idr: 0, total_idr: 0, monthly: true };
  }

  let holidayNights = 0;
  const nightTimestamps = [];
  for (let night = 0; night < nights; night += 1) {
    const nightTimestamp = checkInTimestamp + night * DAY_MS;
    nightTimestamps.push(nightTimestamp);
    if (isHolidayNight(nightTimestamp)) holidayNights += 1;
  }

  const isShortHolidayStay = holidayNights > 0 && nights <= 2;
  const holidaySurcharge = holidayNights > 0 && nights > 2 ? HOLIDAY_SURCHARGE : 0;
  const baseStayCostPerRoom = nightTimestamps.reduce((sum, nightTimestamp) => {
    const nightDateKey = dateKeyFromTimestamp(nightTimestamp);
    if (SPECIAL_NIGHTLY_RATES.has(nightDateKey)) return sum + SPECIAL_NIGHTLY_RATES.get(nightDateKey);
    if (isShortHolidayStay) return sum + SHORT_HOLIDAY_NIGHTLY_RATE;
    if (nights <= 2) {
      const isPeakDailyNight = new Date(nightTimestamp).getUTCDay() === 6
        || HOLIDAY_EVE_DATES.has(nightDateKey);
      return sum + (isPeakDailyNight ? DAILY_PEAK_RATE : DAILY_WEEKDAY_RATE);
    }
    return sum + (nights <= 7 ? MEDIUM_STAY_NIGHTLY_RATE : LONG_STAY_NIGHTLY_RATE);
  }, 0);

  const totalIdr = baseStayCostPerRoom * roomCount + holidaySurcharge;
  const perRoomIdr = Math.round(totalIdr / roomCount);
  return {
    ok: true,
    nights,
    room_count: roomCount,
    per_room_idr: perRoomIdr,
    total_idr: totalIdr,
    total_formatted: formatCurrency(totalIdr),
  };
}

function checkAvailabilityAndQuote(recordMap, checkInValue, checkOutValue, requestedRooms = 1) {
  const checkInTimestamp = parseDateKey(checkInValue);
  const checkOutTimestamp = parseDateKey(checkOutValue);
  const todayKey = getSingkawangTodayKey();

  if (checkInTimestamp === null || checkOutTimestamp === null) {
    return {
      ok: false,
      error: "Format tanggal tidak valid. Gunakan format YYYY-MM-DD.",
    };
  }
  if (checkInValue < todayKey) {
    return {
      ok: false,
      error: `Tanggal check-in (${formatBookingDate(checkInValue)}) sudah lewat. Hari ini adalah ${formatBookingDate(todayKey)}.`,
    };
  }
  if (checkOutTimestamp <= checkInTimestamp) {
    return {
      ok: false,
      error: "Tanggal check-out harus setelah tanggal check-in.",
    };
  }

  const nights = Math.round((checkOutTimestamp - checkInTimestamp) / DAY_MS);
  const roomCount = Number(requestedRooms);
  if (!Number.isInteger(roomCount) || roomCount < 1) {
    return { ok: false, error: "Jumlah kamar harus minimal 1." };
  }

  const baseInfo = {
    ok: true,
    check_in: checkInValue,
    check_out: checkOutValue,
    check_in_label: formatBookingDate(checkInValue),
    check_out_label: formatBookingDate(checkOutValue),
    nights,
    room_count: roomCount,
  };

  if (roomCount > 2) {
    return {
      ...baseInfo,
      status: "needs_manual_more_than_2_rooms",
      note: "Pemesanan lebih dari 2 kamar perlu konfirmasi langsung dengan admin Penginapan Hasa / Haifa.",
    };
  }

  if (nights > 14) {
    return {
      ...baseInfo,
      status: "monthly_confirmation_needed",
      note: "Masa inap lebih dari 14 malam menggunakan tarif bulanan dan perlu konfirmasi langsung dengan admin.",
    };
  }

  let holidayNights = 0;
  const nightTimestamps = [];
  for (let night = 0; night < nights; night += 1) {
    const nightTimestamp = checkInTimestamp + night * DAY_MS;
    nightTimestamps.push(nightTimestamp);
    if (isHolidayNight(nightTimestamp)) holidayNights += 1;
  }

  const isShortHolidayStay = holidayNights > 0 && nights <= 2;
  const holidaySurcharge = holidayNights > 0 && nights > 2 ? HOLIDAY_SURCHARGE : 0;
  const baseStayCostPerRoom = nightTimestamps.reduce((sum, nightTimestamp) => {
    const nightDateKey = dateKeyFromTimestamp(nightTimestamp);
    if (SPECIAL_NIGHTLY_RATES.has(nightDateKey)) return sum + SPECIAL_NIGHTLY_RATES.get(nightDateKey);
    if (isShortHolidayStay) return sum + SHORT_HOLIDAY_NIGHTLY_RATE;
    if (nights <= 2) {
      const isPeakDailyNight = new Date(nightTimestamp).getUTCDay() === 6
        || HOLIDAY_EVE_DATES.has(nightDateKey);
      return sum + (isPeakDailyNight ? DAILY_PEAK_RATE : DAILY_WEEKDAY_RATE);
    }
    return sum + (nights <= 7 ? MEDIUM_STAY_NIGHTLY_RATE : LONG_STAY_NIGHTLY_RATE);
  }, 0);

  const totalIdr = baseStayCostPerRoom * roomCount + holidaySurcharge;

  let availableForEntireStay = null;
  for (let night = 0; night < nights; night += 1) {
    const key = dateKeyFromTimestamp(checkInTimestamp + night * DAY_MS);
    const record = recordMap.get(key);
    if (!record) {
      return {
        ...baseInfo,
        status: "unknown",
        total_idr: totalIdr,
        total_formatted: formatCurrency(totalIdr),
        note: "Data ketersediaan untuk sebagian tanggal tersebut belum tercatat di kalender.",
      };
    }
    const freeRooms = Object.entries(record.rooms)
      .filter(([, occupied]) => !occupied)
      .map(([room]) => room);
    availableForEntireStay = availableForEntireStay === null
      ? freeRooms
      : availableForEntireStay.filter((room) => freeRooms.includes(room));
  }

  const availableCount = availableForEntireStay ? availableForEntireStay.length : 0;
  const isAvailable = availableCount >= roomCount;
  const onlyOneRoomAvailable = !isAvailable && roomCount > 1 && availableCount === 1;
  const oneRoomTotalIdr = baseStayCostPerRoom + holidaySurcharge;
  return {
    ...baseInfo,
    status: isAvailable ? "available" : "unavailable",
    total_idr: totalIdr,
    total_formatted: formatCurrency(totalIdr),
    partial_available_rooms: isAvailable ? roomCount : availableCount,
    ...(onlyOneRoomAvailable
      ? {
        one_room_total_idr: oneRoomTotalIdr,
        one_room_total_formatted: formatCurrency(oneRoomTotalIdr),
      }
      : {}),
    note: isAvailable
      ? "Kamar tersedia untuk tanggal tersebut (jangan sebutkan jumlah sisa kamar atau nama kamar internal)."
      : onlyOneRoomAvailable
        ? `Mohon maaf, pada rentang tanggal tersebut tidak tersedia ${roomCount} kamar — hanya tersedia 1 kamar (tarif 1 kamar: ${formatCurrency(oneRoomTotalIdr)}). WAJIB infokan ke tamu bahwa hanya bisa 1 kamar dan tawarkan apakah ingin pesan 1 kamar saja atau pilih tanggal lain.`
        : "Mohon maaf, kamar penuh pada tanggal tersebut.",
  };
}

function listUpcomingAvailability(recordMap, startDateValue, daysToCheck = 14) {
  const todayKey = getSingkawangTodayKey();
  const safeStart = parseDateKey(startDateValue) !== null && startDateValue >= todayKey
    ? startDateValue
    : todayKey;
  const startTs = parseDateKey(safeStart);
  const clampedDays = Math.max(1, Math.min(30, Number(daysToCheck) || 14));
  const results = [];

  for (let offset = 0; offset < clampedDays; offset += 1) {
    const key = dateKeyFromTimestamp(startTs + offset * DAY_MS);
    const record = recordMap.get(key);
    if (!record) continue;
    const hasFreeRoom = Object.values(record.rooms).some((occupied) => !occupied);
    results.push({
      date: key,
      date_label: formatBookingDate(key),
      status: hasFreeRoom ? "Tersedia" : "Penuh",
    });
  }
  return results;
}

async function savePendingBookingToSheet(booking) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();

  if (!webhookUrl) {
    return {
      ok: false,
      saved: false,
      error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel. Pesanan belum tercatat otomatis, arahkan tamu menunggu konfirmasi admin.",
    };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "create_pending_booking",
      ...booking,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    return {
      ok: false,
      saved: false,
      error: `Google Apps Script merespons status ${response.status}.`,
    };
  }

  const payload = await response.json();
  if (!payload || !payload.ok) {
    return {
      ok: false,
      saved: false,
      error: (payload && payload.error) || "Gagal menyimpan pesanan ke Google Sheets.",
    };
  }

  return {
    ok: true,
    saved: true,
    row: payload.row || null,
    message: "Pesanan berhasil dicatat di tab Pending_Booking (status: Menunggu Konfirmasi).",
  };
}

function findAvailableRoomsForStay(recordMap, checkInValue, checkOutValue) {
  const checkInTimestamp = parseDateKey(checkInValue);
  const checkOutTimestamp = parseDateKey(checkOutValue);
  if (checkInTimestamp === null || checkOutTimestamp === null || checkOutTimestamp <= checkInTimestamp) {
    return { ok: false, error: "Tanggal check-in/check-out tidak valid." };
  }

  const nights = Math.round((checkOutTimestamp - checkInTimestamp) / DAY_MS);
  let availableRooms = [...ROOM_NAMES];
  for (let night = 0; night < nights; night += 1) {
    const key = dateKeyFromTimestamp(checkInTimestamp + night * DAY_MS);
    const record = recordMap.get(key);
    if (!record) {
      return { ok: false, error: `Data kalender untuk tanggal ${key} belum tersedia.` };
    }
    availableRooms = availableRooms.filter((room) => !record.rooms[room]);
  }
  return { ok: true, nights, availableRooms };
}

async function lockRoomsInSheet({
  rooms,
  check_in,
  check_out,
  nama = "",
  no_wa = "",
  catatan = "",
  pembayaran_per_kamar = 0,
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "lock_booking",
      rooms,
      check_in,
      check_out,
      nama,
      no_wa,
      catatan,
      pembayaran_per_kamar: Math.round(Number(pembayaran_per_kamar) || 0),
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal mengunci kamar di tab Booking." };
  }
  await invalidateSnapshotCache();
  return {
    ok: true,
    locked_rooms: payload.locked_rooms || rooms,
    ids: payload.ids || [],
    tamu: payload.tamu || null,
    rows: payload.rows || [],
    check_in,
    check_out,
    check_in_label: formatBookingDate(check_in),
    check_out_label: formatBookingDate(check_out),
  };
}

async function deleteBookingInSheet({
  id_booking = "",
  kamar = "",
  check_in = "",
  nama = "",
  hapus_semua_cocok = false,
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "delete_booking",
      id_booking,
      kamar,
      check_in,
      nama,
      hapus_semua_cocok: Boolean(hapus_semua_cocok),
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return {
      ok: false,
      need_confirmation: Boolean(payload && payload.need_confirmation),
      matches: (payload && payload.matches) || [],
      error: (payload && payload.error) || "Gagal menghapus booking di tab Booking.",
    };
  }
  await invalidateSnapshotCache();
  return {
    ok: true,
    deleted_count: payload.deleted_count || 0,
    deleted: (payload.deleted || []).map((item) => ({
      ...item,
      check_in_label: formatBookingDate(item.check_in),
      check_out_label: formatBookingDate(item.check_out),
    })),
  };
}

async function fetchPendingBookingsFromSheet() {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const url = new URL(webhookUrl);
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);
  url.searchParams.set("include_pending", "1");

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal membaca tab Pending_Booking." };
  }
  return {
    ok: true,
    pending: Array.isArray(payload.pending) ? payload.pending : [],
  };
}

async function verifyBrimoPaymentAndLock({
  expected_amount_idr,
  rooms,
  check_in,
  check_out,
  nama = "",
  no_wa = "",
  catatan = "",
  pembayaran_per_kamar = 0,
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, verified: false, locked: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "verify_and_lock_brimo",
      expected_amount_idr,
      rooms,
      check_in,
      check_out,
      nama,
      no_wa,
      catatan,
      pembayaran_per_kamar: Math.round(Number(pembayaran_per_kamar) || 0),
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    return { ok: false, verified: false, locked: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload) {
    return { ok: false, verified: false, locked: false, error: "Respons verifikasi BRImo tidak valid." };
  }
  if (payload.locked) {
    await invalidateSnapshotCache();
  }
  return {
    ...payload,
    check_in,
    check_out,
    check_in_label: formatBookingDate(check_in),
    check_out_label: formatBookingDate(check_out),
  };
}

async function fetchRecentBrimoMutations() {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const url = new URL(webhookUrl);
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);
  url.searchParams.set("include_brimo", "1");

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal membaca mutasi BRImo dari Gmail." };
  }
  return {
    ok: true,
    mutations: Array.isArray(payload.brimo_mutations) ? payload.brimo_mutations : [],
  };
}

async function recordExpenseToSheet({
  tanggal = "",
  kategori = "",
  keterangan = "",
  nominal = 0,
  kamar = "",
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "create_expense",
      tanggal,
      kategori,
      keterangan,
      nominal: Math.round(Number(nominal) || 0),
      kamar,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return {
      ok: false,
      need_confirmation: Boolean(payload && payload.need_confirmation),
      missing_fields: (payload && payload.missing_fields) || [],
      error: (payload && payload.error) || "Gagal mencatat pengeluaran di tab Pengeluaran.",
    };
  }
  return {
    ...payload,
    tanggal_label: formatBookingDate(payload.tanggal || tanggal),
    nominal_formatted: formatCurrency(payload.nominal || nominal),
  };
}

async function fetchExpensesFromSheet(month = "", room = "") {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const url = new URL(webhookUrl);
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);
  url.searchParams.set("include_expenses", "1");
  if (/^(\d{4}-\d{2}|\d{4})$/.test(String(month || "").trim())) {
    url.searchParams.set("month", String(month).trim());
  }
  if (String(room || "").trim()) {
    url.searchParams.set("room", String(room).trim());
  }

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok || !payload.expenses) {
    return { ok: false, error: (payload && payload.error) || "Gagal membaca data pengeluaran (pastikan Code.gs terbaru sudah di-deploy)." };
  }
  const exp = payload.expenses;
  const mimiRaw = exp.mimi_billing || null;
  const mimiBilling = mimiRaw
    ? {
      ...mimiRaw,
      fee_per_room_formatted: formatCurrency(mimiRaw.fee_per_room_idr || MIMI_FEE_PER_ROOM_IDR),
      recorded_in_sheet_formatted: formatCurrency(mimiRaw.recorded_in_sheet_idr || 0),
      auto_unrecorded_formatted: formatCurrency(mimiRaw.auto_unrecorded_idr || 0),
      total_mimi_fee_formatted: formatCurrency(mimiRaw.total_mimi_fee_idr || 0),
    }
    : null;
  return {
    ok: true,
    month: exp.month || "",
    room_filter: exp.room_filter || "",
    count: exp.count || 0,
    total_idr: exp.total_idr || 0,
    total_formatted: formatCurrency(exp.total_idr || 0),
    recorded_sheet_total_idr: exp.recorded_sheet_total_idr || 0,
    recorded_sheet_total_formatted: formatCurrency(exp.recorded_sheet_total_idr || 0),
    other_expenses_idr: exp.other_expenses_idr || 0,
    other_expenses_formatted: formatCurrency(exp.other_expenses_idr || 0),
    mimi_billing: mimiBilling,
    items: (exp.items || []).map((item) => ({
      ...item,
      tanggal_label: item.tanggal ? formatBookingDate(item.tanggal) : "",
      nominal_formatted: formatCurrency(item.nominal || 0),
    })),
  };
}

async function deleteExpenseInSheet({ id = "", tanggal = "", keterangan = "" }) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "delete_expense",
      id,
      tanggal,
      keterangan,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return {
      ok: false,
      need_confirmation: Boolean(payload && payload.need_confirmation),
      matches: (payload && payload.matches) || [],
      error: (payload && payload.error) || "Gagal menghapus catatan pengeluaran.",
    };
  }
  return {
    ok: true,
    deleted: payload.deleted
      ? {
        ...payload.deleted,
        tanggal_label: payload.deleted.tanggal ? formatBookingDate(payload.deleted.tanggal) : "",
        nominal_formatted: formatCurrency(payload.deleted.nominal || 0),
      }
      : null,
  };
}

async function fetchMonthlyRoomRecap({ month = "", room = "" } = {}) {
  const todayKey = getSingkawangTodayKey();
  const cleanMonth = /^\d{4}-\d{2}$/.test(String(month || "").trim())
    ? String(month).trim()
    : todayKey.slice(0, 7);
  const cleanRoom = String(room || "").trim();

  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (webhookUrl) {
    try {
      const url = new URL(webhookUrl);
      if (webhookSecret) url.searchParams.set("secret", webhookSecret);
      url.searchParams.set("include_recap", "1");
      url.searchParams.set("month", cleanMonth);
      if (cleanRoom) url.searchParams.set("room", cleanRoom);

      const response = await fetch(url.toString(), {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) {
        const payload = await response.json();
        if (payload && payload.ok && payload.room_recap) {
          const recap = payload.room_recap;
          return {
            ok: true,
            source: "apps_script",
            month: recap.month || cleanMonth,
            room_filter: recap.room_filter || cleanRoom,
            total_bookings: recap.total_bookings || 0,
            total_nights_in_month: recap.total_nights_in_month || 0,
            unique_guests: recap.unique_guests || 0,
            items: (recap.items || []).map((item) => ({
              ...item,
              check_in_label: item.check_in ? formatBookingDate(item.check_in) : "",
              check_out_label: item.check_out ? formatBookingDate(item.check_out) : "",
            })),
          };
        }
      }
    } catch (error) {
      console.error("Gagal membaca rekap tamu bulanan dari Apps Script, fallback ke snapshot:", error.message);
    }
  }

  // Fallback jika Code.gs terbaru belum di-deploy (khusus Almaheera & Deenaya)
  const [yearNum, monthNum] = cleanMonth.split("-").map(Number);
  const monthStart = Date.UTC(yearNum, monthNum - 1, 1);
  const nextMonthStart = Date.UTC(yearNum, monthNum, 1);
  const rawFilter = cleanRoom.toLowerCase();
  const normalizedFilter = (rawFilter === "a" || rawFilter === "alma" || rawFilter === "5")
    ? "almaheera"
    : ((rawFilter === "d" || rawFilter === "dena" || rawFilter === "6") ? "deenaya" : rawFilter);

  const snapshot = await fetchDatabaseSnapshot({ includeGuests: true, fresh: true });
  const items = [];
  const uniqueGuests = new Set();
  let totalNightsInMonth = 0;

  for (const booking of snapshot.bookings || []) {
    if (normalizedFilter && booking.room.toLowerCase() !== normalizedFilter) continue;
    if (!(booking.checkIn < nextMonthStart && booking.checkOut > monthStart)) continue;
    const totalNights = Math.max(1, Math.round((booking.checkOut - booking.checkIn) / DAY_MS));
    const overlapStart = Math.max(booking.checkIn, monthStart);
    const overlapEnd = Math.min(booking.checkOut, nextMonthStart);
    const nightsInMonth = Math.max(1, Math.round((overlapEnd - overlapStart) / DAY_MS));
    totalNightsInMonth += nightsInMonth;
    if (booking.guestName) uniqueGuests.add(booking.guestName.toLowerCase());
    items.push({
      room: booking.room,
      guest_name: booking.guestName || "(Tanpa nama)",
      guest_phone: booking.guestPhone || "",
      check_in: booking.checkInKey,
      check_out: booking.checkOutKey,
      check_in_label: formatBookingDate(booking.checkInKey),
      check_out_label: formatBookingDate(booking.checkOutKey),
      nights: totalNights,
      nights_in_month: nightsInMonth,
    });
  }
  items.sort((a, b) => (a.check_in < b.check_in ? -1 : (a.check_in > b.check_in ? 1 : 0)));

  return {
    ok: true,
    source: "snapshot_fallback",
    month: cleanMonth,
    room_filter: cleanRoom,
    total_bookings: items.length,
    total_nights_in_month: totalNightsInMonth,
    unique_guests: uniqueGuests.size,
    items,
  };
}

async function fetchMonthlyIncomeRecap({ month = "", room = "" } = {}) {
  const todayKey = getSingkawangTodayKey();
  const rawPeriod = String(month || "").trim();
  const cleanPeriod = /^(\d{4}-\d{2}|\d{4})$/.test(rawPeriod)
    ? rawPeriod
    : todayKey.slice(0, 7);
  const cleanRoom = String(room || "").trim();

  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const url = new URL(webhookUrl);
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);
  url.searchParams.set("include_income", "1");
  url.searchParams.set("month", cleanPeriod);
  if (cleanRoom) url.searchParams.set("room", cleanRoom);

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok || !payload.income_recap) {
    return {
      ok: false,
      error: (payload && payload.error)
        || "Data rekap pemasukan belum tersedia dari Apps Script (pastikan Code.gs terbaru sudah di-deploy ke versi baru).",
    };
  }

  const recap = payload.income_recap;
  const filteredByRoomRaw = (recap.by_room || []).filter((entry) => ROOM_NAMES.includes(entry.room));
  const filteredMissingRaw = (recap.missing_payment_items || []).filter((item) => ROOM_NAMES.includes(item.room));
  const filteredItemsRaw = (recap.items || []).filter((item) => ROOM_NAMES.includes(item.room));

  let estimatedMissingIdr = 0;
  let estimatedMissingCount = 0;
  const estByRoom = {};
  const estByMonth = {};
  const enrichedMissing = filteredMissingRaw.map((item) => {
    let estimatedIdr = 0;
    if (ROOM_NAMES.includes(item.room) && item.check_in && item.check_out) {
      const q = calculateRoomStayQuote(item.check_in, item.check_out, 1);
      if (q.ok && q.total_idr > 0) {
        estimatedIdr = q.total_idr;
        estimatedMissingIdr += estimatedIdr;
        estimatedMissingCount += 1;
        estByRoom[item.room] = (estByRoom[item.room] || 0) + estimatedIdr;
        const itemMonth = item.month || String(item.check_in || "").slice(0, 7);
        if (itemMonth) {
          estByMonth[itemMonth] = (estByMonth[itemMonth] || 0) + estimatedIdr;
        }
      }
    }
    return {
      ...item,
      check_in_label: item.check_in ? formatBookingDate(item.check_in) : "",
      check_out_label: item.check_out ? formatBookingDate(item.check_out) : "",
      estimated_idr: estimatedIdr,
      estimated_formatted: estimatedIdr > 0 ? formatCurrency(estimatedIdr) : "",
    };
  });

  const recordedIncomeIdr = filteredByRoomRaw.reduce((sum, entry) => sum + Number(entry.income_idr || 0), 0);
  const totalBookings = filteredByRoomRaw.reduce((sum, entry) => sum + Number(entry.bookings || 0), 0);
  const paidRecordedCount = filteredByRoomRaw.reduce((sum, entry) => sum + Number(entry.paid_count || 0), 0);
  const missingPaymentCount = filteredByRoomRaw.reduce((sum, entry) => sum + Number(entry.missing_count || 0), 0);
  const totalNights = filteredByRoomRaw.reduce((sum, entry) => sum + Number(entry.nights || 0), 0);
  const totalIncomeIdr = recordedIncomeIdr + estimatedMissingIdr;
  const expenseTotalIdr = Number((recap.expense_summary && recap.expense_summary.total_idr) || 0);
  const netIncomeIdr = totalIncomeIdr - expenseTotalIdr;

  const byRoom = filteredByRoomRaw.map((entry) => {
    const recIdr = Number(entry.income_idr || 0);
    const estIdr = Number(estByRoom[entry.room] || 0);
    const combinedIdr = recIdr + estIdr;
    return {
      ...entry,
      recorded_income_idr: recIdr,
      recorded_income_formatted: formatCurrency(recIdr),
      estimated_income_idr: estIdr,
      estimated_income_formatted: formatCurrency(estIdr),
      income_idr: combinedIdr,
      income_formatted: formatCurrency(combinedIdr),
    };
  }).sort((a, b) => (b.income_idr - a.income_idr) || (a.room < b.room ? -1 : 1));

  const isStrictAppsScript = Array.isArray(recap.included_rooms);
  const byMonth = isStrictAppsScript
    ? (recap.by_month || []).map((entry) => {
      const recIdr = Number(entry.income_idr || 0);
      const estIdr = Number(estByMonth[entry.month] || 0);
      const combinedIdr = recIdr + estIdr;
      return {
        ...entry,
        recorded_income_idr: recIdr,
        recorded_income_formatted: formatCurrency(recIdr),
        estimated_income_idr: estIdr,
        estimated_income_formatted: formatCurrency(estIdr),
        income_idr: combinedIdr,
        income_formatted: formatCurrency(combinedIdr),
      };
    })
    : (cleanPeriod.length === 7
      ? [{
        month: cleanPeriod,
        bookings: totalBookings,
        paid_count: paidRecordedCount,
        missing_count: missingPaymentCount,
        nights: totalNights,
        recorded_income_idr: recordedIncomeIdr,
        recorded_income_formatted: formatCurrency(recordedIncomeIdr),
        estimated_income_idr: estimatedMissingIdr,
        estimated_income_formatted: formatCurrency(estimatedMissingIdr),
        income_idr: totalIncomeIdr,
        income_formatted: formatCurrency(totalIncomeIdr),
      }]
      : []);

  return {
    ok: true,
    month: recap.month || cleanPeriod,
    room_filter: recap.room_filter || cleanRoom,
    included_rooms: ROOM_NAMES,
    total_bookings: totalBookings,
    paid_recorded_count: paidRecordedCount,
    missing_payment_count: missingPaymentCount,
    total_nights: totalNights,
    recorded_income_idr: recordedIncomeIdr,
    recorded_income_formatted: formatCurrency(recordedIncomeIdr),
    estimated_missing_count: estimatedMissingCount,
    estimated_missing_idr: estimatedMissingIdr,
    estimated_missing_formatted: formatCurrency(estimatedMissingIdr),
    total_income_idr: totalIncomeIdr,
    total_income_formatted: formatCurrency(totalIncomeIdr),
    by_room: byRoom,
    by_month: byMonth,
    missing_payment_items: enrichedMissing,
    expense_summary: {
      count: (recap.expense_summary && recap.expense_summary.count) || 0,
      total_idr: expenseTotalIdr,
      total_formatted: formatCurrency(expenseTotalIdr),
      recorded_sheet_total_idr: (recap.expense_summary && recap.expense_summary.recorded_sheet_total_idr) || 0,
      recorded_sheet_total_formatted: formatCurrency((recap.expense_summary && recap.expense_summary.recorded_sheet_total_idr) || 0),
      other_expenses_idr: (recap.expense_summary && recap.expense_summary.other_expenses_idr) || 0,
      other_expenses_formatted: formatCurrency((recap.expense_summary && recap.expense_summary.other_expenses_idr) || 0),
      mimi_billing: (recap.expense_summary && recap.expense_summary.mimi_billing)
        ? {
          ...recap.expense_summary.mimi_billing,
          fee_per_room_formatted: formatCurrency(recap.expense_summary.mimi_billing.fee_per_room_idr || MIMI_FEE_PER_ROOM_IDR),
          total_mimi_fee_formatted: formatCurrency(recap.expense_summary.mimi_billing.total_mimi_fee_idr || 0),
          auto_unrecorded_formatted: formatCurrency(recap.expense_summary.mimi_billing.auto_unrecorded_idr || 0),
        }
        : null,
      room_filter: (recap.expense_summary && recap.expense_summary.room_filter) || cleanRoom,
    },
    net_income_idr: netIncomeIdr,
    net_income_formatted: formatCurrency(netIncomeIdr),
    items: filteredItemsRaw.map((item) => {
      const hasRecorded = Number(item.payment_idr || 0) > 0;
      let effectiveIdr = Number(item.payment_idr || 0);
      let isEstimated = false;
      if (!hasRecorded && ROOM_NAMES.includes(item.room) && item.check_in && item.check_out) {
        const q = calculateRoomStayQuote(item.check_in, item.check_out, 1);
        if (q.ok && q.total_idr > 0) {
          effectiveIdr = q.total_idr;
          isEstimated = true;
        }
      }
      return {
        ...item,
        check_in_label: item.check_in ? formatBookingDate(item.check_in) : "",
        check_out_label: item.check_out ? formatBookingDate(item.check_out) : "",
        payment_idr: effectiveIdr,
        is_estimated: isEstimated,
        payment_formatted: effectiveIdr > 0
          ? (isEstimated ? `${formatCurrency(effectiveIdr)} (estimasi)` : formatCurrency(effectiveIdr))
          : "(Belum diisi)",
      };
    }),
  };
}

async function sendFonnteMessageWithRetry(target, message, { retries = 2, timeoutMs = 20000 } = {}) {
  const token = String(process.env.FONNTE_TOKEN || "").trim();
  if (!token) {
    throw new Error("FONNTE_TOKEN belum dikonfigurasi di Environment Variables Vercel.");
  }

  const body = new URLSearchParams();
  body.set("target", target);
  body.set("message", message);

  let lastError = null;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const response = await fetch("https://api.fonnte.com/send", {
        method: "POST",
        headers: {
          Authorization: token,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        const err = new Error(`Fonnte API merespons ${response.status}: ${detail.slice(0, 200)}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json().catch(() => ({}));
      if (data && data.status === false) {
        const rejectErr = new Error(`Fonnte menolak pengiriman: ${data.reason || "status false"}`);
        rejectErr.noRetry = true;
        throw rejectErr;
      }
      return data;
    } catch (error) {
      lastError = error;
      if (error && error.noRetry) throw error;
      const status = Number(error && error.status);
      if (status && status < 500 && status !== 429) throw error;
      if (attempt + 1 < retries) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }

  const msg = lastError && lastError.message ? lastError.message : String(lastError || "timeout");
  throw new Error(`Fonnte /send gagal setelah ${retries} percobaan: ${msg}`);
}

async function recordFeedbackToSheet({
  tanggal = "",
  nama = "",
  no_wa = "",
  kamar = "",
  check_out = "",
  penilaian = "",
  saran = "",
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "create_feedback",
      tanggal,
      nama,
      no_wa,
      kamar,
      check_out,
      penilaian,
      saran,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal menyimpan saran tamu ke tab Saran_Tamu." };
  }
  return {
    ...payload,
    tanggal_label: payload.tanggal ? formatBookingDate(payload.tanggal) : "",
  };
}

async function fetchFeedbackFromSheet(month = "") {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const url = new URL(webhookUrl);
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);
  url.searchParams.set("include_feedback", "1");
  if (/^(\d{4}-\d{2}|\d{4})$/.test(String(month || "").trim())) {
    url.searchParams.set("month", String(month).trim());
  }

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok || !payload.feedback) {
    return {
      ok: false,
      error: (payload && payload.error)
        || "Data saran tamu belum tersedia dari Apps Script (pastikan Code.gs terbaru sudah di-deploy ke versi baru).",
    };
  }
  const fb = payload.feedback;
  return {
    ok: true,
    month: fb.month || "",
    count: fb.count || 0,
    ratings: fb.ratings || { sangat_puas: 0, puas: 0, tidak_puas: 0, lainnya: 0 },
    items: (fb.items || []).map((item) => ({
      ...item,
      tanggal_label: item.tanggal ? formatBookingDate(item.tanggal) : "",
      check_out_label: item.check_out ? formatBookingDate(item.check_out) : "",
    })),
  };
}

function normalizePhoneCacheKey(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

async function invalidateGuestMemoryCache(phone) {
  const keyPhone = normalizePhoneCacheKey(phone);
  if (!keyPhone) return;
  const cacheKey = `${GUEST_MEMORY_CACHE_PREFIX}${keyPhone}`;
  memoryGuestCache.delete(cacheKey);
  const redis = getRedisConfig();
  if (!redis) return;
  try {
    await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["DEL", cacheKey]]),
      signal: AbortSignal.timeout(2500),
    });
  } catch (error) {
    console.error("Gagal menghapus cache memori tamu Redis:", error.message);
  }
}

async function fetchGuestMemory(phone) {
  const keyPhone = normalizePhoneCacheKey(phone);
  if (!keyPhone) return null;
  const cacheKey = `${GUEST_MEMORY_CACHE_PREFIX}${keyPhone}`;
  const now = Date.now();

  const localEntry = memoryGuestCache.get(cacheKey);
  if (localEntry && localEntry.expiresAt > now) {
    return localEntry.data;
  }

  const redis = getRedisConfig();
  if (redis) {
    try {
      const response = await fetch(`${redis.url}/get/${encodeURIComponent(cacheKey)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        signal: AbortSignal.timeout(2200),
      });
      if (response.ok) {
        const data = await response.json();
        if (data && typeof data.result === "string") {
          const parsed = JSON.parse(data.result);
          const guestMem = parsed && parsed.found ? parsed.data : null;
          memoryGuestCache.set(cacheKey, {
            expiresAt: now + GUEST_MEMORY_CACHE_TTL_SECONDS * 1000,
            data: guestMem,
          });
          return guestMem;
        }
      }
    } catch (error) {
      console.error("Gagal membaca cache memori tamu Redis:", error.message);
    }
  }

  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) return null;

  try {
    const url = new URL(webhookUrl);
    if (webhookSecret) url.searchParams.set("secret", webhookSecret);
    url.searchParams.set("guest_phone", keyPhone);
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      redirect: "follow",
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    if (!payload || !payload.ok) return null;
    const guestMem = payload.guest_memory || null;
    const ttlSeconds = guestMem ? GUEST_MEMORY_CACHE_TTL_SECONDS : 300;
    memoryGuestCache.set(cacheKey, {
      expiresAt: now + ttlSeconds * 1000,
      data: guestMem,
    });
    if (redis) {
      fetch(`${redis.url}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redis.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["SET", cacheKey, JSON.stringify({ found: Boolean(guestMem), data: guestMem }), "EX", ttlSeconds],
        ]),
        signal: AbortSignal.timeout(2200),
      }).catch(() => {});
    }
    return guestMem;
  } catch (error) {
    console.error("Gagal mengambil memori tamu dari Apps Script:", error.message);
    return null;
  }
}

async function saveHaifaMemoryToSheet({
  topik,
  isi_memori,
  sumber = "Admin Bang Arief",
  id_log_belajar = "",
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "save_memory",
      topik: String(topik || "").trim(),
      isi_memori: String(isi_memori || "").trim(),
      sumber: String(sumber || "Admin Bang Arief").trim(),
      id_log_belajar: String(id_log_belajar || "").trim(),
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return {
      ok: false,
      error: (payload && payload.error) === "Aksi tidak dikenali."
        ? "Code.gs terbaru (fitur Memori_Haifa) belum di-deploy di Google Apps Script."
        : ((payload && payload.error) || "Gagal menyimpan memori ke tab Memori_Haifa."),
    };
  }
  await invalidateSnapshotCache();
  return payload;
}

async function deleteHaifaMemoryFromSheet({ id_memori = "", topik = "" }) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "delete_memory",
      id_memori: String(id_memori || "").trim(),
      topik: String(topik || "").trim(),
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return {
      ok: false,
      ...(payload && payload.need_confirmation ? { need_confirmation: true, matches: payload.matches || [] } : {}),
      error: (payload && payload.error) === "Aksi tidak dikenali."
        ? "Code.gs terbaru (fitur Memori_Haifa) belum di-deploy di Google Apps Script."
        : ((payload && payload.error) || "Gagal menghapus memori dari tab Memori_Haifa."),
    };
  }
  await invalidateSnapshotCache();
  return payload;
}

async function fetchHaifaMemoryOverview(keyword = "") {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const url = new URL(webhookUrl);
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);
  url.searchParams.set("include_memory", "1");
  if (String(keyword || "").trim()) {
    url.searchParams.set("keyword", String(keyword).trim());
  }

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal membaca memori Haifa." };
  }
  return {
    ok: true,
    memories: Array.isArray(payload.memories) ? payload.memories : [],
    learning_logs: payload.learning_logs || { pending_count: 0, items: [] },
    guest_memories_count: Number(payload.guest_memories_count || 0),
  };
}

async function recordLearningQuestionToSheet({
  nama_tamu = "",
  no_wa = "",
  topik_ringkas = "",
  pertanyaan_tamu = "",
  jawaban_sementara = "",
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "record_learning_question",
      nama_tamu: String(nama_tamu || "").trim(),
      no_wa: String(no_wa || "").trim(),
      topik_ringkas: String(topik_ringkas || "").trim(),
      pertanyaan_tamu: String(pertanyaan_tamu || "").trim(),
      jawaban_sementara: String(jawaban_sementara || "Diarahkan ke Bang Arief").trim(),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal mencatat pertanyaan baru ke Log_Belajar." };
  }
  return payload;
}

async function upsertGuestMemoryToSheet({
  no_wa,
  nama_tamu = "",
  ringkasan_preferensi = "",
  riwayat_inap = "",
  catatan_admin = "",
  is_admin = false,
}) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (!webhookUrl) {
    return { ok: false, error: "GSHEET_WEBHOOK_URL belum dikonfigurasi di Vercel." };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      secret: webhookSecret,
      action: "upsert_guest_memory",
      no_wa: String(no_wa || "").trim(),
      nama_tamu: String(nama_tamu || "").trim(),
      ringkasan_preferensi: String(ringkasan_preferensi || "").trim(),
      riwayat_inap: String(riwayat_inap || "").trim(),
      catatan_admin: is_admin ? String(catatan_admin || "").trim() : "",
      is_admin: Boolean(is_admin),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return { ok: false, error: `Google Apps Script merespons status ${response.status}.` };
  }
  const payload = await response.json();
  if (!payload || !payload.ok) {
    return { ok: false, error: (payload && payload.error) || "Gagal menyimpan memori tamu." };
  }
  await invalidateGuestMemoryCache(no_wa);
  return payload;
}

module.exports = {
  ROOM_NAMES,
  MIMI_FEE_PER_ROOM_IDR,
  MIMI_FEE_START_MONTH,
  getSingkawangTodayKey,
  formatBookingDate,
  formatCurrency,
  fetchDatabaseSnapshot,
  invalidateSnapshotCache,
  sendFonnteMessageWithRetry,
  calculateRoomStayQuote,
  checkAvailabilityAndQuote,
  listUpcomingAvailability,
  savePendingBookingToSheet,
  findAvailableRoomsForStay,
  lockRoomsInSheet,
  deleteBookingInSheet,
  fetchPendingBookingsFromSheet,
  verifyBrimoPaymentAndLock,
  fetchRecentBrimoMutations,
  recordExpenseToSheet,
  fetchExpensesFromSheet,
  deleteExpenseInSheet,
  fetchMonthlyRoomRecap,
  fetchMonthlyIncomeRecap,
  recordFeedbackToSheet,
  fetchFeedbackFromSheet,
  fetchGuestMemory,
  saveHaifaMemoryToSheet,
  deleteHaifaMemoryFromSheet,
  fetchHaifaMemoryOverview,
  recordLearningQuestionToSheet,
  upsertGuestMemoryToSheet,
};
