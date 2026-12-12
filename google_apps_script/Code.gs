/**
 * Google Apps Script Bridge untuk Chatbot WhatsApp Haifa — Penginapan Hasa
 *
 * Cara pasang:
 * 1. Buka Google Sheet Penginapan Hasa → klik Ekstensi (Extensions) → Apps Script.
 * 2. Hapus isi lama lalu tempel seluruh kode ini.
 * 3. Ganti nilai BOT_SECRET di bawah dengan kata sandi acak buatanmu sendiri
 *    (nilai yang sama nanti dimasukkan ke Vercel sebagai GSHEET_WEBHOOK_SECRET).
 * 4. Klik Deploy → New deployment → pilih Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Salin Web app URL dan masukkan ke Vercel sebagai GSHEET_WEBHOOK_URL.
 */

const BOT_SECRET = "GANTI_DENGAN_SECRET_ACAK_KAMU";
const BOOKING_SHEET_NAME = "Booking";
const PENDING_SHEET_NAME = "Pending_Booking";
const INFO_SHEET_NAME = "Info_Bot";
const ROOM_NAMES = ["Almaheera", "Deenaya"];
const ROOM_BY_NUMBER = { "5": "Deenaya", "6": "Almaheera" };

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function isAuthorized(secret) {
  if (!BOT_SECRET || BOT_SECRET === "GANTI_DENGAN_SECRET_ACAK_KAMU") {
    return true;
  }
  return String(secret || "").trim() === BOT_SECRET;
}

function formatCellDate(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, "Asia/Pontianak", "yyyy-MM-dd");
  }
  return String(value || "").trim();
}

function readBookings(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map((header) => String(header || "").trim());
  const labelCol = headers.indexOf("label_kalender") !== -1
    ? headers.indexOf("label_kalender")
    : headers.indexOf("label_kalendar");
  const roomCol = headers.indexOf("kamar");
  const checkInCol = headers.indexOf("Check_in");
  const checkOutCol = headers.indexOf("Check_out");
  if (checkInCol === -1 || checkOutCol === -1) return [];

  const bookings = [];
  for (let index = 1; index < values.length; index += 1) {
    const row = values[index];
    const labelRoom = labelCol === -1 ? "" : String(row[labelCol] || "").trim();
    const roomNumber = roomCol === -1 ? "" : String(row[roomCol] || "").trim();
    const room = ROOM_NAMES.indexOf(labelRoom) !== -1
      ? labelRoom
      : ROOM_BY_NUMBER[roomNumber];
    if (!room) continue;

    const checkIn = formatCellDate(row[checkInCol]);
    const checkOut = formatCellDate(row[checkOutCol]);
    if (!checkIn || !checkOut) continue;

    bookings.push({ room, checkIn, checkOut });
  }
  return bookings;
}

function readBotInfo(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(INFO_SHEET_NAME);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const items = [];
  for (let index = 1; index < values.length; index += 1) {
    const topic = String(values[index][0] || "").trim();
    const value = String(values[index][1] || "").trim();
    if (topic && value) {
      items.push({ topic, value });
    }
  }
  return items;
}

function getOrCreatePendingSheet(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(PENDING_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(PENDING_SHEET_NAME);
    const headers = [
      "Waktu_Masuk",
      "Nama_Tamu",
      "No_WhatsApp",
      "Check_in",
      "Check_out",
      "Jumlah_Kamar",
      "Lama_Malam",
      "Estimasi_Total",
      "Catatan",
      "Status",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function doGet(e) {
  const secret = e && e.parameter ? e.parameter.secret : "";
  if (!isAuthorized(secret)) {
    return jsonResponse({ ok: false, error: "Secret tidak valid." });
  }

  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    return jsonResponse({
      ok: true,
      bookings: readBookings(spreadsheet),
      info: readBotInfo(spreadsheet),
    });
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error) });
  }
}

function doPost(e) {
  let payload = {};
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    payload = JSON.parse(raw);
  } catch (error) {
    return jsonResponse({ ok: false, error: "Body JSON tidak valid." });
  }

  if (!isAuthorized(payload.secret)) {
    return jsonResponse({ ok: false, error: "Secret tidak valid." });
  }

  if (payload.action !== "create_pending_booking") {
    return jsonResponse({ ok: false, error: "Aksi tidak dikenali." });
  }

  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = getOrCreatePendingSheet(spreadsheet);
    const timestamp = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");

    sheet.appendRow([
      timestamp,
      String(payload.nama || "").trim(),
      String(payload.no_wa || "").trim(),
      String(payload.check_in_label || payload.check_in || "").trim(),
      String(payload.check_out_label || payload.check_out || "").trim(),
      Number(payload.jumlah_kamar || 1),
      Number(payload.lama_malam || 1),
      String(payload.estimasi_total || "").trim(),
      String(payload.catatan || "").trim(),
      String(payload.status || "Menunggu Konfirmasi").trim(),
    ]);

    return jsonResponse({
      ok: true,
      row: sheet.getLastRow(),
    });
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error) });
  }
}
