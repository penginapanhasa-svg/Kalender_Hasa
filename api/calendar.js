const SHEET_ID = "1z4kvC14xiNYgykv_8X3R70SGmDsIK2yUWZn7b1YYTOI";
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=Booking&tq=select%20D%2CE%2CF%2CG`;
const ROOM_NAMES = ["Almaheera", "Deenaya"];
const ROOM_BY_NUMBER = { "5": "Almaheera", "6": "Deenaya" };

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
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
    const date = new Date(timestamp);
    if (
      date.getUTCFullYear() !== Number(year)
      || date.getUTCMonth() !== Number(month) - 1
      || date.getUTCDate() !== Number(day)
    ) return null;
    return timestamp;
  }

  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;

  const [, day, month, year] = match;
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (date.getUTCDate() !== Number(day) || date.getUTCMonth() !== Number(month) - 1) return null;
  return timestamp;
}

async function fetchBookingsFromAppsScript(signal) {
  const webhookUrl = String(process.env.GSHEET_WEBHOOK_URL || "").trim();
  if (!webhookUrl) return null;

  const url = new URL(webhookUrl);
  const webhookSecret = String(process.env.GSHEET_WEBHOOK_SECRET || "").trim();
  if (webhookSecret) url.searchParams.set("secret", webhookSecret);

  const upstream = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "Cache-Control": "no-cache",
    },
    redirect: "follow",
    cache: "no-store",
    signal,
  });
  if (!upstream.ok) {
    throw new Error(`Apps Script merespons dengan status ${upstream.status}.`);
  }

  const payload = await upstream.json();
  if (!payload || !payload.ok || !Array.isArray(payload.bookings)) {
    throw new Error((payload && payload.error) || "Format data dari Apps Script tidak valid.");
  }

  return payload.bookings.flatMap((item) => {
    const rawRoom = String(item.room || "").trim();
    const room = ROOM_NAMES.includes(rawRoom) ? rawRoom : ROOM_BY_NUMBER[rawRoom];
    if (!ROOM_NAMES.includes(room)) return [];

    const checkIn = parseSheetDate(item.checkIn);
    const checkOut = parseSheetDate(item.checkOut);
    if (checkIn === null || checkOut === null || checkOut <= checkIn) return [];
    return [{ room, checkIn, checkOut }];
  });
}

function rowsToBookings(csv) {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new Error("Data pemesanan kosong.");

  const headers = rows[0].map((header) => header.replace(/^\uFEFF/, "").trim());
  const lowerHeaders = headers.map((header) => header.toLowerCase());
  const column = (name) => lowerHeaders.indexOf(name.toLowerCase());
  const labelColumn = column("label_kalender") !== -1
    ? column("label_kalender")
    : column("label_kalendar");
  const roomColumn = column("kamar");
  const required = ["Check_in", "Check_out"];

  const missing = required.filter((name) => column(name) === -1);
  if (labelColumn === -1 && roomColumn === -1) missing.push("label_kalender atau kamar");
  if (missing.length) {
    throw new Error(`Kolom spreadsheet tidak sesuai: ${missing.join(", ")}.`);
  }

  return rows.slice(1).flatMap((cells) => {
    const labelRoom = labelColumn === -1 ? "" : String(cells[labelColumn] || "").trim();
    const roomNumber = roomColumn === -1 ? "" : String(cells[roomColumn] || "").trim();
    const room = ROOM_NAMES.includes(labelRoom) ? labelRoom : ROOM_BY_NUMBER[roomNumber];
    if (!ROOM_NAMES.includes(room)) return [];

    const checkIn = parseSheetDate(cells[column("Check_in")]);
    const checkOut = parseSheetDate(cells[column("Check_out")]);
    if (checkIn === null || checkOut === null || checkOut <= checkIn) {
      throw new Error(`Tanggal pemesanan untuk kamar ${room} tidak valid.`);
    }
    return [{ room, checkIn, checkOut }];
  });
}

function bookingsToRecords(bookings) {
  if (bookings.length === 0) throw new Error("Tidak ada pemesanan untuk Almaheera atau Deenaya.");

  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const firstDay = Math.min(today, ...bookings.map((booking) => booking.checkIn));
  const lastDay = Math.max(today + 365 * 86400000, ...bookings.map((booking) => booking.checkOut));
  const records = [];

  for (let timestamp = firstDay; timestamp <= lastDay; timestamp += 86400000) {
    const date = new Date(timestamp);
    const dateKey = date.toISOString().slice(0, 10);
    const occupiedRooms = Object.fromEntries(ROOM_NAMES.map((room) => [
      room,
      bookings.some((booking) => (
        booking.room === room && booking.checkIn <= timestamp && booking.checkOut > timestamp
      )),
    ]));
    const roomsToClean = Object.fromEntries(ROOM_NAMES.map((room) => [
      room,
      bookings.some((booking) => booking.room === room && booking.checkOut === timestamp),
    ]));
    const totalOccupied = ROOM_NAMES.filter((room) => occupiedRooms[room]).length;

    records.push({
      date: dateKey,
      weekday: new Intl.DateTimeFormat("id-ID", { weekday: "long", timeZone: "UTC" }).format(date),
      rooms: occupiedRooms,
      roomsToClean,
      totalCapacity: ROOM_NAMES.length,
      totalOccupied,
      totalOccupancy: (totalOccupied / ROOM_NAMES.length) * 100,
    });
  }

  return records;
}

module.exports = async function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({ error: "Metode tidak diizinkan." });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    let bookings = null;
    if (process.env.GSHEET_WEBHOOK_URL) {
      try {
        bookings = await fetchBookingsFromAppsScript(controller.signal);
      } catch (appsScriptError) {
        console.error("Gagal membaca Apps Script, mencoba fallback CSV:", appsScriptError.message);
      }
    }

    if (bookings === null) {
      const upstream = await fetch(CSV_URL, {
        headers: {
          Accept: "text/csv",
          "Cache-Control": "no-cache",
        },
        cache: "no-store",
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new Error(`Google Sheets merespons dengan status ${upstream.status}.`);
      }
      bookings = rowsToBookings(await upstream.text());
    }

    const records = bookingsToRecords(bookings);

    response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return response.status(200).json({ records });
  } catch (error) {
    console.error("Gagal membaca data kamar Google Sheets:", error);
    const message = error.name === "AbortError"
      ? "Waktu tunggu untuk memuat data ketersediaan habis. Silakan muat ulang."
      : "Data ketersediaan kamar sementara belum dapat dimuat. Silakan coba lagi beberapa saat.";
    return response.status(502).json({ error: message });
  } finally {
    clearTimeout(timeout);
  }
};
