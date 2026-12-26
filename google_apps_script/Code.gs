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

  if (checkInCol === -1 || checkOutCol === -1) {
    return { ok: false, error: "Kolom Check_in atau Check_out tidak ditemukan pada tab Booking." };
  }

  const tamuResult = upsertGuestInTamuSheet(spreadsheet, payload.nama, payload.no_wa);

  const todayIso = Utilities.formatDate(new Date(), "Asia/Pontianak", "yyyy-MM-dd");
  const bookingDate = parseIsoDateToLocalDate(todayIso) || new Date();
  const existingBookingDateFormat = bookingDateCol !== -1 && sheet.getLastRow() >= 2
    ? sheet.getRange(sheet.getLastRow(), bookingDateCol + 1).getNumberFormat() || "dd/mm/yyyy"
    : "dd/mm/yyyy";

  const insertedRows = [];
  const lockedRooms = [];
  const generatedIds = [];
  for (let i = 0; i < rooms.length; i += 1) {
    const roomName = String(rooms[i] || "").trim();
    if (ROOM_NAMES.indexOf(roomName) === -1) continue;

    const targetRow = findLastPopulatedRow(sheet, [idCol, checkInCol, labelCol]) + 1;
    if (idCol !== -1) {
      const nextId = generateNextBookingId(sheet, idCol, 0);
      sheet.getRange(targetRow, idCol + 1).setValue(nextId);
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
      "ID",
      "Tanggal",
      "Kategori",
      "Keterangan",
      "Nominal",
      "Kamar",
      "Waktu_Catat",
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function recordExpenseInSheet(spreadsheet, payload) {
  const nominal = Number(String(payload.nominal || "").replace(/[^\d.-]/g, ""));
  if (!nominal || isNaN(nominal) || nominal <= 0) {
    return { ok: false, error: "Nominal pengeluaran harus berupa angka lebih dari 0." };
  }
  const keterangan = String(payload.keterangan || "").trim();
  if (!keterangan) {
    return { ok: false, error: "Keterangan pengeluaran wajib diisi." };
  }

  const todayIso = Utilities.formatDate(new Date(), "Asia/Pontianak", "yyyy-MM-dd");
  const tanggalIso = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.tanggal || "").trim())
    ? String(payload.tanggal).trim()
    : todayIso;
  const tanggalDate = parseIsoDateToLocalDate(tanggalIso) || new Date();
  const kategori = String(payload.kategori || "Operasional").trim();
  const kamar = String(payload.kamar || "Umum").trim();
  const waktuCatat = Utilities.formatDate(new Date(), "Asia/Pontianak", "dd/MM/yyyy HH:mm:ss");

  const sheet = getOrCreateExpenseSheet(spreadsheet);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];

  const idCol = findColumnByAliases(headers, ["id", "id_pengeluaran", "expense_id"]);
  const dateCol = findColumnByAliases(headers, ["tanggal", "tgl", "date", "tanggal_pengeluaran"]);
  const catCol = findColumnByAliases(headers, ["kategori", "jenis", "pos", "category"]);
  const descCol = findColumnByAliases(headers, ["keterangan", "uraian", "deskripsi", "item", "pengeluaran", "catatan", "notes"]);
  const amountCol = findColumnByAliases(headers, ["nominal", "jumlah", "biaya", "harga", "total", "nilai", "amount", "nominal_idr"]);
  const roomCol = findColumnByAliases(headers, ["kamar", "unit", "room"]);
  const timeCol = findColumnByAliases(headers, ["waktu_catat", "waktu_masuk", "timestamp", "created_at"]);

  const targetRow = findLastPopulatedRow(sheet, [idCol, dateCol, descCol, amountCol]) + 1;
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
  if (catCol !== -1) sheet.getRange(targetRow, catCol + 1).setValue(kategori);
  if (descCol !== -1) sheet.getRange(targetRow, descCol + 1).setValue(keterangan);
  if (amountCol !== -1) {
    const amountCell = sheet.getRange(targetRow, amountCol + 1);
    amountCell.setValue(Math.round(nominal));
    amountCell.setNumberFormat("#,##0");
  }
  if (roomCol !== -1) sheet.getRange(targetRow, roomCol + 1).setValue(kamar);
  if (timeCol !== -1) sheet.getRange(targetRow, timeCol + 1).setValue(waktuCatat);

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

function readExpenses(spreadsheet, monthFilter) {
  const sheet = findSheetCaseInsensitive(spreadsheet, EXPENSE_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) {
    return { items: [], total_idr: 0, count: 0, month: monthFilter || "" };
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_pengeluaran", "expense_id"]);
  const dateCol = findColumnByAliases(headers, ["tanggal", "tgl", "date", "tanggal_pengeluaran"]);
  const catCol = findColumnByAliases(headers, ["kategori", "jenis", "pos", "category"]);
  const descCol = findColumnByAliases(headers, ["keterangan", "uraian", "deskripsi", "item", "pengeluaran", "catatan", "notes"]);
  const amountCol = findColumnByAliases(headers, ["nominal", "jumlah", "biaya", "harga", "total", "nilai", "amount", "nominal_idr"]);
  const roomCol = findColumnByAliases(headers, ["kamar", "unit", "room"]);

  const cleanMonth = /^\d{4}-\d{2}$/.test(String(monthFilter || "").trim())
    ? String(monthFilter).trim()
    : "";

  const items = [];
  let totalIdr = 0;
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const tanggal = dateCol === -1 ? "" : formatCellDate(row[dateCol]);
    const keterangan = descCol === -1 ? "" : String(row[descCol] || "").trim();
    const rawAmount = amountCol === -1 ? 0 : row[amountCol];
    const nominal = typeof rawAmount === "number"
      ? Math.round(rawAmount)
      : Number(String(rawAmount || "0").replace(/[^\d.-]/g, "")) || 0;
    if (!keterangan && nominal <= 0) continue;
    if (cleanMonth && tanggal.indexOf(cleanMonth) !== 0) continue;

    totalIdr += nominal;
    items.push({
      id: idCol === -1 ? "" : String(row[idCol] || "").trim(),
      tanggal,
      kategori: catCol === -1 ? "" : String(row[catCol] || "").trim(),
      keterangan,
      nominal,
      kamar: roomCol === -1 ? "" : String(row[roomCol] || "").trim(),
    });
  }

  return {
    month: cleanMonth,
    count: items.length,
    total_idr: totalIdr,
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
  const headers = values[0];
  const idCol = findColumnByAliases(headers, ["id", "id_pengeluaran", "expense_id"]);
  const dateCol = findColumnByAliases(headers, ["tanggal", "tgl", "date", "tanggal_pengeluaran"]);
  const descCol = findColumnByAliases(headers, ["keterangan", "uraian", "deskripsi", "item", "pengeluaran", "catatan", "notes"]);
  const amountCol = findColumnByAliases(headers, ["nominal", "jumlah", "biaya", "harga", "total", "nilai", "amount", "nominal_idr"]);

  const matches = [];
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    const rowId = idCol === -1 ? "" : String(row[idCol] || "").trim();
    const rowDate = dateCol === -1 ? "" : formatCellDate(row[dateCol]);
    const rowDesc = descCol === -1 ? "" : String(row[descCol] || "").trim();
    const rawAmount = amountCol === -1 ? 0 : row[amountCol];
    const rowAmount = typeof rawAmount === "number"
      ? Math.round(rawAmount)
      : Number(String(rawAmount || "0").replace(/[^\d.-]/g, "")) || 0;

    if (targetId && rowId.toLowerCase() !== targetId) continue;
    if (targetDate && rowDate !== targetDate) continue;
    if (targetDesc && rowDesc.toLowerCase().indexOf(targetDesc) === -1) continue;

    matches.push({
      rowNumber: i + 1,
      id: rowId,
      tanggal: rowDate,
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

function doGet(e) {
  const secret = e && e.parameter ? e.parameter.secret : "";
  if (!isAuthorized(secret)) {
    return jsonResponse({ ok: false, error: "Secret tidak valid." });
  }

  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const includeGuests = Boolean(e && e.parameter && e.parameter.include_guests === "1");
    const responsePayload = {
      ok: true,
      bookings: readBookings(spreadsheet, includeGuests),
      info: readBotInfo(spreadsheet),
    };
    if (e && e.parameter && e.parameter.include_pending === "1") {
      responsePayload.pending = readPendingBookings(spreadsheet);
    }
    if (e && e.parameter && e.parameter.include_brimo === "1") {
      responsePayload.brimo_mutations = readRecentIncomingBrimoMutations(spreadsheet, 3);
    }
    if (e && e.parameter && e.parameter.include_expenses === "1") {
      responsePayload.expenses = readExpenses(spreadsheet, e.parameter.month || "");
    }
    if (e && e.parameter && e.parameter.include_recap === "1") {
      responsePayload.room_recap = readMonthlyRoomRecap(
        spreadsheet,
        e.parameter.month || "",
        e.parameter.room || "",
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
