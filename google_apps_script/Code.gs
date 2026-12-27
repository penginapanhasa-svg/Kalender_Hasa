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

const BOT_SECRET = "Ayu2751994!";
const BOOKING_SHEET_NAME = "Booking";
const TAMU_SHEET_NAME = "Tamu";
const PENDING_SHEET_NAME = "Pending_Booking";
const INFO_SHEET_NAME = "Info_Bot";
const MUTASI_SHEET_NAME = "Mutasi_BRI";
const EXPENSE_SHEET_NAME = "Pengeluaran";
const FEEDBACK_SHEET_NAME = "Saran_Tamu";
const MEMORY_SHEET_NAME = "Memori_Haifa";
const LEARNING_LOG_SHEET_NAME = "Log_Belajar";
const GUEST_MEMORY_SHEET_NAME = "Memori_Tamu";
const MIMI_FEE_PER_ROOM_IDR = 30000;
const MIMI_FEE_START_MONTH = "2026-12";
const MIMI_EXPENSE_CATEGORY = "Penagihan Kak Mimi";
const BRI_ACCOUNT_SUFFIX = "0509";
const TRUSTED_BRIMO_FORWARDER = "ariefyuandi6693@gmail.com";
const ROOM_NAMES = ["Almaheera", "Deenaya"];
const ROOM_BY_NUMBER = { "5": "Almaheera", "6": "Deenaya" };
const NUMBER_BY_ROOM = { Almaheera: 5, Deenaya: 6 };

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

function buildGuestPhoneLookup(spreadsheet) {
  const byName = {};
  const byId = {};

  const tamuSheet = findSheetCaseInsensitive(spreadsheet, TAMU_SHEET_NAME);
  if (tamuSheet && tamuSheet.getLastRow() >= 2) {
    const lastCol = tamuSheet.getLastColumn();
    const rawHeaders = tamuSheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const idCol = findColumnByAliases(rawHeaders, ["id", "id_tamu", "tamu_id"]);
    const nameCol = findColumnByAliases(rawHeaders, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]);
    const phoneCol = findColumnByAliases(rawHeaders, [
      "nomor_wa",
      "no_wa",
      "no_hp",
      "nomor_hp",
      "whatsapp",
      "wa",
      "hp",
      "telepon",
      "no_telepon",
      "no_telp",
      "telp",
      "kontak",
    ]);
    if (phoneCol !== -1) {
      const values = tamuSheet.getRange(2, 1, tamuSheet.getLastRow() - 1, lastCol).getValues();
      for (let i = 0; i < values.length; i += 1) {
        const phone = String(values[i][phoneCol] || "").trim();
        if (!phone) continue;
        const nameKey = nameCol === -1 ? "" : String(values[i][nameCol] || "").trim().toLowerCase();
        const idKey = idCol === -1 ? "" : String(values[i][idCol] || "").trim().toLowerCase();
        if (nameKey && !byName[nameKey]) byName[nameKey] = phone;
        if (idKey && !byId[idKey]) byId[idKey] = phone;
      }
    }
  }

  const pendingSheet = spreadsheet.getSheetByName(PENDING_SHEET_NAME);
  if (pendingSheet && pendingSheet.getLastRow() >= 2) {
    const pendingValues = pendingSheet.getDataRange().getValues();
    const pHeaders = pendingValues[0];
    const pNameCol = findColumnByAliases(pHeaders, ["nama_tamu", "tamu", "nama"]);
    const pPhoneCol = findColumnByAliases(pHeaders, ["no_whatsapp", "nomor_wa", "no_wa", "no_hp"]);
    if (pNameCol !== -1 && pPhoneCol !== -1) {
      for (let i = pendingValues.length - 1; i >= 1; i -= 1) {
        const nameKey = String(pendingValues[i][pNameCol] || "").trim().toLowerCase();
        const phone = String(pendingValues[i][pPhoneCol] || "").trim();
        if (nameKey && phone && !byName[nameKey]) {
          byName[nameKey] = phone;
        }
      }
    }
  }

  return { byName, byId };
}

function readBookings(spreadsheet, includeGuests) {
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0];
  const labelCol = findColumnByAliases(headers, ["label_kalender", "label_kalendar"]);
  const roomCol = findColumnByAliases(headers, ["kamar"]);
  const checkInCol = findColumnByAliases(headers, ["check_in", "checkin"]);
  const checkOutCol = findColumnByAliases(headers, ["check_out", "checkout"]);
  if (checkInCol === -1 || checkOutCol === -1) return [];

  const idTamuCol = includeGuests ? findColumnByAliases(headers, ["id_tamu", "tamu_id"]) : -1;
  const namaCol = includeGuests ? findColumnByAliases(headers, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]) : -1;
  const hpCol = includeGuests
    ? findColumnByAliases(headers, ["nomor_wa", "no_wa", "no_hp", "nomor_hp", "no_telepon", "no_telp", "telepon", "telp", "hp", "whatsapp", "wa"])
    : -1;
  const phoneLookup = includeGuests ? buildGuestPhoneLookup(spreadsheet) : null;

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

    const item = { room, checkIn, checkOut };
    if (includeGuests) {
      const guestName = namaCol === -1 ? "" : String(row[namaCol] || "").trim();
      const guestId = idTamuCol === -1 ? "" : String(row[idTamuCol] || "").trim();
      let guestPhone = hpCol === -1 ? "" : String(row[hpCol] || "").trim();
      if (!guestPhone && phoneLookup) {
        if (guestId && phoneLookup.byId[guestId.toLowerCase()]) {
          guestPhone = phoneLookup.byId[guestId.toLowerCase()];
        } else if (guestName && phoneLookup.byName[guestName.toLowerCase()]) {
          guestPhone = phoneLookup.byName[guestName.toLowerCase()];
        }
      }
      item.guestName = guestName;
      item.guestPhone = guestPhone;
    }
    bookings.push(item);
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

function readPendingBookings(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(PENDING_SHEET_NAME);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map((header) => String(header || "").trim());
  const rows = [];
  const startRow = Math.max(1, values.length - 15);
  for (let index = startRow; index < values.length; index += 1) {
    const entry = {};
    for (let col = 0; col < headers.length; col += 1) {
      if (!headers[col]) continue;
      entry[headers[col]] = formatCellDate(values[index][col]);
    }
    rows.push(entry);
  }
  return rows.reverse();
}

function parseIsoDateToLocalDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function markMatchingPendingStatus(spreadsheet, guestName, newStatus) {
  const sheet = spreadsheet.getSheetByName(PENDING_SHEET_NAME);
  if (!sheet || !guestName) return;

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return;
  const headers = values[0].map((header) => String(header || "").trim().toLowerCase());
  const nameCol = headers.indexOf("nama_tamu");
  const statusCol = headers.indexOf("status");
  if (statusCol === -1) return;

  const targetName = String(guestName || "").trim().toLowerCase();
  for (let index = values.length - 1; index >= 1; index -= 1) {
    const rowName = nameCol === -1 ? "" : String(values[index][nameCol] || "").trim().toLowerCase();
    if (targetName && rowName === targetName) {
      sheet.getRange(index + 1, statusCol + 1).setValue(newStatus);
      break;
    }
  }
}

function deleteBookingsFromSheet(spreadsheet, payload) {
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  if (!sheet) {
    return { ok: false, error: "Tab Booking tidak ditemukan di spreadsheet." };
  }

  const targetId = String(payload.id_booking || "").trim().toLowerCase();
  const targetCheckIn = String(payload.check_in || "").trim();
  const targetRoom = String(payload.kamar || "").trim().toLowerCase();
  const targetNama = String(payload.nama || "").trim().toLowerCase();
  const deleteAllMatches = Boolean(payload.hapus_semua_cocok);

  if (!targetId && !targetCheckIn && !targetNama) {
    return {
      ok: false,
      error: "Minimal sebutkan ID booking, tanggal check-in, atau nama tamu yang ingin dihapus.",
    };
  }

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    return { ok: false, error: "Tab Booking masih kosong." };
  }

  const lowerHeaders = values[0].map((h) => String(h || "").trim().toLowerCase());
  const findCol = (candidates) => {
    for (let i = 0; i < candidates.length; i += 1) {
      const idx = lowerHeaders.indexOf(candidates[i]);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idCol = findCol(["id", "id_booking", "booking_id"]);
  const kamarCol = findCol(["kamar"]);
  const labelCol = findCol(["label_kalender", "label_kalendar"]);
  const checkInCol = findCol(["check_in"]);
  const checkOutCol = findCol(["check_out"]);
  const namaCol = findCol(["nama", "nama_tamu", "tamu", "name"]);

  const matches = [];
  for (let index = 1; index < values.length; index += 1) {
    const row = values[index];
    const rowId = idCol === -1 ? "" : String(row[idCol] || "").trim();
    const labelRoom = labelCol === -1 ? "" : String(row[labelCol] || "").trim();
    const roomNum = kamarCol === -1 ? "" : String(row[kamarCol] || "").trim();
    const rowRoom = ROOM_NAMES.indexOf(labelRoom) !== -1
      ? labelRoom
      : (ROOM_BY_NUMBER[roomNum] || "");
    const rowCheckIn = checkInCol === -1 ? "" : formatCellDate(row[checkInCol]);
    const rowCheckOut = checkOutCol === -1 ? "" : formatCellDate(row[checkOutCol]);
    const rowNama = namaCol === -1 ? "" : String(row[namaCol] || "").trim();

    if (targetId && rowId.toLowerCase() !== targetId) continue;
    if (targetCheckIn && rowCheckIn !== targetCheckIn) continue;
    if (targetRoom && rowRoom.toLowerCase() !== targetRoom) continue;
    if (targetNama && rowNama.toLowerCase().indexOf(targetNama) === -1) continue;

    matches.push({
      rowNumber: index + 1,
      id: rowId,
      room: rowRoom,
      nama: rowNama,
      check_in: rowCheckIn,
      check_out: rowCheckOut,
    });
  }

  if (matches.length === 0) {
    return {
      ok: false,
      error: "Tidak ditemukan data booking yang cocok di tab Booking.",
    };
  }

  if (matches.length > 1 && !deleteAllMatches) {
    return {
      ok: false,
      need_confirmation: true,
      error: `Ditemukan ${matches.length} data booking yang cocok. Mohon konfirmasi kamar / ID spesifik atau sebutkan hapus keduanya.`,
      matches,
    };
  }

  const sortedDesc = matches.slice().sort((a, b) => b.rowNumber - a.rowNumber);
  for (let i = 0; i < sortedDesc.length; i += 1) {
    sheet.deleteRow(sortedDesc[i].rowNumber);
    if (sortedDesc[i].id) {
      deleteAutoMimiExpenseForBookingId(spreadsheet, sortedDesc[i].id);
    }
    if (sortedDesc[i].nama) {
      markMatchingPendingStatus(spreadsheet, sortedDesc[i].nama, "Dibatalkan (Dihapus Admin)");
    }
  }

  return {
    ok: true,
    deleted_count: matches.length,
    deleted: matches,
  };
}

function generateNextBookingId(sheet, idCol, offsetIndex) {
  const lastRow = sheet.getLastRow();
  let lastId = "";
  if (lastRow >= 2) {
    const colValues = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
    for (let index = colValues.length - 1; index >= 0; index -= 1) {
      const candidate = String(colValues[index][0] || "").trim();
      if (candidate) {
        lastId = candidate;
        break;
      }
    }
  }

  if (/^\d+$/.test(lastId)) {
    const nextNum = Number(lastId) + 1 + offsetIndex;
    return lastId.length > 1 && lastId.charAt(0) === "0"
      ? String(nextNum).padStart(lastId.length, "0")
      : nextNum;
  }

  const prefixMatch = /^([A-Za-z_-]+)(\d+)$/.exec(lastId);
  if (prefixMatch) {
    const prefix = prefixMatch[1];
    const digits = prefixMatch[2];
    const nextNum = Number(digits) + 1 + offsetIndex;
    return `${prefix}${String(nextNum).padStart(digits.length, "0")}`;
  }

  return Utilities.getUuid().replace(/-/g, "").slice(0, 8);
}

function findSheetCaseInsensitive(spreadsheet, targetName) {
  const exact = spreadsheet.getSheetByName(targetName);
  if (exact) return exact;
  const lowerTarget = String(targetName || "").trim().toLowerCase();
  const sheets = spreadsheet.getSheets();
  for (let i = 0; i < sheets.length; i += 1) {
    if (sheets[i].getName().trim().toLowerCase() === lowerTarget) {
      return sheets[i];
    }
  }
  for (let i = 0; i < sheets.length; i += 1) {
    if (sheets[i].getName().trim().toLowerCase().indexOf(lowerTarget) !== -1) {
      return sheets[i];
    }
  }
  return null;
}

function normalizeHeaderKey(header) {
  return String(header || "").trim().toLowerCase().replace(/[\s._-]+/g, "");
}

function findColumnByAliases(headers, aliases) {
  const normalizedHeaders = headers.map(normalizeHeaderKey);
  const normalizedAliases = aliases.map(normalizeHeaderKey);
  for (let i = 0; i < normalizedAliases.length; i += 1) {
    const idx = normalizedHeaders.indexOf(normalizedAliases[i]);
    if (idx !== -1) return idx;
  }
  return -1;
}

function normalizePhoneCompare(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.indexOf("62") === 0) return `0${digits.slice(2)}`;
  return digits;
}

function parseIndonesianAmount(raw) {
  if (typeof raw === "number") {
    return isNaN(raw) ? 0 : Math.round(raw);
  }
  let text = String(raw || "").trim();
  if (!text) return 0;
  const isNegative = /^-/.test(text);
  if (/,\d{1,2}$/.test(text)) {
    text = text.replace(/,\d{1,2}$/, "");
  } else if (/\.\d{1,2}$/.test(text) && !/\.\d{3}$/.test(text)) {
    text = text.replace(/\.\d{1,2}$/, "");
  }
  const digits = text.replace(/\D/g, "");
  if (!digits) return 0;
  const num = Number(digits);
  if (isNaN(num)) return 0;
  return isNegative ? -num : num;
}

function getExpenseColumnIndexes(headers) {
  const normalizedHeaders = headers.map(normalizeHeaderKey);
  const idCol = findColumnByAliases(headers, ["id", "id_pengeluaran", "expense_id"]);
  const dateCol = findColumnByAliases(headers, ["tanggal", "tgl", "date", "tanggal_pengeluaran"]);
  let catCol = findColumnByAliases(headers, [
    "kategori_pengeluaran",
    "kategori",
    "jenis_pengeluaran",
    "jenis",
    "pos_pengeluaran",
    "pos",
    "category",
  ]);
  if (catCol === -1) {
    for (let i = 0; i < normalizedHeaders.length; i += 1) {
      if (normalizedHeaders[i].indexOf("kategori") === 0 || normalizedHeaders[i].indexOf("jenis") === 0) {
        catCol = i;
        break;
      }
    }
  }
  let descCol = findColumnByAliases(headers, [
    "keterangan",
    "keterangan_pengeluaran",
    "uraian",
    "deskripsi",
    "rincian",
    "detail",
    "item",
    "nama_pengeluaran",
    "pengeluaran",
    "catatan",
    "notes",
  ]);
  if (descCol === -1) {
    for (let i = 0; i < normalizedHeaders.length; i += 1) {
      if (i === catCol || i === idCol || i === dateCol) continue;
      if (
        normalizedHeaders[i].indexOf("keterangan") !== -1
        || normalizedHeaders[i].indexOf("rincian") !== -1
        || normalizedHeaders[i].indexOf("uraian") !== -1
        || normalizedHeaders[i].indexOf("deskripsi") !== -1
      ) {
        descCol = i;
        break;
      }
    }
  }
  const amountCol = findColumnByAliases(headers, ["nominal", "nominal_idr", "jumlah", "biaya", "harga", "total", "nilai", "amount"]);
  const roomCol = findColumnByAliases(headers, ["kamar", "unit", "room"]);
  const timeCol = findColumnByAliases(headers, ["waktu_catat", "waktu_masuk", "timestamp", "created_at"]);
  return { idCol, dateCol, catCol, descCol, amountCol, roomCol, timeCol };
}

function normalizeRoomFilterName(roomFilter) {
  const raw = String(roomFilter || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "a" || raw === "alma" || raw === "5") return "almaheera";
  if (raw === "d" || raw === "dena" || raw === "6") return "deenaya";
  return raw;
}

function findLastPopulatedRow(sheet, colIndexes) {
  const maxRow = sheet.getLastRow();
  if (maxRow < 2) return 1;
  const lastCol = sheet.getLastColumn();
  const values = sheet.getRange(2, 1, maxRow - 1, lastCol).getValues();
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const row = values[index];
    for (let c = 0; c < colIndexes.length; c += 1) {
      const col = colIndexes[c];
      if (col !== -1 && String(row[col] || "").trim() !== "") {
        return index + 2;
      }
    }
  }
  return 1;
}

function upsertGuestInTamuSheet(spreadsheet, guestName, guestPhone) {
  const cleanName = String(guestName || "").trim();
  const cleanPhone = String(guestPhone || "").trim();
  if (!cleanName && !cleanPhone) return null;

  const sheet = findSheetCaseInsensitive(spreadsheet, TAMU_SHEET_NAME);
  if (!sheet) return null;

  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return null;

  const rawHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idCol = findColumnByAliases(rawHeaders, ["id", "id_tamu", "tamu_id"]);
  const nameCol = findColumnByAliases(rawHeaders, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]);
  const phoneCol = findColumnByAliases(rawHeaders, [
    "nomor_wa",
    "no_wa",
    "no_hp",
    "nomor_hp",
    "whatsapp",
    "wa",
    "hp",
    "telepon",
    "no_telepon",
    "no_telp",
    "telp",
    "kontak",
  ]);
  if (nameCol === -1 && phoneCol === -1) return null;

  const normalizedPhone = normalizePhoneCompare(cleanPhone);
  const lowerName = cleanName.toLowerCase();
  const lastPopulatedRow = findLastPopulatedRow(sheet, [idCol, nameCol, phoneCol]);

  if (lastPopulatedRow >= 2) {
    const values = sheet.getRange(2, 1, lastPopulatedRow - 1, lastCol).getValues();
    for (let index = 0; index < values.length; index += 1) {
      const row = values[index];
      const rowId = idCol === -1 ? "" : String(row[idCol] || "").trim();
      const rowName = nameCol === -1 ? "" : String(row[nameCol] || "").trim();
      const rowPhone = phoneCol === -1 ? "" : String(row[phoneCol] || "").trim();
      const phoneMatches = Boolean(normalizedPhone && normalizePhoneCompare(rowPhone) === normalizedPhone);
      const nameMatches = Boolean(lowerName && (
        rowName.toLowerCase() === lowerName
        || rowId.toLowerCase() === lowerName
      ));

      if (phoneMatches || nameMatches) {
        const targetRow = index + 2;
        if (idCol !== -1 && !rowId && (cleanName || cleanPhone)) {
          sheet.getRange(targetRow, idCol + 1).setValue(cleanName || cleanPhone);
        }
        if (nameCol !== -1 && cleanName && !rowName) {
          sheet.getRange(targetRow, nameCol + 1).setValue(cleanName);
        }
        if (phoneCol !== -1 && cleanPhone && !rowPhone) {
          const phoneCell = sheet.getRange(targetRow, phoneCol + 1);
          phoneCell.setNumberFormat("@");
          phoneCell.setValue(cleanPhone);
        }
        return {
          created: false,
          row: targetRow,
          id: rowId || cleanName || cleanPhone,
          phone: rowPhone || cleanPhone,
        };
      }
    }
  }

  const guestIdValue = cleanName || cleanPhone;
  const targetRow = lastPopulatedRow + 1;
  if (idCol !== -1) sheet.getRange(targetRow, idCol + 1).setValue(guestIdValue);
  if (nameCol !== -1 && cleanName) sheet.getRange(targetRow, nameCol + 1).setValue(cleanName);
  if (phoneCol !== -1 && cleanPhone) {
    const phoneCell = sheet.getRange(targetRow, phoneCol + 1);
    phoneCell.setNumberFormat("@");
    phoneCell.setValue(cleanPhone);
  }

  return {
    created: true,
    row: targetRow,
    id: guestIdValue,
    phone: cleanPhone,
  };
}

function lockRoomsInBookingSheet(spreadsheet, payload) {
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  if (!sheet) {
    return { ok: false, error: "Tab Booking tidak ditemukan di spreadsheet." };
  }

  const checkInDate = parseIsoDateToLocalDate(payload.check_in);
  const checkOutDate = parseIsoDateToLocalDate(payload.check_out);
  if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
    return { ok: false, error: "Tanggal check_in atau check_out tidak valid." };
  }

  const rooms = Array.isArray(payload.rooms) ? payload.rooms : [];
  if (rooms.length === 0) {
    return { ok: false, error: "Daftar kamar yang akan dikunci kosong." };
  }

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];

  const idCol = findColumnByAliases(headers, ["id", "id_booking", "booking_id"]);
  const idTamuCol = findColumnByAliases(headers, ["id_tamu", "tamu_id"]);
  const bookingDateCol = findColumnByAliases(headers, ["tanggal_booking", "tgl_booking"]);
  const kamarCol = findColumnByAliases(headers, ["kamar"]);
  const labelCol = findColumnByAliases(headers, ["label_kalender", "label_kalendar"]);
  const checkInCol = findColumnByAliases(headers, ["check_in", "checkin"]);
  const checkOutCol = findColumnByAliases(headers, ["check_out", "checkout"]);
  const namaCol = findColumnByAliases(headers, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]);
  const hpCol = findColumnByAliases(headers, [
    "nomor_wa",
    "no_wa",
    "no_hp",
    "nomor_hp",
    "no_telepon",
    "no_telp",
    "telepon",
    "telp",
    "hp",
    "whatsapp",
    "wa",
  ]);
  const noteCol = findColumnByAliases(headers, ["catatan", "keterangan", "notes"]);
  const payCol = findColumnByAliases(headers, ["pembayaran", "bayar", "nominal_pembayaran"]);
  const durationCol = findColumnByAliases(headers, ["durasi_malam", "lama_malam", "durasi"]);
  const monthCol = findColumnByAliases(headers, ["bulan_tahun", "bulantahun"]);
  const classCol = findColumnByAliases(headers, ["klasifikasi"]);

  if (checkInCol === -1 || checkOutCol === -1) {
    return { ok: false, error: "Kolom Check_in atau Check_out tidak ditemukan pada tab Booking." };
  }

  const tamuResult = upsertGuestInTamuSheet(spreadsheet, payload.nama, payload.no_wa);

  const todayIso = Utilities.formatDate(new Date(), "Asia/Pontianak", "yyyy-MM-dd");
  const bookingDate = parseIsoDateToLocalDate(todayIso) || new Date();
  const existingBookingDateFormat = bookingDateCol !== -1 && sheet.getLastRow() >= 2
    ? sheet.getRange(sheet.getLastRow(), bookingDateCol + 1).getNumberFormat() || "dd/mm/yyyy"
    : "dd/mm/yyyy";
  const dayMs = 86400000;
  const nights = Math.max(1, Math.round((checkOutDate.getTime() - checkInDate.getTime()) / dayMs));
  const monthStartDate = new Date(checkInDate.getFullYear(), checkInDate.getMonth(), 1);
  const klasifikasi = nights <= 2
    ? "Harian"
    : (nights <= 6 ? "3 Harian" : (nights <= 14 ? "Mingguan" : "Bulanan"));
  const paymentPerRoom = parseIndonesianAmount(payload.pembayaran_per_kamar);

  const insertedRows = [];
  const lockedRooms = [];
  const generatedIds = [];
  const mimiExpenses = [];
  for (let i = 0; i < rooms.length; i += 1) {
    const roomName = String(rooms[i] || "").trim();
    if (ROOM_NAMES.indexOf(roomName) === -1) continue;

    const targetRow = findLastPopulatedRow(sheet, [idCol, checkInCol, labelCol]) + 1;
    let rowBookingId = "";
    if (idCol !== -1) {
      const nextId = generateNextBookingId(sheet, idCol, 0);
      sheet.getRange(targetRow, idCol + 1).setValue(nextId);
      rowBookingId = String(nextId);
      generatedIds.push(nextId);
    }
    if (idTamuCol !== -1 && tamuResult && tamuResult.id) {
      sheet.getRange(targetRow, idTamuCol + 1).setValue(tamuResult.id);
    }
    if (bookingDateCol !== -1) {
      const bookingDateCell = sheet.getRange(targetRow, bookingDateCol + 1);
      bookingDateCell.setValue(bookingDate);
      bookingDateCell.setNumberFormat(existingBookingDateFormat);
    }
    if (kamarCol !== -1) sheet.getRange(targetRow, kamarCol + 1).setValue(NUMBER_BY_ROOM[roomName] || "");
    if (labelCol !== -1) sheet.getRange(targetRow, labelCol + 1).setValue(roomName);
    const checkInCell = sheet.getRange(targetRow, checkInCol + 1);
    checkInCell.setValue(checkInDate);
    checkInCell.setNumberFormat("dd/mm/yyyy");
    const checkOutCell = sheet.getRange(targetRow, checkOutCol + 1);
    checkOutCell.setValue(checkOutDate);
    checkOutCell.setNumberFormat("dd/mm/yyyy");
    if (namaCol !== -1 && payload.nama) sheet.getRange(targetRow, namaCol + 1).setValue(String(payload.nama).trim());
    if (hpCol !== -1 && payload.no_wa) {
      const hpCell = sheet.getRange(targetRow, hpCol + 1);
      hpCell.setNumberFormat("@");
      hpCell.setValue(String(payload.no_wa).trim());
    }
    if (noteCol !== -1 && payload.catatan) sheet.getRange(targetRow, noteCol + 1).setValue(String(payload.catatan).trim());
    if (payCol !== -1 && paymentPerRoom > 0) {
      const payCell = sheet.getRange(targetRow, payCol + 1);
      if (!payCell.getFormula()) {
        payCell.setValue(paymentPerRoom);
        payCell.setNumberFormat('"Rp"#,##0');
      }
    }
    if (durationCol !== -1) {
      const durCell = sheet.getRange(targetRow, durationCol + 1);
      if (!durCell.getFormula() && String(durCell.getValue() || "").trim() === "") {
        durCell.setValue(nights);
      }
    }
    if (monthCol !== -1) {
      const monthCell = sheet.getRange(targetRow, monthCol + 1);
      if (!monthCell.getFormula() && String(monthCell.getValue() || "").trim() === "") {
        monthCell.setValue(monthStartDate);
        monthCell.setNumberFormat("dd/mm/yyyy");
      }
    }
    if (classCol !== -1) {
      const classCell = sheet.getRange(targetRow, classCol + 1);
      if (!classCell.getFormula() && String(classCell.getValue() || "").trim() === "") {
        classCell.setValue(klasifikasi);
      }
    }

    const lockMonthKey = String(payload.check_in || "").trim().slice(0, 7);
    if (lockMonthKey >= MIMI_FEE_START_MONTH) {
      const cleanGuestForNote = String(payload.nama || "").trim();
      const mimiDesc = "Jatah penagihan Kak Mimi · Booking "
        + (rowBookingId || roomName)
        + (cleanGuestForNote ? (" (" + cleanGuestForNote + ")") : "");
      const mimiExpRes = recordExpenseInSheet(spreadsheet, {
        kategori: MIMI_EXPENSE_CATEGORY,
        keterangan: mimiDesc,
        kamar: roomName,
        nominal: MIMI_FEE_PER_ROOM_IDR,
        tanggal: String(payload.check_in || "").trim(),
      });
      if (mimiExpRes && mimiExpRes.ok) {
        mimiExpenses.push(mimiExpRes);
      }
    }

    insertedRows.push(targetRow);
    lockedRooms.push(roomName);
  }

  markMatchingPendingStatus(spreadsheet, payload.nama, "Terkonfirmasi (Terkunci)");

  return {
    ok: true,
    locked_rooms: lockedRooms,
    ids: generatedIds,
    tamu: tamuResult,
    rows: insertedRows,
    mimi_expenses: mimiExpenses,
  };
}

function getOrCreateMutasiSheet(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(MUTASI_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(MUTASI_SHEET_NAME);
    const headers = [
      "Waktu_Verifikasi",
      "Email_ID",
      "Waktu_Transfer_BRI",
      "Nominal_IDR",
      "Rekening_Tujuan",
      "Keterangan_BRI",
      "Nama_Tamu",
      "No_WA",
      "Check_in",
      "Check_out",
      "Kamar",
      "Status",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getUsedBrimoEmailIds(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(MUTASI_SHEET_NAME);
  const used = {};
  if (!sheet || sheet.getLastRow() < 2) return used;

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const emailIdCol = findColumnByAliases(headers, ["email_id", "message_id"]);
  if (emailIdCol === -1) return used;

  const colValues = sheet.getRange(2, emailIdCol + 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < colValues.length; i += 1) {
    const id = String(colValues[i][0] || "").trim();
    if (id) used[id] = true;
  }
  return used;
}

function parseBrimoIncomingMessage(message) {
  const fromText = String(message.getFrom() || "").toLowerCase();
  const isDirectBri = fromText.indexOf("bankbri@bri.co.id") !== -1;
  const isTrustedForwarder = Boolean(TRUSTED_BRIMO_FORWARDER)
    && fromText.indexOf(TRUSTED_BRIMO_FORWARDER.toLowerCase()) !== -1;
  if (!isDirectBri && !isTrustedForwarder) return null;

  const plainBody = String(message.getPlainBody() || "").replace(/\s+/g, " ").trim();
  if (!plainBody || plainBody.toLowerCase().indexOf("keluar dari rekening") !== -1) return null;
  if (!isDirectBri && plainBody.toLowerCase().indexOf("bankbri@bri.co.id") === -1 && plainBody.toLowerCase().indexOf("sobat bri!") === -1) {
    return null;
  }

  const match = /Dana\s+Rp\s*([\d.]+)(?:,(\d{2}))?\s+masuk\s+ke\s+rekening\s+([^\s]+)\s+pada\s+(\d{2}\/\d{2}\/\d{2,4}\s+\d{2}:\d{2}:\d{2})\.?\s*(?:Ket\.?\s*:?\s*(.*))?/i.exec(plainBody);
  if (!match) return null;

  const amountIdr = Number(String(match[1] || "").replace(/\./g, ""));
  if (!amountIdr || isNaN(amountIdr) || amountIdr <= 0) return null;

  const accountMask = String(match[3] || "").trim();
  if (BRI_ACCOUNT_SUFFIX && accountMask.slice(-BRI_ACCOUNT_SUFFIX.length) !== BRI_ACCOUNT_SUFFIX) {
    return null;
  }

  let ket = String(match[5] || "").trim();
  const stopIdx = ket.search(/JANGAN\s+MEMBERIKAN\s+DATA|Tips\s+untuk\s+terhindar/i);
  if (stopIdx !== -1) ket = ket.slice(0, stopIdx).trim();

  const receivedDate = message.getDate();
  return {
    messageId: message.getId(),
    receivedMs: receivedDate.getTime(),
    receivedAt: Utilities.formatDate(receivedDate, "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss"),
    amountIdr,
    accountMask,
    transferTimeText: String(match[4] || "").trim(),
    ket: ket.slice(0, 160),
  };
}

function readRecentIncomingBrimoMutations(spreadsheet, maxDays) {
  const days = Math.max(1, Math.min(7, Number(maxDays) || 2));
  const usedIds = getUsedBrimoEmailIds(spreadsheet);
  const query = '(from:BankBRI@bri.co.id OR from:' + TRUSTED_BRIMO_FORWARDER + ') "masuk ke rekening" newer_than:' + days + "d";
  const threads = GmailApp.search(query, 0, 25);
  const items = [];

  for (let t = 0; t < threads.length; t += 1) {
    const messages = threads[t].getMessages();
    for (let m = 0; m < messages.length; m += 1) {
      const parsed = parseBrimoIncomingMessage(messages[m]);
      if (!parsed) continue;
      parsed.alreadyUsed = Boolean(usedIds[parsed.messageId]);
      items.push(parsed);
    }
  }

  items.sort((a, b) => b.receivedMs - a.receivedMs);
  return items;
}

function hasOverlappingRoomBooking(spreadsheet, roomName, checkInIso, checkOutIso) {
  const bookings = readBookings(spreadsheet, false);
  for (let i = 0; i < bookings.length; i += 1) {
    const item = bookings[i];
    if (item.room !== roomName) continue;
    if (item.checkIn < checkOutIso && item.checkOut > checkInIso) {
      return true;
    }
  }
  return false;
}

function verifyAndLockBrimo(spreadsheet, payload) {
  const expectedAmountIdr = Number(payload.expected_amount_idr || 0);
  if (!expectedAmountIdr || isNaN(expectedAmountIdr) || expectedAmountIdr <= 0) {
    return { ok: false, verified: false, locked: false, error: "Nominal tagihan resmi belum tersedia." };
  }

  const checkInIso = String(payload.check_in || "").trim();
  const checkOutIso = String(payload.check_out || "").trim();
  const rooms = Array.isArray(payload.rooms) ? payload.rooms : [];
  if (!checkInIso || !checkOutIso || rooms.length === 0) {
    return { ok: false, verified: false, locked: false, error: "Data kamar atau tanggal menginap belum lengkap." };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const mutations = readRecentIncomingBrimoMutations(spreadsheet, 2);
    const candidates = mutations.filter((item) => (
      !item.alreadyUsed && item.amountIdr === expectedAmountIdr
    ));

    if (candidates.length === 0) {
      return {
        ok: true,
        verified: false,
        locked: false,
        expected_amount_idr: expectedAmountIdr,
        reason: "Belum ditemukan notifikasi dana masuk senilai tagihan dari BankBRI@bri.co.id dalam 2 hari terakhir.",
        recent_unused_count: mutations.filter((item) => !item.alreadyUsed).length,
      };
    }

    const nameTokens = String(payload.nama || "")
      .toUpperCase()
      .split(/\s+/)
      .filter((token) => token.length >= 3);
    let chosen = candidates[0];
    if (nameTokens.length > 0) {
      for (let i = 0; i < candidates.length; i += 1) {
        const ketUpper = String(candidates[i].ket || "").toUpperCase();
        if (nameTokens.some((token) => ketUpper.indexOf(token) !== -1)) {
          chosen = candidates[i];
          break;
        }
      }
    }

    for (let i = 0; i < rooms.length; i += 1) {
      if (hasOverlappingRoomBooking(spreadsheet, rooms[i], checkInIso, checkOutIso)) {
        return {
          ok: true,
          verified: true,
          locked: false,
          match: chosen,
          error: "Mutasi BRImo cocok, namun kamar tersebut baru saja terisi di kalender.",
        };
      }
    }

    const lockResult = lockRoomsInBookingSheet(spreadsheet, {
      ...payload,
      pembayaran_per_kamar: parseIndonesianAmount(payload.pembayaran_per_kamar)
        || Math.round(expectedAmountIdr / Math.max(1, rooms.length)),
      catatan: payload.catatan || ("Auto-terkunci via Gmail BRImo (" + chosen.transferTimeText + ")"),
    });
    if (!lockResult || !lockResult.ok) {
      return {
        ok: false,
        verified: true,
        locked: false,
        match: chosen,
        error: (lockResult && lockResult.error) || "Mutasi cocok namun gagal menulis ke tab Booking.",
      };
    }

    const mutasiSheet = getOrCreateMutasiSheet(spreadsheet);
    const verifiedAt = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");
    mutasiSheet.appendRow([
      verifiedAt,
      chosen.messageId,
      chosen.transferTimeText,
      chosen.amountIdr,
      chosen.accountMask,
      chosen.ket,
      String(payload.nama || "").trim(),
      String(payload.no_wa || "").trim(),
      checkInIso,
      checkOutIso,
      (lockResult.locked_rooms || []).join(" & "),
      "Terkunci Otomatis",
    ]);

    return {
      ok: true,
      verified: true,
      locked: true,
      match: chosen,
      locked_rooms: lockResult.locked_rooms,
      ids: lockResult.ids,
      tamu: lockResult.tamu,
      rows: lockResult.rows,
    };
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateExpenseSheet(spreadsheet) {
  let sheet = findSheetCaseInsensitive(spreadsheet, EXPENSE_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(EXPENSE_SHEET_NAME);
    const headers = [
      "Id",
      "Kategori Pengeluaran",
      "Keterangan",
      "Kamar",
      "Nominal",
      "Tanggal",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function recordExpenseInSheet(spreadsheet, payload) {
  const kategori = String(payload.kategori || "").trim();
  const keterangan = String(payload.keterangan || "").trim();
  const kamar = String(payload.kamar || "").trim();
  const nominal = parseIndonesianAmount(payload.nominal);
  const rawTanggal = String(payload.tanggal || "").trim();
  const tanggalIso = /^\d{4}-\d{2}-\d{2}$/.test(rawTanggal) ? rawTanggal : "";

  const missingFields = [];
  if (!kategori) missingFields.push("Kategori Pengeluaran");
  if (!keterangan) missingFields.push("Keterangan");
  if (!kamar) missingFields.push("Kamar");
  if (!nominal || isNaN(nominal) || nominal <= 0) missingFields.push("Nominal");
  if (!tanggalIso) missingFields.push("Tanggal");

  if (missingFields.length > 0) {
    return {
      ok: false,
      need_confirmation: true,
      missing_fields: missingFields,
      error: "Data pengeluaran belum lengkap. Kolom yang masih kosong: " + missingFields.join(", ") + ".",
    };
  }

  const tanggalDate = parseIsoDateToLocalDate(tanggalIso);
  if (!tanggalDate) {
    return {
      ok: false,
      need_confirmation: true,
      missing_fields: ["Tanggal"],
      error: "Format tanggal pengeluaran tidak valid.",
    };
  }
  const waktuCatat = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");

  const sheet = getOrCreateExpenseSheet(spreadsheet);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const cols = getExpenseColumnIndexes(headers);

  const targetRow = findLastPopulatedRow(sheet, [
    cols.idCol,
    cols.catCol,
    cols.descCol,
    cols.roomCol,
    cols.amountCol,
    cols.dateCol,
  ]) + 1;
  let generatedId = "";
  if (cols.idCol !== -1) {
    generatedId = String(generateNextBookingId(sheet, cols.idCol, 0));
    sheet.getRange(targetRow, cols.idCol + 1).setValue(generatedId);
  }
  if (cols.catCol !== -1) sheet.getRange(targetRow, cols.catCol + 1).setValue(kategori);
  if (cols.descCol !== -1) sheet.getRange(targetRow, cols.descCol + 1).setValue(keterangan);
  if (cols.roomCol !== -1) sheet.getRange(targetRow, cols.roomCol + 1).setValue(kamar);
  if (cols.amountCol !== -1) {
    const amountCell = sheet.getRange(targetRow, cols.amountCol + 1);
    amountCell.setValue(Math.round(nominal));
    amountCell.setNumberFormat("#,##0");
  }
  if (cols.dateCol !== -1) {
    const dateCell = sheet.getRange(targetRow, cols.dateCol + 1);
    dateCell.setValue(tanggalDate);
    dateCell.setNumberFormat("dd/mm/yyyy");
  }
  if (cols.timeCol !== -1) sheet.getRange(targetRow, cols.timeCol + 1).setValue(waktuCatat);

  return {
    ok: true,
    sheet: sheet.getName(),
    row: targetRow,
    id: generatedId,
    tanggal: tanggalIso,
    kategori,
    keterangan,
    nominal: Math.round(nominal),
    kamar,
  };
}

function isMimiBillingExpenseRow(kategori, keterangan) {
  const combined = (String(kategori || "") + " " + String(keterangan || "")).toLowerCase();
  return combined.indexOf("kak mimi") !== -1 || combined.indexOf("mimi") !== -1;
}

function deleteAutoMimiExpenseForBookingId(spreadsheet, bookingId) {
  const cleanId = String(bookingId || "").trim().toLowerCase();
  if (!cleanId) return 0;
  const sheet = findSheetCaseInsensitive(spreadsheet, EXPENSE_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return 0;

  const values = sheet.getDataRange().getValues();
  const cols = getExpenseColumnIndexes(values[0]);
  const needle = "booking " + cleanId;
  let removed = 0;
  for (let i = values.length - 1; i >= 1; i -= 1) {
    const rowCat = cols.catCol === -1 ? "" : String(values[i][cols.catCol] || "").trim();
    const rowDesc = cols.descCol === -1 ? "" : String(values[i][cols.descCol] || "").trim();
    if (isMimiBillingExpenseRow(rowCat, rowDesc) && rowDesc.toLowerCase().indexOf(needle) !== -1) {
      sheet.deleteRow(i + 1);
      removed += 1;
    }
  }
  return removed;
}

function countSoldHasaRoomsInPeriod(spreadsheet, cleanPeriod, roomFilter) {
  const result = { total_rooms: 0, by_room: { Almaheera: 0, Deenaya: 0 } };
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return result;

  const rawRoomFilter = String(roomFilter || "").trim();
  const normalizedRoomFilter = normalizeRoomFilterName(rawRoomFilter);
  if (normalizedRoomFilter && normalizedRoomFilter !== "almaheera" && normalizedRoomFilter !== "deenaya") {
    return result;
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const labelCol = findColumnByAliases(headers, ["label_kalender", "label_kalendar"]);
  const roomCol = findColumnByAliases(headers, ["kamar"]);
  const checkInCol = findColumnByAliases(headers, ["check_in", "checkin"]);
  const monthCol = findColumnByAliases(headers, ["bulan_tahun", "bulantahun"]);
  const namaCol = findColumnByAliases(headers, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]);

  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const labelRoom = labelCol === -1 ? "" : String(row[labelCol] || "").trim();
    const roomNum = roomCol === -1 ? "" : String(row[roomCol] || "").trim();
    const guestName = namaCol === -1 ? "" : String(row[namaCol] || "").trim();
    if (!labelRoom && !roomNum && !guestName) continue;

    let resolvedRoom = "";
    const lowerLabel = labelRoom.toLowerCase();
    for (let r = 0; r < ROOM_NAMES.length; r += 1) {
      if (ROOM_NAMES[r].toLowerCase() === lowerLabel) {
        resolvedRoom = ROOM_NAMES[r];
        break;
      }
    }
    if (!resolvedRoom && !labelRoom) resolvedRoom = ROOM_BY_NUMBER[roomNum] || "";
    if (!resolvedRoom) continue;
    if (normalizedRoomFilter && resolvedRoom.toLowerCase() !== normalizedRoomFilter) continue;

    const checkIn = checkInCol === -1 ? "" : formatCellDate(row[checkInCol]);
    const bulanTahun = monthCol === -1 ? "" : formatCellDate(row[monthCol]);
    const periodSource = /^\d{4}-\d{2}/.test(checkIn) ? checkIn : bulanTahun;
    const rowMonthKey = periodSource ? periodSource.slice(0, 7) : "";
    if (!rowMonthKey || rowMonthKey < MIMI_FEE_START_MONTH) continue;
    if (cleanPeriod && periodSource.indexOf(cleanPeriod) !== 0) continue;

    result.total_rooms += 1;
    if (typeof result.by_room[resolvedRoom] === "number") {
      result.by_room[resolvedRoom] += 1;
    }
  }
  return result;
}

function readExpenses(spreadsheet, monthFilter, roomFilter) {
  const sheet = findSheetCaseInsensitive(spreadsheet, EXPENSE_SHEET_NAME);
  const cleanPeriod = /^(\d{4}-\d{2}|\d{4})$/.test(String(monthFilter || "").trim())
    ? String(monthFilter).trim()
    : "";
  const rawRoomFilter = String(roomFilter || "").trim();
  const normalizedRoomFilter = normalizeRoomFilterName(rawRoomFilter);
  const soldInfo = countSoldHasaRoomsInPeriod(spreadsheet, cleanPeriod, rawRoomFilter);

  const items = [];
  let recordedTotalIdr = 0;
  let otherExpensesIdr = 0;
  let mimiRecordedCount = 0;
  let mimiRecordedIdr = 0;

  if (sheet && sheet.getLastRow() >= 2) {
    const values = sheet.getDataRange().getValues();
    const cols = getExpenseColumnIndexes(values[0]);

    for (let i = 1; i < values.length; i += 1) {
      const row = values[i];
      const tanggal = cols.dateCol === -1 ? "" : formatCellDate(row[cols.dateCol]);
      const kategori = cols.catCol === -1 ? "" : String(row[cols.catCol] || "").trim();
      const keterangan = cols.descCol === -1 ? "" : String(row[cols.descCol] || "").trim();
      const kamar = cols.roomCol === -1 ? "" : String(row[cols.roomCol] || "").trim();
      const rawAmount = cols.amountCol === -1 ? 0 : row[cols.amountCol];
      const nominal = parseIndonesianAmount(rawAmount);
      if (!keterangan && !kategori && nominal <= 0) continue;
      if (cleanPeriod && tanggal.indexOf(cleanPeriod) !== 0) continue;
      if (normalizedRoomFilter) {
        const lowerRoom = kamar.toLowerCase();
        if (lowerRoom !== normalizedRoomFilter && lowerRoom.indexOf(normalizedRoomFilter) === -1) continue;
      }

      recordedTotalIdr += nominal;
      if (isMimiBillingExpenseRow(kategori, keterangan)) {
        mimiRecordedCount += 1;
        mimiRecordedIdr += nominal;
      } else {
        otherExpensesIdr += nominal;
      }
      items.push({
        id: cols.idCol === -1 ? "" : String(row[cols.idCol] || "").trim(),
        tanggal,
        kategori,
        keterangan,
        nominal,
        kamar,
      });
    }
  }

  const soldRoomsCount = soldInfo.total_rooms;
  const totalMimiFeeIdr = soldRoomsCount * MIMI_FEE_PER_ROOM_IDR;
  const autoUnrecordedRoomsCount = Math.max(0, soldRoomsCount - mimiRecordedCount);
  const autoUnrecordedIdr = autoUnrecordedRoomsCount * MIMI_FEE_PER_ROOM_IDR;
  const effectiveTotalIdr = recordedTotalIdr + autoUnrecordedIdr;

  return {
    month: cleanPeriod,
    room_filter: rawRoomFilter,
    count: items.length,
    total_idr: effectiveTotalIdr,
    recorded_sheet_total_idr: recordedTotalIdr,
    other_expenses_idr: otherExpensesIdr,
    mimi_billing: {
      fee_per_room_idr: MIMI_FEE_PER_ROOM_IDR,
      start_month: MIMI_FEE_START_MONTH,
      sold_rooms_count: soldRoomsCount,
      by_room: soldInfo.by_room,
      recorded_in_sheet_count: mimiRecordedCount,
      recorded_in_sheet_idr: mimiRecordedIdr,
      auto_unrecorded_rooms_count: autoUnrecordedRoomsCount,
      auto_unrecorded_idr: autoUnrecordedIdr,
      total_mimi_fee_idr: totalMimiFeeIdr,
    },
    items: items.reverse().slice(0, 50),
  };
}

function deleteExpenseFromSheet(spreadsheet, payload) {
  const sheet = findSheetCaseInsensitive(spreadsheet, EXPENSE_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) {
    return { ok: false, error: "Tab Pengeluaran masih kosong atau belum ditemukan." };
  }

  const targetId = String(payload.id || "").trim().toLowerCase();
  const targetDate = String(payload.tanggal || "").trim();
  const targetDesc = String(payload.keterangan || "").trim().toLowerCase();
  if (!targetId && !targetDate && !targetDesc) {
    return { ok: false, error: "Sebutkan ID, tanggal, atau keterangan pengeluaran yang ingin dihapus." };
  }

  const values = sheet.getDataRange().getValues();
  const cols = getExpenseColumnIndexes(values[0]);

  const matches = [];
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const rowId = cols.idCol === -1 ? "" : String(row[cols.idCol] || "").trim();
    const rowDate = cols.dateCol === -1 ? "" : formatCellDate(row[cols.dateCol]);
    const rowCat = cols.catCol === -1 ? "" : String(row[cols.catCol] || "").trim();
    const rowDesc = cols.descCol === -1 ? "" : String(row[cols.descCol] || "").trim();
    const rawAmount = cols.amountCol === -1 ? 0 : row[cols.amountCol];
    const rowAmount = parseIndonesianAmount(rawAmount);

    if (targetId && rowId.toLowerCase() !== targetId) continue;
    if (targetDate && rowDate !== targetDate) continue;
    if (targetDesc) {
      const combined = (rowDesc + " " + rowCat).toLowerCase();
      if (combined.indexOf(targetDesc) === -1) continue;
    }

    matches.push({
      rowNumber: i + 1,
      id: rowId,
      tanggal: rowDate,
      kategori: rowCat,
      keterangan: rowDesc,
      nominal: rowAmount,
    });
  }

  if (matches.length === 0) {
    return { ok: false, error: "Tidak ditemukan data pengeluaran yang cocok." };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      need_confirmation: true,
      error: "Ditemukan " + matches.length + " data pengeluaran yang cocok. Mohon sebutkan ID atau keterangan yang lebih spesifik.",
      matches,
    };
  }

  sheet.deleteRow(matches[0].rowNumber);
  return {
    ok: true,
    deleted: matches[0],
  };
}

function readMonthlyRoomRecap(spreadsheet, monthFilter, roomFilter) {
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  const todayIso = Utilities.formatDate(new Date(), "Asia/Pontianak", "yyyy-MM-dd");
  const cleanMonth = /^\d{4}-\d{2}$/.test(String(monthFilter || "").trim())
    ? String(monthFilter).trim()
    : todayIso.slice(0, 7);

  if (!sheet || sheet.getLastRow() < 2) {
    return {
      month: cleanMonth,
      room_filter: String(roomFilter || "").trim(),
      total_bookings: 0,
      total_nights_in_month: 0,
      unique_guests: 0,
      items: [],
    };
  }

  const parts = cleanMonth.split("-");
  const yearNum = Number(parts[0]);
  const monthNum = Number(parts[1]);
  const monthStartDate = new Date(yearNum, monthNum - 1, 1);
  const nextMonthStartDate = new Date(yearNum, monthNum, 1);
  const monthStartIso = Utilities.formatDate(monthStartDate, "Asia/Pontianak", "yyyy-MM-dd");
  const nextMonthStartIso = Utilities.formatDate(nextMonthStartDate, "Asia/Pontianak", "yyyy-MM-dd");

  const rawRoomFilter = String(roomFilter || "").trim().toLowerCase();
  let normalizedRoomFilter = rawRoomFilter;
  if (rawRoomFilter === "a" || rawRoomFilter === "alma" || rawRoomFilter === "5") {
    normalizedRoomFilter = "almaheera";
  } else if (rawRoomFilter === "d" || rawRoomFilter === "dena" || rawRoomFilter === "6") {
    normalizedRoomFilter = "deenaya";
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_booking", "booking_id"]);
  const labelCol = findColumnByAliases(headers, ["label_kalender", "label_kalendar"]);
  const roomCol = findColumnByAliases(headers, ["kamar"]);
  const checkInCol = findColumnByAliases(headers, ["check_in", "checkin"]);
  const checkOutCol = findColumnByAliases(headers, ["check_out", "checkout"]);
  const idTamuCol = findColumnByAliases(headers, ["id_tamu", "tamu_id"]);
  const namaCol = findColumnByAliases(headers, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]);
  const hpCol = findColumnByAliases(headers, ["nomor_wa", "no_wa", "no_hp", "nomor_hp", "no_telepon", "no_telp", "telepon", "telp", "hp", "whatsapp", "wa"]);
  const payCol = findColumnByAliases(headers, ["pembayaran", "bayar", "harga", "total", "nominal", "tarif"]);
  if (checkInCol === -1 || checkOutCol === -1) {
    return {
      month: cleanMonth,
      room_filter: String(roomFilter || "").trim(),
      total_bookings: 0,
      total_nights_in_month: 0,
      unique_guests: 0,
      items: [],
    };
  }

  const phoneLookup = buildGuestPhoneLookup(spreadsheet);
  const dayMs = 86400000;
  const items = [];
  const guestNameSet = {};
  let totalNightsInMonth = 0;

  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const labelRoom = labelCol === -1 ? "" : String(row[labelCol] || "").trim();
    const roomNum = roomCol === -1 ? "" : String(row[roomCol] || "").trim();
    const resolvedRoom = labelRoom || ROOM_BY_NUMBER[roomNum] || (roomNum ? ("Kamar " + roomNum) : "");
    if (!resolvedRoom) continue;

    if (normalizedRoomFilter) {
      const matchesLabel = resolvedRoom.toLowerCase() === normalizedRoomFilter;
      const matchesNum = roomNum.toLowerCase() === rawRoomFilter;
      const matchesPrefix = resolvedRoom.toLowerCase().indexOf(normalizedRoomFilter) !== -1;
      if (!matchesLabel && !matchesNum && !matchesPrefix) continue;
    }

    const checkIn = formatCellDate(row[checkInCol]);
    const checkOut = formatCellDate(row[checkOutCol]);
    if (!checkIn || !checkOut || checkOut <= checkIn) continue;

    if (!(checkIn < nextMonthStartIso && checkOut > monthStartIso)) continue;

    const inDate = parseIsoDateToLocalDate(checkIn);
    const outDate = parseIsoDateToLocalDate(checkOut);
    if (!inDate || !outDate) continue;

    const totalNights = Math.max(1, Math.round((outDate.getTime() - inDate.getTime()) / dayMs));
    const overlapStart = Math.max(inDate.getTime(), monthStartDate.getTime());
    const overlapEnd = Math.min(outDate.getTime(), nextMonthStartDate.getTime());
    const nightsInMonth = Math.max(1, Math.round((overlapEnd - overlapStart) / dayMs));
    totalNightsInMonth += nightsInMonth;

    const guestName = namaCol === -1 ? "" : String(row[namaCol] || "").trim();
    const guestId = idTamuCol === -1 ? "" : String(row[idTamuCol] || "").trim();
    let guestPhone = hpCol === -1 ? "" : String(row[hpCol] || "").trim();
    if (!guestPhone) {
      if (guestId && phoneLookup.byId[guestId.toLowerCase()]) {
        guestPhone = phoneLookup.byId[guestId.toLowerCase()];
      } else if (guestName && phoneLookup.byName[guestName.toLowerCase()]) {
        guestPhone = phoneLookup.byName[guestName.toLowerCase()];
      }
    }
    const paymentRaw = payCol === -1 ? "" : String(row[payCol] || "").trim();
    if (guestName) guestNameSet[guestName.toLowerCase()] = true;

    items.push({
      id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
      room: resolvedRoom,
      room_number: roomNum,
      guest_name: guestName || "(Tanpa nama)",
      guest_phone: guestPhone,
      check_in: checkIn,
      check_out: checkOut,
      nights: totalNights,
      nights_in_month: nightsInMonth,
      payment: paymentRaw,
    });
  }

  items.sort((a, b) => (a.check_in < b.check_in ? -1 : (a.check_in > b.check_in ? 1 : 0)));

  return {
    month: cleanMonth,
    room_filter: String(roomFilter || "").trim(),
    total_bookings: items.length,
    total_nights_in_month: totalNightsInMonth,
    unique_guests: Object.keys(guestNameSet).length,
    items,
  };
}

function readMonthlyIncomeRecap(spreadsheet, monthFilter, roomFilter) {
  const sheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
  const todayIso = Utilities.formatDate(new Date(), "Asia/Pontianak", "yyyy-MM-dd");
  const rawPeriod = String(monthFilter || "").trim();
  const cleanPeriod = /^(\d{4}-\d{2}|\d{4})$/.test(rawPeriod)
    ? rawPeriod
    : todayIso.slice(0, 7);
  const rawRoomFilter = String(roomFilter || "").trim();
  const normalizedRoomFilter = normalizeRoomFilterName(rawRoomFilter);
  const expenseSummary = readExpenses(spreadsheet, cleanPeriod, rawRoomFilter);

  if (!sheet || sheet.getLastRow() < 2) {
    return {
      month: cleanPeriod,
      room_filter: rawRoomFilter,
      included_rooms: ROOM_NAMES,
      total_bookings: 0,
      paid_recorded_count: 0,
      missing_payment_count: 0,
      total_nights: 0,
      total_income_idr: 0,
      by_room: [],
      by_month: [],
      missing_payment_items: [],
      items: [],
      expense_summary: {
        count: expenseSummary.count,
        total_idr: expenseSummary.total_idr,
        room_filter: rawRoomFilter,
      },
      net_recorded_idr: -expenseSummary.total_idr,
    };
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_booking", "booking_id"]);
  const labelCol = findColumnByAliases(headers, ["label_kalender", "label_kalendar"]);
  const roomCol = findColumnByAliases(headers, ["kamar"]);
  const checkInCol = findColumnByAliases(headers, ["check_in", "checkin"]);
  const checkOutCol = findColumnByAliases(headers, ["check_out", "checkout"]);
  const namaCol = findColumnByAliases(headers, ["tamu", "nama_tamu", "nama", "nama_lengkap", "name", "pelanggan"]);
  const payCol = findColumnByAliases(headers, ["pembayaran", "bayar", "nominal_pembayaran", "harga", "tarif"]);
  const durationCol = findColumnByAliases(headers, ["durasi_malam", "lama_malam", "durasi"]);
  const monthCol = findColumnByAliases(headers, ["bulan_tahun", "bulantahun"]);

  const dayMs = 86400000;
  let totalBookings = 0;
  let paidRecordedCount = 0;
  let missingPaymentCount = 0;
  let totalNights = 0;
  let totalIncomeIdr = 0;
  const byRoomMap = {};
  const byMonthMap = {};
  const missingPaymentItems = [];
  const items = [];

  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const labelRoom = labelCol === -1 ? "" : String(row[labelCol] || "").trim();
    const roomNum = roomCol === -1 ? "" : String(row[roomCol] || "").trim();
    const guestName = namaCol === -1 ? "" : String(row[namaCol] || "").trim();
    if (!labelRoom && !roomNum && !guestName) continue;

    const checkIn = checkInCol === -1 ? "" : formatCellDate(row[checkInCol]);
    const checkOut = checkOutCol === -1 ? "" : formatCellDate(row[checkOutCol]);
    const bulanTahun = monthCol === -1 ? "" : formatCellDate(row[monthCol]);
    const periodSource = /^\d{4}-\d{2}/.test(checkIn) ? checkIn : bulanTahun;
    if (!periodSource || periodSource.indexOf(cleanPeriod) !== 0) continue;

    let resolvedRoom = "";
    const lowerLabel = labelRoom.toLowerCase();
    for (let r = 0; r < ROOM_NAMES.length; r += 1) {
      if (ROOM_NAMES[r].toLowerCase() === lowerLabel) {
        resolvedRoom = ROOM_NAMES[r];
        break;
      }
    }
    if (!resolvedRoom && !labelRoom) {
      resolvedRoom = ROOM_BY_NUMBER[roomNum] || "";
    }
    if (!resolvedRoom) continue;

    if (normalizedRoomFilter) {
      const matchesLabel = resolvedRoom.toLowerCase() === normalizedRoomFilter;
      const matchesNum = roomNum.toLowerCase() === rawRoomFilter.toLowerCase();
      if (!matchesLabel && !matchesNum) continue;
    }

    let nights = 0;
    const inDate = parseIsoDateToLocalDate(checkIn);
    const outDate = parseIsoDateToLocalDate(checkOut);
    if (inDate && outDate && outDate > inDate) {
      nights = Math.max(1, Math.round((outDate.getTime() - inDate.getTime()) / dayMs));
    } else if (durationCol !== -1) {
      nights = Math.max(0, parseIndonesianAmount(row[durationCol]));
    }

    const paymentIdr = payCol === -1 ? 0 : Math.max(0, parseIndonesianAmount(row[payCol]));
    const rowMonthKey = periodSource.slice(0, 7);

    totalBookings += 1;
    totalNights += nights;
    if (paymentIdr > 0) {
      paidRecordedCount += 1;
      totalIncomeIdr += paymentIdr;
    } else {
      missingPaymentCount += 1;
      if (missingPaymentItems.length < 500) {
        missingPaymentItems.push({
          id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
          room: resolvedRoom,
          month: rowMonthKey,
          guest_name: guestName || "(Tanpa nama)",
          check_in: checkIn,
          check_out: checkOut,
          nights,
        });
      }
    }

    if (!byRoomMap[resolvedRoom]) {
      byRoomMap[resolvedRoom] = {
        room: resolvedRoom,
        bookings: 0,
        paid_count: 0,
        missing_count: 0,
        nights: 0,
        income_idr: 0,
      };
    }
    byRoomMap[resolvedRoom].bookings += 1;
    byRoomMap[resolvedRoom].nights += nights;
    if (paymentIdr > 0) {
      byRoomMap[resolvedRoom].paid_count += 1;
      byRoomMap[resolvedRoom].income_idr += paymentIdr;
    } else {
      byRoomMap[resolvedRoom].missing_count += 1;
    }

    if (!byMonthMap[rowMonthKey]) {
      byMonthMap[rowMonthKey] = {
        month: rowMonthKey,
        bookings: 0,
        paid_count: 0,
        missing_count: 0,
        nights: 0,
        income_idr: 0,
      };
    }
    byMonthMap[rowMonthKey].bookings += 1;
    byMonthMap[rowMonthKey].nights += nights;
    if (paymentIdr > 0) {
      byMonthMap[rowMonthKey].paid_count += 1;
      byMonthMap[rowMonthKey].income_idr += paymentIdr;
    } else {
      byMonthMap[rowMonthKey].missing_count += 1;
    }

    items.push({
      id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
      room: resolvedRoom,
      guest_name: guestName || "(Tanpa nama)",
      check_in: checkIn,
      check_out: checkOut,
      nights,
      payment_idr: paymentIdr,
    });
  }

  const byRoom = Object.keys(byRoomMap)
    .map((key) => byRoomMap[key])
    .sort((a, b) => (b.income_idr - a.income_idr) || (a.room < b.room ? -1 : 1));
  const byMonth = Object.keys(byMonthMap)
    .map((key) => byMonthMap[key])
    .sort((a, b) => (a.month < b.month ? -1 : 1));
  items.sort((a, b) => (a.check_in < b.check_in ? -1 : (a.check_in > b.check_in ? 1 : 0)));

  return {
    month: cleanPeriod,
    room_filter: rawRoomFilter,
    included_rooms: ROOM_NAMES,
    total_bookings: totalBookings,
    paid_recorded_count: paidRecordedCount,
    missing_payment_count: missingPaymentCount,
    total_nights: totalNights,
    total_income_idr: totalIncomeIdr,
    by_room: byRoom,
    by_month: byMonth,
    missing_payment_items: missingPaymentItems,
    items: cleanPeriod.length === 7 ? items.slice(0, 60) : items.slice(-30),
    expense_summary: {
      count: expenseSummary.count,
      total_idr: expenseSummary.total_idr,
      recorded_sheet_total_idr: expenseSummary.recorded_sheet_total_idr || 0,
      other_expenses_idr: expenseSummary.other_expenses_idr || 0,
      mimi_billing: expenseSummary.mimi_billing || null,
      room_filter: rawRoomFilter,
    },
    net_recorded_idr: totalIncomeIdr - expenseSummary.total_idr,
  };
}

function getOrCreateFeedbackSheet(spreadsheet) {
  let sheet = findSheetCaseInsensitive(spreadsheet, FEEDBACK_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(FEEDBACK_SHEET_NAME);
    const headers = [
      "Id",
      "Tanggal",
      "Nama_Tamu",
      "No_WA",
      "Kamar",
      "Check_out",
      "Penilaian",
      "Saran_Masukan",
      "Waktu_Masuk",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function recordFeedbackInSheet(spreadsheet, payload) {
  const penilaian = String(payload.penilaian || "").trim();
  const saran = String(payload.saran || payload.masukan || "").trim();
  if (!penilaian && !saran) {
    return { ok: false, error: "Penilaian atau saran tamu tidak boleh kosong." };
  }

  const todayIso = Utilities.formatDate(new Date(), "Asia/Pontianak", "yyyy-MM-dd");
  const tanggalIso = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.tanggal || "").trim())
    ? String(payload.tanggal).trim()
    : todayIso;
  const tanggalDate = parseIsoDateToLocalDate(tanggalIso) || new Date();
  const checkOutRaw = String(payload.check_out || "").trim();
  const checkOutDate = parseIsoDateToLocalDate(checkOutRaw);
  const namaTamu = String(payload.nama || payload.nama_tamu || "").trim();
  const noWa = String(payload.no_wa || "").trim();
  const kamar = String(payload.kamar || "").trim();
  const waktuMasuk = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");

  const sheet = getOrCreateFeedbackSheet(spreadsheet);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];

  const idCol = findColumnByAliases(headers, ["id", "id_saran", "feedback_id"]);
  const dateCol = findColumnByAliases(headers, ["tanggal", "tgl", "date"]);
  const nameCol = findColumnByAliases(headers, ["nama_tamu", "tamu", "nama", "pelanggan"]);
  const phoneCol = findColumnByAliases(headers, ["no_wa", "nomor_wa", "no_hp", "whatsapp", "wa"]);
  const roomCol = findColumnByAliases(headers, ["kamar", "unit", "room"]);
  const checkOutCol = findColumnByAliases(headers, ["check_out", "checkout", "tgl_checkout"]);
  const ratingCol = findColumnByAliases(headers, ["penilaian", "kepuasan", "rating", "status_kepuasan"]);
  const descCol = findColumnByAliases(headers, ["saran_masukan", "saran", "masukan", "feedback", "komentar", "pesan", "keterangan"]);
  const timeCol = findColumnByAliases(headers, ["waktu_masuk", "waktu_catat", "timestamp", "created_at"]);

  const targetRow = findLastPopulatedRow(sheet, [idCol, dateCol, nameCol, ratingCol, descCol]) + 1;
  let generatedId = "";
  if (idCol !== -1) {
    generatedId = String(generateNextBookingId(sheet, idCol, 0));
    sheet.getRange(targetRow, idCol + 1).setValue(generatedId);
  }
  if (dateCol !== -1) {
    const dateCell = sheet.getRange(targetRow, dateCol + 1);
    dateCell.setValue(tanggalDate);
    dateCell.setNumberFormat("dd/mm/yyyy");
  }
  if (nameCol !== -1 && namaTamu) sheet.getRange(targetRow, nameCol + 1).setValue(namaTamu);
  if (phoneCol !== -1 && noWa) {
    const phoneCell = sheet.getRange(targetRow, phoneCol + 1);
    phoneCell.setNumberFormat("@");
    phoneCell.setValue(noWa);
  }
  if (roomCol !== -1 && kamar) sheet.getRange(targetRow, roomCol + 1).setValue(kamar);
  if (checkOutCol !== -1 && checkOutRaw) {
    const coCell = sheet.getRange(targetRow, checkOutCol + 1);
    if (checkOutDate) {
      coCell.setValue(checkOutDate);
      coCell.setNumberFormat("dd/mm/yyyy");
    } else {
      coCell.setValue(checkOutRaw);
    }
  }
  if (ratingCol !== -1) sheet.getRange(targetRow, ratingCol + 1).setValue(penilaian || "Saran");
  if (descCol !== -1) sheet.getRange(targetRow, descCol + 1).setValue(saran);
  if (timeCol !== -1) sheet.getRange(targetRow, timeCol + 1).setValue(waktuMasuk);

  return {
    ok: true,
    sheet: sheet.getName(),
    row: targetRow,
    id: generatedId,
    tanggal: tanggalIso,
    nama: namaTamu,
    no_wa: noWa,
    kamar,
    check_out: checkOutRaw,
    penilaian: penilaian || "Saran",
    saran,
  };
}

function readFeedbackFromSheet(spreadsheet, monthFilter) {
  const sheet = findSheetCaseInsensitive(spreadsheet, FEEDBACK_SHEET_NAME);
  const cleanPeriod = /^(\d{4}-\d{2}|\d{4})$/.test(String(monthFilter || "").trim())
    ? String(monthFilter).trim()
    : "";

  const ratings = { sangat_puas: 0, puas: 0, tidak_puas: 0, lainnya: 0 };
  if (!sheet || sheet.getLastRow() < 2) {
    return { month: cleanPeriod, count: 0, ratings, items: [] };
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_saran", "feedback_id"]);
  const dateCol = findColumnByAliases(headers, ["tanggal", "tgl", "date"]);
  const nameCol = findColumnByAliases(headers, ["nama_tamu", "tamu", "nama", "pelanggan"]);
  const phoneCol = findColumnByAliases(headers, ["no_wa", "nomor_wa", "no_hp", "whatsapp", "wa"]);
  const roomCol = findColumnByAliases(headers, ["kamar", "unit", "room"]);
  const checkOutCol = findColumnByAliases(headers, ["check_out", "checkout", "tgl_checkout"]);
  const ratingCol = findColumnByAliases(headers, ["penilaian", "kepuasan", "rating", "status_kepuasan"]);
  const descCol = findColumnByAliases(headers, ["saran_masukan", "saran", "masukan", "feedback", "komentar", "pesan", "keterangan"]);

  const items = [];
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const tanggal = dateCol === -1 ? "" : formatCellDate(row[dateCol]);
    const penilaian = ratingCol === -1 ? "" : String(row[ratingCol] || "").trim();
    const saran = descCol === -1 ? "" : String(row[descCol] || "").trim();
    if (!penilaian && !saran) continue;
    if (cleanPeriod && tanggal.indexOf(cleanPeriod) !== 0) continue;

    const lowRating = penilaian.toLowerCase();
    if (lowRating.indexOf("sangat puas") !== -1) {
      ratings.sangat_puas += 1;
    } else if (lowRating.indexOf("tidak puas") !== -1 || lowRating.indexOf("kurang puas") !== -1) {
      ratings.tidak_puas += 1;
    } else if (lowRating.indexOf("puas") !== -1) {
      ratings.puas += 1;
    } else {
      ratings.lainnya += 1;
    }

    items.push({
      id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
      tanggal,
      nama: nameCol === -1 ? "" : String(row[nameCol] || "").trim(),
      no_wa: phoneCol === -1 ? "" : String(row[phoneCol] || "").trim(),
      kamar: roomCol === -1 ? "" : String(row[roomCol] || "").trim(),
      check_out: checkOutCol === -1 ? "" : formatCellDate(row[checkOutCol]),
      penilaian,
      saran,
    });
  }

  return {
    month: cleanPeriod,
    count: items.length,
    ratings,
    items: items.reverse().slice(0, 50),
  };
}

function getOrCreateMemorySheet(spreadsheet) {
  let sheet = findSheetCaseInsensitive(spreadsheet, MEMORY_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(MEMORY_SHEET_NAME);
    const headers = [
      "Id",
      "Waktu_Catat",
      "Topik",
      "Isi_Memori",
      "Sumber",
      "Status",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOrCreateLearningLogSheet(spreadsheet) {
  let sheet = findSheetCaseInsensitive(spreadsheet, LEARNING_LOG_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(LEARNING_LOG_SHEET_NAME);
    const headers = [
      "Id",
      "Waktu_Masuk",
      "Nama_Tamu",
      "No_WA",
      "Topik_Ringkas",
      "Pertanyaan_Tamu",
      "Jawaban_Sementara",
      "Status",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOrCreateGuestMemorySheet(spreadsheet) {
  let sheet = findSheetCaseInsensitive(spreadsheet, GUEST_MEMORY_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(GUEST_MEMORY_SHEET_NAME);
    const headers = [
      "No_WA",
      "Nama_Tamu",
      "Terakhir_Chat",
      "Ringkasan_Preferensi",
      "Riwayat_Inap",
      "Catatan_Admin",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function generatePrefixedId(sheet, idCol, prefix) {
  let maxNum = 0;
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2 && idCol !== -1) {
    const colValues = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
    const re = new RegExp("^" + prefix + "(\\d+)$", "i");
    for (let i = 0; i < colValues.length; i += 1) {
      const m = re.exec(String(colValues[i][0] || "").trim());
      if (m) {
        const num = Number(m[1]);
        if (num > maxNum) maxNum = num;
      }
    }
  }
  return prefix + String(maxNum + 1).padStart(3, "0");
}

function readHaifaMemories(spreadsheet, keywordFilter) {
  const sheet = findSheetCaseInsensitive(spreadsheet, MEMORY_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_memori"]);
  const timeCol = findColumnByAliases(headers, ["waktu_catat", "waktu", "updated_at"]);
  const topicCol = findColumnByAliases(headers, ["topik", "topic", "judul", "kategori"]);
  const contentCol = findColumnByAliases(headers, ["isi_memori", "isi", "memori", "nilai", "value", "keterangan"]);
  const sourceCol = findColumnByAliases(headers, ["sumber", "source", "oleh"]);
  const statusCol = findColumnByAliases(headers, ["status"]);

  const kw = String(keywordFilter || "").trim().toLowerCase();
  const items = [];
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const topic = topicCol === -1 ? "" : String(row[topicCol] || "").trim();
    const value = contentCol === -1 ? "" : String(row[contentCol] || "").trim();
    if (!topic && !value) continue;
    const status = statusCol === -1 ? "Aktif" : String(row[statusCol] || "Aktif").trim();
    if (status && (status.toLowerCase() === "nonaktif" || status.toLowerCase() === "dihapus")) {
      continue;
    }
    if (kw && topic.toLowerCase().indexOf(kw) === -1 && value.toLowerCase().indexOf(kw) === -1) {
      continue;
    }
    items.push({
      id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
      waktu: timeCol === -1 ? "" : formatCellDate(row[timeCol]),
      topic: topic || "Umum",
      value,
      source: sourceCol === -1 ? "Admin Bang Arief" : String(row[sourceCol] || "Admin Bang Arief").trim(),
      status: status || "Aktif",
    });
  }
  return items.slice(-60);
}

function markLearningLogResolved(spreadsheet, idOrTopic, resolvedLabel) {
  const sheet = findSheetCaseInsensitive(spreadsheet, LEARNING_LOG_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return 0;

  const target = String(idOrTopic || "").trim().toLowerCase();
  if (!target) return 0;

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_log"]);
  const topicCol = findColumnByAliases(headers, ["topik_ringkas", "topik", "topic"]);
  const statusCol = findColumnByAliases(headers, ["status"]);
  if (statusCol === -1) return 0;

  let updated = 0;
  for (let i = 1; i < values.length; i += 1) {
    const rowId = idCol === -1 ? "" : String(values[i][idCol] || "").trim().toLowerCase();
    const rowTopic = topicCol === -1 ? "" : String(values[i][topicCol] || "").trim().toLowerCase();
    const rowStatus = String(values[i][statusCol] || "").trim().toLowerCase();
    if (rowStatus.indexOf("sudah dipelajari") !== -1) continue;
    if ((rowId && rowId === target) || (rowTopic && (rowTopic === target || rowTopic.indexOf(target) !== -1 || target.indexOf(rowTopic) !== -1))) {
      sheet.getRange(i + 1, statusCol + 1).setValue(resolvedLabel || "Sudah Dipelajari");
      updated += 1;
    }
  }
  return updated;
}

function saveHaifaMemory(spreadsheet, payload) {
  const topik = String(payload.topik || payload.topic || "").trim().slice(0, 120);
  const isiMemori = String(payload.isi_memori || payload.value || payload.isi || "").trim().slice(0, 1000);
  const sumber = String(payload.sumber || "Admin Bang Arief").trim().slice(0, 80);
  const idLogBelajar = String(payload.id_log_belajar || "").trim();

  if (!topik || !isiMemori) {
    return { ok: false, error: "Topik dan isi memori wajib diisi." };
  }

  const sheet = getOrCreateMemorySheet(spreadsheet);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idCol = findColumnByAliases(headers, ["id", "id_memori"]);
  const timeCol = findColumnByAliases(headers, ["waktu_catat", "waktu", "updated_at"]);
  const topicCol = findColumnByAliases(headers, ["topik", "topic", "judul", "kategori"]);
  const contentCol = findColumnByAliases(headers, ["isi_memori", "isi", "memori", "nilai", "value", "keterangan"]);
  const sourceCol = findColumnByAliases(headers, ["sumber", "source", "oleh"]);
  const statusCol = findColumnByAliases(headers, ["status"]);

  const timestamp = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");
  const normalizedTopik = topik.toLowerCase();

  if (sheet.getLastRow() >= 2 && topicCol !== -1) {
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
    for (let i = 0; i < values.length; i += 1) {
      const existingTopic = String(values[i][topicCol] || "").trim().toLowerCase();
      if (existingTopic === normalizedTopik) {
        const targetRow = i + 2;
        const existingId = idCol === -1 ? "" : String(values[i][idCol] || "").trim();
        if (timeCol !== -1) sheet.getRange(targetRow, timeCol + 1).setValue(timestamp);
        if (contentCol !== -1) sheet.getRange(targetRow, contentCol + 1).setValue(isiMemori);
        if (sourceCol !== -1) sheet.getRange(targetRow, sourceCol + 1).setValue(sumber);
        if (statusCol !== -1) sheet.getRange(targetRow, statusCol + 1).setValue("Aktif");

        const resolvedLogs = (idLogBelajar ? markLearningLogResolved(spreadsheet, idLogBelajar, "Sudah Dipelajari") : 0)
          + markLearningLogResolved(spreadsheet, topik, "Sudah Dipelajari");

        return {
          ok: true,
          updated: true,
          sheet: sheet.getName(),
          row: targetRow,
          id: existingId,
          topik,
          isi_memori: isiMemori,
          resolved_learning_logs: resolvedLogs,
        };
      }
    }
  }

  const targetRow = findLastPopulatedRow(sheet, [idCol, topicCol, contentCol]) + 1;
  const generatedId = generatePrefixedId(sheet, idCol, "M");
  if (idCol !== -1) sheet.getRange(targetRow, idCol + 1).setValue(generatedId);
  if (timeCol !== -1) sheet.getRange(targetRow, timeCol + 1).setValue(timestamp);
  if (topicCol !== -1) sheet.getRange(targetRow, topicCol + 1).setValue(topik);
  if (contentCol !== -1) sheet.getRange(targetRow, contentCol + 1).setValue(isiMemori);
  if (sourceCol !== -1) sheet.getRange(targetRow, sourceCol + 1).setValue(sumber);
  if (statusCol !== -1) sheet.getRange(targetRow, statusCol + 1).setValue("Aktif");

  const resolvedLogs = (idLogBelajar ? markLearningLogResolved(spreadsheet, idLogBelajar, "Sudah Dipelajari") : 0)
    + markLearningLogResolved(spreadsheet, topik, "Sudah Dipelajari");

  return {
    ok: true,
    updated: false,
    sheet: sheet.getName(),
    row: targetRow,
    id: generatedId,
    topik,
    isi_memori: isiMemori,
    resolved_learning_logs: resolvedLogs,
  };
}

function deleteHaifaMemory(spreadsheet, payload) {
  const sheet = findSheetCaseInsensitive(spreadsheet, MEMORY_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) {
    return { ok: false, error: "Tab Memori_Haifa masih kosong." };
  }

  const targetId = String(payload.id_memori || payload.id || "").trim().toLowerCase();
  const targetTopik = String(payload.topik || payload.topic || "").trim().toLowerCase();
  if (!targetId && !targetTopik) {
    return { ok: false, error: "Sebutkan ID memori atau topik yang ingin dihapus." };
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_memori"]);
  const topicCol = findColumnByAliases(headers, ["topik", "topic", "judul", "kategori"]);
  const contentCol = findColumnByAliases(headers, ["isi_memori", "isi", "memori", "nilai", "value", "keterangan"]);

  const matches = [];
  for (let i = 1; i < values.length; i += 1) {
    const rowId = idCol === -1 ? "" : String(values[i][idCol] || "").trim();
    const rowTopik = topicCol === -1 ? "" : String(values[i][topicCol] || "").trim();
    const rowIsi = contentCol === -1 ? "" : String(values[i][contentCol] || "").trim();

    if (targetId && rowId.toLowerCase() !== targetId) continue;
    if (targetTopik && rowTopik.toLowerCase().indexOf(targetTopik) === -1 && rowIsi.toLowerCase().indexOf(targetTopik) === -1) continue;

    matches.push({
      rowNumber: i + 1,
      id: rowId,
      topik: rowTopik,
      isi_memori: rowIsi,
    });
  }

  if (matches.length === 0) {
    return { ok: false, error: "Tidak ditemukan memori yang cocok di tab Memori_Haifa." };
  }

  if (matches.length > 1 && !targetId) {
    return {
      ok: false,
      need_confirmation: true,
      error: "Ditemukan " + matches.length + " memori yang cocok. Sebutkan ID memori yang lebih spesifik.",
      matches,
    };
  }

  const victim = matches[0];
  sheet.deleteRow(victim.rowNumber);
  return {
    ok: true,
    deleted: victim,
  };
}

function readLearningLogs(spreadsheet, onlyPending) {
  const sheet = findSheetCaseInsensitive(spreadsheet, LEARNING_LOG_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) {
    return { pending_count: 0, items: [] };
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_log"]);
  const timeCol = findColumnByAliases(headers, ["waktu_masuk", "waktu"]);
  const nameCol = findColumnByAliases(headers, ["nama_tamu", "nama"]);
  const phoneCol = findColumnByAliases(headers, ["no_wa", "nomor_wa", "no_hp"]);
  const topicCol = findColumnByAliases(headers, ["topik_ringkas", "topik"]);
  const questionCol = findColumnByAliases(headers, ["pertanyaan_tamu", "pertanyaan"]);
  const replyCol = findColumnByAliases(headers, ["jawaban_sementara", "jawaban"]);
  const statusCol = findColumnByAliases(headers, ["status"]);

  const items = [];
  let pendingCount = 0;
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const topik = topicCol === -1 ? "" : String(row[topicCol] || "").trim();
    const pertanyaan = questionCol === -1 ? "" : String(row[questionCol] || "").trim();
    if (!topik && !pertanyaan) continue;
    const status = statusCol === -1 ? "Menunggu Jawaban Admin" : String(row[statusCol] || "Menunggu Jawaban Admin").trim();
    const isPending = status.toLowerCase().indexOf("menunggu") !== -1;
    if (isPending) pendingCount += 1;
    if (onlyPending && !isPending) continue;

    items.push({
      id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
      waktu: timeCol === -1 ? "" : formatCellDate(row[timeCol]),
      nama_tamu: nameCol === -1 ? "" : String(row[nameCol] || "").trim(),
      no_wa: phoneCol === -1 ? "" : String(row[phoneCol] || "").trim(),
      topik_ringkas: topik,
      pertanyaan_tamu: pertanyaan,
      jawaban_sementara: replyCol === -1 ? "" : String(row[replyCol] || "").trim(),
      status,
    });
  }

  return {
    pending_count: pendingCount,
    items: items.reverse().slice(0, 30),
  };
}

function recordLearningQuestion(spreadsheet, payload) {
  const topikRingkas = String(payload.topik_ringkas || payload.topik || "").trim().slice(0, 120);
  const pertanyaanTamu = String(payload.pertanyaan_tamu || payload.pertanyaan || "").trim().slice(0, 600);
  const namaTamu = String(payload.nama_tamu || "").trim().slice(0, 100);
  const noWa = String(payload.no_wa || "").trim().slice(0, 30);
  const jawabanSementara = String(payload.jawaban_sementara || "Diarahkan ke Bang Arief").trim().slice(0, 300);

  if (!topikRingkas && !pertanyaanTamu) {
    return { ok: false, error: "Topik atau pertanyaan tamu tidak boleh kosong." };
  }

  const sheet = getOrCreateLearningLogSheet(spreadsheet);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idCol = findColumnByAliases(headers, ["id", "id_log"]);
  const timeCol = findColumnByAliases(headers, ["waktu_masuk", "waktu"]);
  const nameCol = findColumnByAliases(headers, ["nama_tamu", "nama"]);
  const phoneCol = findColumnByAliases(headers, ["no_wa", "nomor_wa", "no_hp"]);
  const topicCol = findColumnByAliases(headers, ["topik_ringkas", "topik"]);
  const questionCol = findColumnByAliases(headers, ["pertanyaan_tamu", "pertanyaan"]);
  const replyCol = findColumnByAliases(headers, ["jawaban_sementara", "jawaban"]);
  const statusCol = findColumnByAliases(headers, ["status"]);

  const normalizedTopic = (topikRingkas || pertanyaanTamu).toLowerCase();
  if (sheet.getLastRow() >= 2 && topicCol !== -1 && statusCol !== -1) {
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
    for (let i = values.length - 1; i >= 0; i -= 1) {
      const existingTopic = String(values[i][topicCol] || "").trim().toLowerCase();
      const existingStatus = String(values[i][statusCol] || "").trim().toLowerCase();
      if (existingStatus.indexOf("menunggu") !== -1 && existingTopic === normalizedTopic) {
        return {
          ok: true,
          deduplicated: true,
          id: idCol === -1 ? "" : String(values[i][idCol] || "").trim(),
          topik_ringkas: topikRingkas || pertanyaanTamu,
          status: "Menunggu Jawaban Admin",
        };
      }
    }
  }

  const targetRow = findLastPopulatedRow(sheet, [idCol, topicCol, questionCol]) + 1;
  const generatedId = generatePrefixedId(sheet, idCol, "L");
  const timestamp = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");

  if (idCol !== -1) sheet.getRange(targetRow, idCol + 1).setValue(generatedId);
  if (timeCol !== -1) sheet.getRange(targetRow, timeCol + 1).setValue(timestamp);
  if (nameCol !== -1 && namaTamu) sheet.getRange(targetRow, nameCol + 1).setValue(namaTamu);
  if (phoneCol !== -1 && noWa) {
    const phoneCell = sheet.getRange(targetRow, phoneCol + 1);
    phoneCell.setNumberFormat("@");
    phoneCell.setValue(noWa);
  }
  if (topicCol !== -1) sheet.getRange(targetRow, topicCol + 1).setValue(topikRingkas || pertanyaanTamu.slice(0, 80));
  if (questionCol !== -1) sheet.getRange(targetRow, questionCol + 1).setValue(pertanyaanTamu || topikRingkas);
  if (replyCol !== -1) sheet.getRange(targetRow, replyCol + 1).setValue(jawabanSementara);
  if (statusCol !== -1) sheet.getRange(targetRow, statusCol + 1).setValue("Menunggu Jawaban Admin");

  return {
    ok: true,
    deduplicated: false,
    sheet: sheet.getName(),
    row: targetRow,
    id: generatedId,
    topik_ringkas: topikRingkas || pertanyaanTamu.slice(0, 80),
    pertanyaan_tamu: pertanyaanTamu || topikRingkas,
    status: "Menunggu Jawaban Admin",
  };
}

function mergeDistinctNotes(existingText, newText, maxLen) {
  const limit = maxLen || 420;
  const parts = [];
  const seen = {};
  const addChunk = (raw) => {
    const chunks = String(raw || "").split(/\s*[;|]\s*/);
    for (let i = 0; i < chunks.length; i += 1) {
      const clean = chunks[i].trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      parts.push(clean);
    }
  };
  addChunk(existingText);
  addChunk(newText);
  let joined = parts.join("; ");
  if (joined.length > limit) {
    joined = joined.slice(joined.length - limit).replace(/^[^;]*;\s*/, "");
  }
  return joined;
}

function summarizeGuestBookingsForPhone(spreadsheet, normalizedPhone, fallbackName) {
  const bookings = readBookings(spreadsheet, true);
  const lowerName = String(fallbackName || "").trim().toLowerCase();
  const matched = [];
  for (let i = 0; i < bookings.length; i += 1) {
    const item = bookings[i];
    const phoneMatch = normalizedPhone && item.guestPhone && normalizePhoneCompare(item.guestPhone) === normalizedPhone;
    const nameMatch = !phoneMatch && lowerName && item.guestName && item.guestName.toLowerCase() === lowerName;
    if (phoneMatch || nameMatch) {
      matched.push(item);
    }
  }
  if (matched.length === 0) return { stay_count: 0, latest_stay: "" };
  matched.sort((a, b) => String(b.checkIn || "").localeCompare(String(a.checkIn || "")));
  const latest = matched[0];
  return {
    stay_count: matched.length,
    latest_stay: latest.checkIn + " s.d. " + latest.checkOut,
    booking_name: latest.guestName || "",
  };
}

function readGuestMemoryByPhone(spreadsheet, rawPhone) {
  const targetPhone = normalizePhoneCompare(rawPhone);
  if (!targetPhone) return null;

  let record = null;
  const sheet = findSheetCaseInsensitive(spreadsheet, GUEST_MEMORY_SHEET_NAME);
  if (sheet && sheet.getLastRow() >= 2) {
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const phoneCol = findColumnByAliases(headers, ["no_wa", "nomor_wa", "no_hp", "whatsapp"]);
    const nameCol = findColumnByAliases(headers, ["nama_tamu", "nama", "tamu"]);
    const lastChatCol = findColumnByAliases(headers, ["terakhir_chat", "terakhir_kontak", "waktu"]);
    const prefCol = findColumnByAliases(headers, ["ringkasan_preferensi", "preferensi", "catatan_tamu"]);
    const historyCol = findColumnByAliases(headers, ["riwayat_inap", "riwayat"]);
    const adminNoteCol = findColumnByAliases(headers, ["catatan_admin", "catatan"]);

    if (phoneCol !== -1) {
      for (let i = 1; i < values.length; i += 1) {
        if (normalizePhoneCompare(values[i][phoneCol]) === targetPhone) {
          record = {
            no_wa: String(values[i][phoneCol] || "").trim(),
            nama_tamu: nameCol === -1 ? "" : String(values[i][nameCol] || "").trim(),
            terakhir_chat: lastChatCol === -1 ? "" : formatCellDate(values[i][lastChatCol]),
            ringkasan_preferensi: prefCol === -1 ? "" : String(values[i][prefCol] || "").trim(),
            riwayat_inap: historyCol === -1 ? "" : String(values[i][historyCol] || "").trim(),
            catatan_admin: adminNoteCol === -1 ? "" : String(values[i][adminNoteCol] || "").trim(),
          };
          break;
        }
      }
    }
  }

  const bookingSummary = summarizeGuestBookingsForPhone(
    spreadsheet,
    targetPhone,
    record ? record.nama_tamu : "",
  );
  if (!record && bookingSummary.stay_count === 0) {
    return null;
  }

  return {
    no_wa: (record && record.no_wa) || String(rawPhone || "").trim(),
    nama_tamu: (record && record.nama_tamu) || bookingSummary.booking_name || "",
    terakhir_chat: (record && record.terakhir_chat) || "",
    ringkasan_preferensi: (record && record.ringkasan_preferensi) || "",
    riwayat_inap: (record && record.riwayat_inap) || "",
    catatan_admin: (record && record.catatan_admin) || "",
    stay_count: bookingSummary.stay_count,
    latest_stay: bookingSummary.latest_stay || "",
  };
}

function upsertGuestMemory(spreadsheet, payload) {
  const rawPhone = String(payload.no_wa || "").trim();
  const normalizedPhone = normalizePhoneCompare(rawPhone);
  if (!normalizedPhone) {
    return { ok: false, error: "Nomor WhatsApp tamu wajib diisi untuk memori tamu." };
  }

  const namaTamu = String(payload.nama_tamu || "").trim().slice(0, 100);
  const ringkasanPreferensi = String(payload.ringkasan_preferensi || "").trim().slice(0, 350);
  const riwayatInap = String(payload.riwayat_inap || "").trim().slice(0, 350);
  const isAdmin = Boolean(payload.is_admin);
  const catatanAdmin = isAdmin ? String(payload.catatan_admin || "").trim().slice(0, 350) : "";

  const sheet = getOrCreateGuestMemorySheet(spreadsheet);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const phoneCol = findColumnByAliases(headers, ["no_wa", "nomor_wa", "no_hp", "whatsapp"]);
  const nameCol = findColumnByAliases(headers, ["nama_tamu", "nama", "tamu"]);
  const lastChatCol = findColumnByAliases(headers, ["terakhir_chat", "terakhir_kontak", "waktu"]);
  const prefCol = findColumnByAliases(headers, ["ringkasan_preferensi", "preferensi", "catatan_tamu"]);
  const historyCol = findColumnByAliases(headers, ["riwayat_inap", "riwayat"]);
  const adminNoteCol = findColumnByAliases(headers, ["catatan_admin", "catatan"]);

  const timestamp = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");

  if (sheet.getLastRow() >= 2 && phoneCol !== -1) {
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
    for (let i = 0; i < values.length; i += 1) {
      if (normalizePhoneCompare(values[i][phoneCol]) === normalizedPhone) {
        const targetRow = i + 2;
        const existingName = nameCol === -1 ? "" : String(values[i][nameCol] || "").trim();
        const existingPref = prefCol === -1 ? "" : String(values[i][prefCol] || "").trim();
        const existingHist = historyCol === -1 ? "" : String(values[i][historyCol] || "").trim();
        const existingAdmin = adminNoteCol === -1 ? "" : String(values[i][adminNoteCol] || "").trim();

        const finalName = namaTamu || existingName;
        const finalPref = ringkasanPreferensi ? mergeDistinctNotes(existingPref, ringkasanPreferensi, 420) : existingPref;
        const finalHist = riwayatInap ? mergeDistinctNotes(existingHist, riwayatInap, 420) : existingHist;
        const finalAdmin = catatanAdmin ? mergeDistinctNotes(existingAdmin, catatanAdmin, 420) : existingAdmin;

        if (nameCol !== -1 && finalName) sheet.getRange(targetRow, nameCol + 1).setValue(finalName);
        if (lastChatCol !== -1) sheet.getRange(targetRow, lastChatCol + 1).setValue(timestamp);
        if (prefCol !== -1 && finalPref) sheet.getRange(targetRow, prefCol + 1).setValue(finalPref);
        if (historyCol !== -1 && finalHist) sheet.getRange(targetRow, historyCol + 1).setValue(finalHist);
        if (adminNoteCol !== -1 && isAdmin && finalAdmin) sheet.getRange(targetRow, adminNoteCol + 1).setValue(finalAdmin);

        return {
          ok: true,
          updated: true,
          row: targetRow,
          no_wa: rawPhone,
          nama_tamu: finalName,
          ringkasan_preferensi: finalPref,
          riwayat_inap: finalHist,
          catatan_admin: finalAdmin,
        };
      }
    }
  }

  const targetRow = findLastPopulatedRow(sheet, [phoneCol, nameCol]) + 1;
  if (phoneCol !== -1) {
    const phoneCell = sheet.getRange(targetRow, phoneCol + 1);
    phoneCell.setNumberFormat("@");
    phoneCell.setValue(rawPhone);
  }
  if (nameCol !== -1 && namaTamu) sheet.getRange(targetRow, nameCol + 1).setValue(namaTamu);
  if (lastChatCol !== -1) sheet.getRange(targetRow, lastChatCol + 1).setValue(timestamp);
  if (prefCol !== -1 && ringkasanPreferensi) sheet.getRange(targetRow, prefCol + 1).setValue(ringkasanPreferensi);
  if (historyCol !== -1 && riwayatInap) sheet.getRange(targetRow, historyCol + 1).setValue(riwayatInap);
  if (adminNoteCol !== -1 && isAdmin && catatanAdmin) sheet.getRange(targetRow, adminNoteCol + 1).setValue(catatanAdmin);

  return {
    ok: true,
    updated: false,
    row: targetRow,
    no_wa: rawPhone,
    nama_tamu: namaTamu,
    ringkasan_preferensi: ringkasanPreferensi,
    riwayat_inap: riwayatInap,
    catatan_admin: catatanAdmin,
  };
}

function doGet(e) {
  const secret = e && e.parameter ? e.parameter.secret : "";
  if (!isAuthorized(secret)) {
    return jsonResponse({ ok: false, error: "Secret tidak valid." });
  }

  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const guestPhoneOnly = String((e && e.parameter && e.parameter.guest_phone) || "").trim();
    if (guestPhoneOnly && !(e && e.parameter && e.parameter.include_guests === "1") && !(e && e.parameter && e.parameter.include_memory === "1")) {
      return jsonResponse({
        ok: true,
        guest_memory: readGuestMemoryByPhone(spreadsheet, guestPhoneOnly),
      });
    }

    const includeGuests = Boolean(e && e.parameter && e.parameter.include_guests === "1");
    const responsePayload = {
      ok: true,
      bookings: readBookings(spreadsheet, includeGuests),
      info: readBotInfo(spreadsheet),
      memories: readHaifaMemories(spreadsheet, ""),
    };
    if (e && e.parameter && e.parameter.include_memory === "1") {
      responsePayload.memories = readHaifaMemories(spreadsheet, e.parameter.keyword || "");
      responsePayload.learning_logs = readLearningLogs(spreadsheet, false);
      const guestMemSheet = findSheetCaseInsensitive(spreadsheet, GUEST_MEMORY_SHEET_NAME);
      responsePayload.guest_memories_count = guestMemSheet && guestMemSheet.getLastRow() >= 2
        ? guestMemSheet.getLastRow() - 1
        : 0;
    }
    if (guestPhoneOnly) {
      responsePayload.guest_memory = readGuestMemoryByPhone(spreadsheet, guestPhoneOnly);
    }
    if (e && e.parameter && e.parameter.include_pending === "1") {
      responsePayload.pending = readPendingBookings(spreadsheet);
    }
    if (e && e.parameter && e.parameter.include_brimo === "1") {
      responsePayload.brimo_mutations = readRecentIncomingBrimoMutations(spreadsheet, 3);
    }
    if (e && e.parameter && e.parameter.include_expenses === "1") {
      responsePayload.expenses = readExpenses(
        spreadsheet,
        e.parameter.month || "",
        e.parameter.room || "",
      );
    }
    if (e && e.parameter && e.parameter.include_recap === "1") {
      responsePayload.room_recap = readMonthlyRoomRecap(
        spreadsheet,
        e.parameter.month || "",
        e.parameter.room || "",
      );
    }
    if (e && e.parameter && e.parameter.include_income === "1") {
      responsePayload.income_recap = readMonthlyIncomeRecap(
        spreadsheet,
        e.parameter.month || "",
        e.parameter.room || "",
      );
    }
    if (e && e.parameter && e.parameter.include_feedback === "1") {
      responsePayload.feedback = readFeedbackFromSheet(
        spreadsheet,
        e.parameter.month || "",
      );
    }
    if (e && e.parameter && e.parameter.debug === "1") {
      const bookingSheet = spreadsheet.getSheetByName(BOOKING_SHEET_NAME);
      const tamuSheet = findSheetCaseInsensitive(spreadsheet, TAMU_SHEET_NAME);
      responsePayload.debug = {
        sheets: spreadsheet.getSheets().map((s) => s.getName()),
        booking_headers: bookingSheet ? bookingSheet.getRange(1, 1, 1, bookingSheet.getLastColumn()).getValues()[0] : [],
        tamu_sheet_found: tamuSheet ? tamuSheet.getName() : null,
        tamu_headers: tamuSheet ? tamuSheet.getRange(1, 1, 1, tamuSheet.getLastColumn()).getValues()[0] : [],
      };
    }
    return jsonResponse(responsePayload);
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

  if (payload.action === "verify_and_lock_brimo") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(verifyAndLockBrimo(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, verified: false, locked: false, error: String(error) });
    }
  }

  if (payload.action === "lock_booking") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(lockRoomsInBookingSheet(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "delete_booking") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(deleteBookingsFromSheet(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "create_expense") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(recordExpenseInSheet(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "delete_expense") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(deleteExpenseFromSheet(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "create_feedback") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(recordFeedbackInSheet(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "save_memory") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(saveHaifaMemory(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "delete_memory") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(deleteHaifaMemory(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "record_learning_question") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(recordLearningQuestion(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
  }

  if (payload.action === "upsert_guest_memory") {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse(upsertGuestMemory(spreadsheet, payload));
    } catch (error) {
      return jsonResponse({ ok: false, error: String(error) });
    }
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
