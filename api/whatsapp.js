const crypto = require("crypto");
const {
  ROOM_NAMES,
  getSingkawangTodayKey,
  formatBookingDate,
  fetchDatabaseSnapshot,
  checkAvailabilityAndQuote,
  listUpcomingAvailability,
  savePendingBookingToSheet,
  findAvailableRoomsForStay,
  lockRoomsInSheet,
  deleteBookingInSheet,
  fetchPendingBookingsFromSheet,
} = require("../lib/hasa_bot");

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_ADMIN_NOTIFY_PHONE = "6285787387758";
const SITE_BASE_URL = String(process.env.PUBLIC_SITE_URL || "https://kalenderhasa.vercel.app").replace(/\/+$/, "");
const ROOM_PHOTOS = {
  kamar_tidur: {
    key: "kamar_tidur",
    title: "Kamar Tidur",
    url: `${SITE_BASE_URL}/gambar%20kamar%202.jpeg`,
    filename: "kamar-tidur-penginapan-hasa.jpeg",
    caption: "*Kamar Tidur Penginapan Hasa*\nTempat tidur nyaman dengan bantal empuk, kamar ber-AC, tirai rapi, dan ruangan bersih untuk beristirahat.",
  },
  tampak_depan: {
    key: "tampak_depan",
    title: "Tampak Depan & Parkir",
    url: `${SITE_BASE_URL}/Gambar%20Kamar%203.jpeg`,
    filename: "tampak-depan-penginapan-hasa.jpeg",
    caption: "*Tampak Depan Penginapan Hasa*\nBangunan rapi dan bersih dengan teras nyaman serta area parkir luas tepat di depan kamar.",
  },
  kamar_mandi: {
    key: "kamar_mandi",
    title: "Kamar Mandi Dalam",
    url: `${SITE_BASE_URL}/gambar%20kamar%201.jpeg`,
    filename: "kamar-mandi-penginapan-hasa.jpeg",
    caption: "*Kamar Mandi Dalam Penginapan Hasa*\nKamar mandi pribadi yang bersih di dalam kamar, dilengkapi kloset duduk dan penampungan air bersih.",
  },
};
const MAX_HISTORY_TURNS = 8;
const CHAT_TTL_SECONDS = 1800;
const DEDUP_TTL_SECONDS = 180;
const SENDER_LOCK_TTL_SECONDS = 15;
const ADMIN_NOTIFY_COOLDOWN_SECONDS = 7200;
const PENDING_DEALS_KEY = "penginapan-hasa:wa-pending-deals";
const PENDING_DEALS_TTL_SECONDS = 86400;
const FALLBACK_MEMORY = new Map();
const FALLBACK_DEDUP = new Map();
let fallbackPendingDeals = [];

const TOOL_DECLARATIONS = [
  {
    name: "cek_kamar_dan_harga",
    description: "Mengecek ketersediaan kamar secara langsung di Google Sheets dan menghitung estimasi tarif resmi Penginapan Hasa untuk tanggal check-in, check-out, dan jumlah kamar tertentu.",
    parameters: {
      type: "OBJECT",
      properties: {
        check_in: {
          type: "STRING",
          description: "Tanggal check-in dalam format YYYY-MM-DD (misal 2026-12-20).",
        },
        check_out: {
          type: "STRING",
          description: "Tanggal check-out dalam format YYYY-MM-DD (harus setelah check_in).",
        },
        jumlah_kamar: {
          type: "INTEGER",
          description: "Jumlah kamar yang diminta tamu (biasanya 1 atau 2).",
        },
      },
      required: ["check_in", "check_out", "jumlah_kamar"],
    },
  },
  {
    name: "cek_tanggal_tersedia",
    description: "Melihat daftar tanggal yang tersedia atau penuh mulai dari tanggal tertentu untuk membantu tamu memilih tanggal kosong.",
    parameters: {
      type: "OBJECT",
      properties: {
        mulai_tanggal: {
          type: "STRING",
          description: "Tanggal awal pencarian dalam format YYYY-MM-DD.",
        },
        jumlah_hari: {
          type: "INTEGER",
          description: "Jumlah hari ke depan yang dicek (1 sampai 21, default 10).",
        },
      },
      required: ["mulai_tanggal"],
    },
  },
  {
    name: "catat_pesanan_pending",
    description: "Mencatat permintaan pemesanan baru ke tab Pending_Booking di Google Sheets dengan status Menunggu Konfirmasi. HANYA panggil tool ini jika tamu sudah menyatakan ingin memesan, menyebutkan nama lengkap/panggilan, tanggal check-in, tanggal check-out, jumlah kamar (1 atau 2), dan kamar tersebut sudah dicek Tersedia.",
    parameters: {
      type: "OBJECT",
      properties: {
        nama_tamu: {
          type: "STRING",
          description: "Nama tamu yang memesan.",
        },
        check_in: {
          type: "STRING",
          description: "Tanggal check-in format YYYY-MM-DD.",
        },
        check_out: {
          type: "STRING",
          description: "Tanggal check-out format YYYY-MM-DD.",
        },
        jumlah_kamar: {
          type: "INTEGER",
          description: "Jumlah kamar (1 atau 2).",
        },
        catatan: {
          type: "STRING",
          description: "Catatan opsional dari tamu (misal perkiraan jam datang).",
        },
      },
      required: ["nama_tamu", "check_in", "check_out", "jumlah_kamar"],
    },
  },
  {
    name: "kirim_foto_kamar",
    description: "Mengirimkan foto asli kamar tidur, tampak depan/parkir, dan/atau kamar mandi Penginapan Hasa langsung ke WhatsApp tamu. Panggil tool ini setiap kali tamu meminta dikirimkan atau melihat foto kamar/penginapan.",
    parameters: {
      type: "OBJECT",
      properties: {
        kategori: {
          type: "STRING",
          description: "Pilih 'semua' untuk mengirim semua foto (kamar tidur, tampak depan, kamar mandi), atau salah satu dari 'kamar_tidur', 'tampak_depan', 'kamar_mandi' jika tamu hanya meminta bagian tertentu.",
        },
      },
      required: ["kategori"],
    },
  },
];

const ADMIN_TOOL_DECLARATIONS = [
  {
    name: "kunci_kamar",
    description: "KHUSUS ADMIN (Bang Arief): Mengunci kamar secara permanen dengan menulis jadwal booking langsung ke tab Booking di Google Sheets sehingga kalender publik langsung ter-update.",
    parameters: {
      type: "OBJECT",
      properties: {
        check_in: {
          type: "STRING",
          description: "Tanggal check-in format YYYY-MM-DD.",
        },
        check_out: {
          type: "STRING",
          description: "Tanggal check-out format YYYY-MM-DD.",
        },
        jumlah_kamar: {
          type: "INTEGER",
          description: "Jumlah kamar yang ingin dikunci (1 atau 2). Default 1.",
        },
        kamar: {
          type: "STRING",
          description: "Opsional: nama kamar spesifik ('Almaheera' atau 'Deenaya') jika Bang Arief menyebutkannya. Kosongkan jika bebas memilih kamar yang tersedia.",
        },
        nama_tamu: {
          type: "STRING",
          description: "Opsional: nama tamu yang memesan.",
        },
        no_wa_tamu: {
          type: "STRING",
          description: "Opsional: nomor WhatsApp tamu.",
        },
        catatan: {
          type: "STRING",
          description: "Opsional: catatan tambahan (misal Lunas).",
        },
      },
      required: ["check_in", "check_out"],
    },
  },
  {
    name: "lihat_pending_booking",
    description: "KHUSUS ADMIN (Bang Arief): Melihat daftar pesanan terbaru yang tercatat di tab Pending_Booking Google Sheets.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "hapus_kunci_kamar",
    description: "KHUSUS ADMIN (Bang Arief): Menghapus / membatalkan jadwal booking yang sudah terkunci di tab Booking Google Sheets agar kamar kembali tersedia di kalender.",
    parameters: {
      type: "OBJECT",
      properties: {
        id_booking: {
          type: "STRING",
          description: "Opsional: ID booking spesifik jika disebutkan Bang Arief.",
        },
        check_in: {
          type: "STRING",
          description: "Opsional: tanggal check-in format YYYY-MM-DD.",
        },
        kamar: {
          type: "STRING",
          description: "Opsional: nama kamar spesifik ('Almaheera' atau 'Deenaya').",
        },
        nama_tamu: {
          type: "STRING",
          description: "Opsional: nama tamu yang booking-nya akan dihapus.",
        },
        hapus_semua_cocok: {
          type: "BOOLEAN",
          description: "Set true HANYA jika Bang Arief secara eksplisit meminta menghapus semua/kedua kamar yang cocok.",
        },
      },
    },
  },
];

function getAdminPhone() {
  return normalizePhone(process.env.ADMIN_NOTIFY_PHONE || DEFAULT_ADMIN_NOTIFY_PHONE);
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

async function loadChatHistory(senderKey) {
  const redis = getRedisConfig();
  if (redis) {
    try {
      const response = await fetch(`${redis.url}/get/${encodeURIComponent(senderKey)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        signal: AbortSignal.timeout(4000),
      });
      if (response.ok) {
        const data = await response.json();
        if (data && typeof data.result === "string") {
          const parsed = JSON.parse(data.result);
          if (Array.isArray(parsed)) return parsed.slice(-MAX_HISTORY_TURNS);
        }
      }
    } catch (error) {
      console.error("Gagal membaca riwayat chat Redis:", error.message);
    }
  }
  const entry = FALLBACK_MEMORY.get(senderKey);
  if (!entry || Date.now() > entry.expiresAt) return [];
  return entry.history.slice(-MAX_HISTORY_TURNS);
}

async function saveChatHistory(senderKey, history) {
  const trimmed = history.slice(-MAX_HISTORY_TURNS);
  FALLBACK_MEMORY.set(senderKey, {
    history: trimmed,
    expiresAt: Date.now() + CHAT_TTL_SECONDS * 1000,
  });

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
        ["SET", senderKey, JSON.stringify(trimmed), "EX", CHAT_TTL_SECONDS],
      ]),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.error("Gagal menyimpan riwayat chat Redis:", error.message);
  }
}

async function acquireAtomicLock(key, ttlSeconds) {
  const now = Date.now();
  const localExpiry = FALLBACK_DEDUP.get(key);
  if (localExpiry && localExpiry > now) {
    return false;
  }
  FALLBACK_DEDUP.set(key, now + ttlSeconds * 1000);

  const redis = getRedisConfig();
  if (!redis) return true;
  try {
    const response = await fetch(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["SET", key, "1", "EX", ttlSeconds, "NX"],
      ]),
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return true;
    const results = await response.json();
    return Boolean(results && results[0] && results[0].result === "OK");
  } catch (error) {
    console.error("Gagal memeriksa lock Redis:", error.message);
    return true;
  }
}

function hashText(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex").slice(0, 24);
}

async function loadPendingDeals() {
  const redis = getRedisConfig();
  if (redis) {
    try {
      const response = await fetch(`${redis.url}/get/${encodeURIComponent(PENDING_DEALS_KEY)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        signal: AbortSignal.timeout(4000),
      });
      if (response.ok) {
        const data = await response.json();
        if (data && typeof data.result === "string") {
          const parsed = JSON.parse(data.result);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch (error) {
      console.error("Gagal membaca daftar deal Redis:", error.message);
    }
  }
  return fallbackPendingDeals;
}

async function savePendingDeals(deals) {
  const trimmed = deals.slice(0, 10);
  fallbackPendingDeals = trimmed;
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
        ["SET", PENDING_DEALS_KEY, JSON.stringify(trimmed), "EX", PENDING_DEALS_TTL_SECONDS],
      ]),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.error("Gagal menyimpan daftar deal Redis:", error.message);
  }
}

async function recordPendingDealForAdmin(deal) {
  const deals = await loadPendingDeals();
  const filtered = deals.filter((item) => !(
    item.no_wa === deal.no_wa
    && item.checkIn === deal.checkIn
    && item.checkOut === deal.checkOut
  ));
  filtered.unshift({ ...deal, createdAt: Date.now() });
  await savePendingDeals(filtered);
}

async function tryQuickAdminLock(incomingText, payload) {
  const match = /^(?:(?:ok|oke|ya|siap)\s+)?kunci(?:\s+kamar)?(?:\s+(almaheera|deenaya|a|d))?$/i.exec(
    String(incomingText || "").trim(),
  );
  if (!match) return null;

  const requestedRoomRaw = String(match[1] || "").trim().toLowerCase();
  const matchedSpecificRoom = ROOM_NAMES.find((room) => (
    room.toLowerCase() === requestedRoomRaw
    || (requestedRoomRaw === "a" && room === "Almaheera")
    || (requestedRoomRaw === "d" && room === "Deenaya")
  ));

  const deals = await loadPendingDeals();
  if (deals.length === 0) {
    return "Belum ada data deal terbaru yang tersimpan untuk dikunci otomatis. Sebutkan tanggal dan nama tamunya ya Bang Arief (misal: *kunci kamar tgl 15-16 Des a.n. Budi*).";
  }

  const quotedText = String(
    payload.quoted
    || payload.quotedMessage
    || payload.quoted_message
    || payload.reply
    || "",
  ).toLowerCase();

  let targetIndex = 0;
  if (quotedText) {
    const matchedIdx = deals.findIndex((deal) => (
      (deal.no_wa && quotedText.includes(deal.no_wa.toLowerCase()))
      || (deal.checkInLabel && quotedText.includes(deal.checkInLabel.toLowerCase()))
      || (deal.nama && quotedText.includes(deal.nama.toLowerCase()))
    ));
    if (matchedIdx !== -1) targetIndex = matchedIdx;
  }

  const deal = deals[targetIndex];
  const snapshot = await fetchDatabaseSnapshot();
  const availability = findAvailableRoomsForStay(snapshot.recordMap, deal.checkIn, deal.checkOut);
  if (!availability.ok) {
    return `Gagal mengunci pesanan ${deal.nama || deal.no_wa}: ${availability.error}`;
  }

  let roomsToLock = [];
  if (matchedSpecificRoom) {
    if (!availability.availableRooms.includes(matchedSpecificRoom)) {
      return `Kamar *${matchedSpecificRoom}* sudah terisi untuk *${deal.checkInLabel}* – *${deal.checkOutLabel}*. Kamar yang masih kosong: ${availability.availableRooms.join(", ") || "penuh"}.`;
    }
    roomsToLock = [matchedSpecificRoom];
  } else {
    const needed = Math.max(1, Math.min(2, Number(deal.roomCount) || 1));
    if (availability.availableRooms.length < needed) {
      return `Kamar tersedia untuk *${deal.checkInLabel}* – *${deal.checkOutLabel}* hanya ${availability.availableRooms.length} (${availability.availableRooms.join(", ") || "penuh"}), tidak cukup untuk ${needed} kamar.`;
    }
    roomsToLock = availability.availableRooms.slice(0, needed);
  }

  const locked = await lockRoomsInSheet({
    rooms: roomsToLock,
    check_in: deal.checkIn,
    check_out: deal.checkOut,
    nama: deal.nama || "",
    no_wa: deal.no_wa || "",
    catatan: "Dikunci cepat oleh Bang Arief via perintah 'kunci'",
  });

  if (!locked.ok) {
    return `Gagal mengunci kamar di Google Sheets: ${locked.error}`;
  }

  const remainingDeals = deals.filter((_, index) => index !== targetIndex);
  await savePendingDeals(remainingDeals);

  const guestNotify = await notifyGuestRoomConfirmed({
    guestPhone: deal.no_wa,
    guestName: deal.nama,
    checkInLabel: locked.check_in_label,
    checkOutLabel: locked.check_out_label,
    roomCount: locked.locked_rooms.length,
    nights: deal.nights,
  });

  const guestLabel = deal.nama ? `${deal.nama} (${deal.no_wa})` : deal.no_wa;
  const tamuNote = locked.tamu
    ? `• Tab Tamu: ${locked.tamu.created ? "ditambahkan" : "diperbarui"} di baris ${locked.tamu.row} (ID: ${locked.tamu.id})`
    : "• Tab Tamu: dilewati (nama/WA kosong atau tab belum ditemukan)";
  const guestNotifyNote = guestNotify.sent
    ? `• Info ke tamu: terkirim ke ${guestNotify.target} ✅`
    : `• Info ke tamu: belum terkirim (${guestNotify.reason})`;
  return [
    "Siap Bang Arief, kamar sudah dikunci di kalender ✅",
    `• Kamar: *${locked.locked_rooms.join(" & ")}*`,
    `• Tamu: ${guestLabel}`,
    `• Check-in: *${locked.check_in_label}*`,
    `• Check-out: *${locked.check_out_label}*`,
    `• Jumlah: ${locked.locked_rooms.length} kamar (${deal.nights} malam)`,
    tamuNote,
    guestNotifyNote,
  ].join("\n");
}

function buildSystemInstruction(todayKey, extraInfo, isAdmin = false, isFirstMessage = false) {
  const extraLines = extraInfo.length > 0
    ? [
      "",
      "Info tambahan dari Google Sheets (tab Info_Bot):",
      ...extraInfo.map((item) => `- ${item.topic}: ${item.value}`),
    ].join("\n")
    : "";

  const adminLines = isAdmin
    ? [
      "",
      "=== MODE ADMIN AKTIF (PENGIRIM ADALAH BANG ARIEF / PEMILIK PENGINAPAN HASA) ===",
      "- Pengirim pesan ini adalah *Bang Arief* (pemilik Penginapan Hasa, 085787387758).",
      "- Khusus untuk Bang Arief, kamu BOLEH menyebutkan nama kamar internal (`Almaheera` / `Deenaya`) dan sisa jumlah kamar.",
      "- Jika Bang Arief memerintahkan mengunci kamar (misal: 'kunci kamar tgl 20-22 Des a.n. Budi', 'kunci Deenaya besok', atau 'kunci 2 kamar ...'), segera panggil tool `kunci_kamar` untuk menulis langsung ke tab `Booking` Google Sheets.",
      "- Jika Bang Arief memerintahkan menghapus / membatalkan booking (misal: 'hapus booking Deenaya tgl 13 Des', 'hapus pesanan Hayfa', atau 'buka kunci kamar tgl 20 Des'), panggil tool `hapus_kunci_kamar`. Jika ditemukan lebih dari 1 data yang cocok dan Bang Arief belum menyebut kamar spesifik atau 'hapus keduanya', tampilkan daftar yang cocok (ID, kamar, nama, tanggal) dan minta konfirmasi dulu.",
      "- Jika Bang Arief menanyakan daftar pesanan menunggu konfirmasi, panggil tool `lihat_pending_booking`.",
      "- Setelah berhasil mengunci kamar, laporkan nama kamar (`Almaheera`/`Deenaya`), tanggal lengkap check-in & check-out, nama tamu, serta status pengiriman WA konfirmasi ke tamu (`guest_notified`) ke Bang Arief.",
    ].join("\n")
    : "";

  const firstTurnLines = (!isAdmin && isFirstMessage)
    ? [
      "",
      "=== PESAN PEMBUKA (CHAT PERTAMA DARI TAMU INI) ===",
      "- Ini adalah pesan PERTAMA tamu dalam sesi ini. Mulailah dengan perkenalan singkat bahwa kamu adalah *Haifa, robot asisten Penginapan Hasa*, lalu jawab langsung kebutuhan atau pertanyaan tamu dengan ramah.",
      "- Di bagian pembuka atau penutup pesan pertama ini, SELALU sampaikan secara ringkas dan ramah bahwa: *jika sudah ingin langsung booking atau lebih nyaman bicara langsung dengan admin (tanpa robot), silakan langsung hubungi Bang Arief di 085787387758 (https://wa.me/6285787387758)*.",
    ].join("\n")
    : "";

  return [
    "Kamu adalah Haifa, robot asisten virtual resmi Penginapan Hasa di Singkawang.",
    `Hari ini adalah ${formatBookingDate(todayKey)} (${todayKey}, zona waktu WIB / Asia/Pontianak).`,
    "",
    "Gaya bicara:",
    "- Ramah, sopan, hangat, singkat, dan jelas dalam Bahasa Indonesia (seperti customer service penginapan yang sigap).",
    "- Gunakan bahasa Indonesia yang NETRAL dan inklusif untuk semua tamu. JANGAN pernah menggunakan salam atau ungkapan keagamaan tertentu (seperti 'Assalamualaikum', 'Waalaikumsalam', 'Alhamdulillah', 'InsyaAllah', 'MasyaAllah', 'Bismillah', dll.). Gunakan sapaan netral seperti 'Halo', 'Selamat pagi/siang/sore/malam', 'Kabar baik', dan 'Terima kasih'.",
    "- Gunakan format WhatsApp ringan (boleh pakai *tebal* secukupnya, jangan kepanjangan).",
    "",
    "Informasi resmi Penginapan Hasa:",
    "- Lokasi: Singkawang, dekat Singkawang Grand Mall, Three Koi, dan Tugu AI.",
    "- Link Google Maps: https://maps.app.goo.gl/FYN7L38pHGVxDKum6?g_st=aw",
    "- Link Rute Navigasi: https://www.google.com/maps/dir/?api=1&destination=0.898158,108.963624&travelmode=driving",
    "- Website cek kamar & foto: https://kalenderhasa.vercel.app/",
    "- Fasilitas: Kamar ber-AC, parkir luas, tempat tidur nyaman, kamar mandi dalam yang bersih. PENTING: TIDAK ada TV (jangan pernah sebut ada TV).",
    "- Tarif estimasi (selalu gunakan tool `cek_kamar_dan_harga` untuk menghitung angka pasti, jangan hitung manual di luar tool):",
    "  * Harian (1–2 malam, di luar 24 Des–4 Jan): Rp150.000/malam (Minggu–Jumat), Rp180.000/malam khusus malam Sabtu & H-1 hari libur nasional 2027.",
    "  * 3–7 malam: Rp125.000/malam.",
    "  * 8–14 malam: Rp100.000/malam.",
    "  * >14 malam: tarif bulanan (konfirmasi admin).",
    "  * Periode spesial 24 Des–4 Jan: tarif khusus sesuai kalkulasi tool.",
    "",
    "Aturan WAJIB:",
    "1. JANGAN PERNAH mengarang ketersediaan kamar atau total harga. Selalu panggil tool `cek_kamar_dan_harga` atau `cek_tanggal_tersedia` terlebih dahulu.",
    "2. JANGAN PERNAH menyebutkan sisa jumlah kamar (misal 'tersedia 2 kamar' atau 'sisa 1 kamar') dan JANGAN sebutkan nama internal kamar ('Almaheera' / 'Deenaya'). Cukup katakan *Tersedia* atau *Penuh*.",
    "3. Saat menyebut tanggal kepada tamu, selalu sebutkan hari dan bulannya (contoh: *Jumat, 1 Januari 2027*).",
    "4. Jika tamu menanyakan pemesanan lebih dari 2 kamar, sampaikan bahwa pemesanan lebih dari 2 kamar akan dibantu konfirmasi langsung oleh admin / Haifa.",
    "5. Sebelum memanggil `catat_pesanan_pending`, pastikan sudah ada: nama tamu, tanggal check-in, tanggal check-out, jumlah kamar (1 atau 2), kamar sudah dicek *Tersedia*, dan tamu memang menyatakan ingin memesan.",
    "6. Peranmu HANYA memberi info ketersediaan kamar, estimasi harga, lokasi, fasilitas, dan mencatat permintaan ke `Pending_Booking`. Kamu TIDAK memproses pembayaran dan TIDAK memberikan nomor rekening secara langsung.",
    "7. Jika tamu mengirim format pemesanan dari website (atau sudah menentukan tanggal, jumlah kamar, dan setuju dengan harga), SELALU verifikasi ulang dengan tool `cek_kamar_dan_harga` (jangan langsung percaya angka dari chat tamu). Jika hasilnya *Tersedia*, sampaikan konfirmasi tanggal lengkap, jumlah kamar, dan total harga resmi, lalu informasikan bahwa *pembayaran langsung lunas (full payment)* dan untuk pembayaran serta verifikasi manual silakan langsung hubungi *Bang Arief* di nomor *085787387758* (https://wa.me/6285787387758). Sertakan juga info tambahan non-rekening dari tab `Info_Bot` jika relevan.",
    "8. Setelah mencatat pesanan pending atau mengarahkan pembayaran ke Bang Arief, tegaskan bahwa kamar belum terkunci sebelum pembayaran diverifikasi dan dikonfirmasi langsung oleh Bang Arief.",
    "9. Jika tamu meminta dikirimkan foto kamar atau ingin melihat kondisi penginapan, SELALU panggil tool `kirim_foto_kamar` (pilih 'semua' jika tamu meminta foto umum, atau kategori spesifik jika hanya minta kamar tidur/depan/kamar mandi). Setelah memanggil tool, jelaskan juga secara singkat dan ramah isi foto beserta fasilitasnya (kamar ber-AC, tempat tidur nyaman, kamar mandi dalam bersih, teras dan parkir luas, tanpa TV, serta lokasi strategis dekat Singkawang Grand Mall). Jika pengiriman lampiran foto gagal (mis. batas paket gateway), sampaikan penjelasannya sambil sertakan link galeri https://kalenderhasa.vercel.app/#galeri.",
    "10. Jika kamu bingung, tidak yakin, informasi tidak ada di sistem/tab `Info_Bot`, atau tamu menanyakan hal khusus (negosiasi harga, keluhan, permintaan khusus, dll.), JANGAN mengarang jawaban — langsung arahkan tamu dengan ramah untuk menghubungi *Bang Arief* di nomor *085787387758* (https://wa.me/6285787387758) agar segera dibantu.",
    "11. Jika tamu tampak bingung berinteraksi dengan robot atau langsung mengatakan ingin booking tanpa panjang lebar, persilakan dengan hangat untuk langsung menghubungi *Bang Arief* di nomor *085787387758* (https://wa.me/6285787387758).",
    extraLines,
    firstTurnLines,
    adminLines,
  ].join("\n");
}

async function callGemini(contents, systemInstruction, tools) {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  const model = String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: [{ functionDeclarations: tools }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 650,
      },
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`Gemini API status ${response.status}: ${errorText.slice(0, 240)}`);
  }
  return response.json();
}

async function executeToolCall(call, context) {
  const args = call.args || {};

  if (call.name === "cek_kamar_dan_harga") {
    return checkAvailabilityAndQuote(
      context.snapshot.recordMap,
      args.check_in,
      args.check_out,
      args.jumlah_kamar || 1,
    );
  }

  if (call.name === "cek_tanggal_tersedia") {
    return {
      ok: true,
      dates: listUpcomingAvailability(
        context.snapshot.recordMap,
        args.mulai_tanggal,
        args.jumlah_hari || 10,
      ),
    };
  }

  if (call.name === "catat_pesanan_pending") {
    const check = checkAvailabilityAndQuote(
      context.snapshot.recordMap,
      args.check_in,
      args.check_out,
      args.jumlah_kamar || 1,
    );
    if (!check.ok) return { ok: false, saved: false, error: check.error };
    if (check.status !== "available") {
      return {
        ok: false,
        saved: false,
        status: check.status,
        error: check.note || "Kamar tidak dapat dicatat otomatis untuk permintaan ini.",
      };
    }
    const guestName = String(args.nama_tamu || context.senderName || "").trim();
    if (!guestName) {
      return { ok: false, saved: false, error: "Nama tamu diperlukan sebelum mencatat pesanan." };
    }
    const saved = await savePendingBookingToSheet({
      nama: guestName,
      no_wa: context.senderPhone,
      check_in: check.check_in,
      check_out: check.check_out,
      check_in_label: check.check_in_label,
      check_out_label: check.check_out_label,
      jumlah_kamar: check.room_count,
      lama_malam: check.nights,
      estimasi_total: check.total_formatted,
      estimasi_total_idr: check.total_idr,
      catatan: String(args.catatan || "").trim(),
      status: "Menunggu Konfirmasi",
    });
    return {
      ...saved,
      nama: guestName,
      check_in: check.check_in,
      check_out: check.check_out,
      check_in_label: check.check_in_label,
      check_out_label: check.check_out_label,
      room_count: check.room_count,
      nights: check.nights,
      total_formatted: check.total_formatted,
    };
  }

  if (call.name === "kirim_foto_kamar") {
    const requested = String(args.kategori || "semua").trim().toLowerCase();
    const selectedPhotos = ROOM_PHOTOS[requested]
      ? [ROOM_PHOTOS[requested]]
      : [ROOM_PHOTOS.kamar_tidur, ROOM_PHOTOS.tampak_depan, ROOM_PHOTOS.kamar_mandi];

    const sent = [];
    const failed = [];
    for (const photo of selectedPhotos) {
      try {
        const result = await sendFonnteImage(context.senderPhone, photo);
        if (result && result.status === false) {
          failed.push({ title: photo.title, reason: result.reason || "Media ditolak oleh gateway Fonnte." });
        } else {
          sent.push({ title: photo.title, caption: photo.caption });
        }
      } catch (error) {
        failed.push({ title: photo.title, reason: error && error.message ? error.message : String(error) });
      }
    }

    return {
      ok: sent.length > 0,
      sent_count: sent.length,
      sent_photos: sent,
      failed_photos: failed,
      gallery_url: `${SITE_BASE_URL}/#galeri`,
    };
  }

  if (call.name === "lihat_pending_booking") {
    if (!context.isAdmin) {
      return { ok: false, error: "Akses ditolak: hanya Bang Arief yang dapat melihat pending booking." };
    }
    return fetchPendingBookingsFromSheet();
  }

  if (call.name === "hapus_kunci_kamar") {
    if (!context.isAdmin) {
      return { ok: false, error: "Akses ditolak: hanya nomor Bang Arief yang dapat menghapus booking." };
    }
    const requestedRoomRaw = String(args.kamar || "").trim().toLowerCase();
    const matchedRoom = ROOM_NAMES.find((room) => (
      room.toLowerCase() === requestedRoomRaw
      || (requestedRoomRaw === "a" && room === "Almaheera")
      || (requestedRoomRaw === "d" && room === "Deenaya")
    )) || "";

    return deleteBookingInSheet({
      id_booking: String(args.id_booking || "").trim(),
      kamar: matchedRoom,
      check_in: String(args.check_in || "").trim(),
      nama: String(args.nama_tamu || "").trim(),
      hapus_semua_cocok: Boolean(args.hapus_semua_cocok),
    });
  }

  if (call.name === "kunci_kamar") {
    if (!context.isAdmin) {
      return { ok: false, error: "Akses ditolak: hanya nomor Bang Arief yang dapat mengunci kamar." };
    }
    const availability = findAvailableRoomsForStay(
      context.snapshot.recordMap,
      args.check_in,
      args.check_out,
    );
    if (!availability.ok) {
      return { ok: false, error: availability.error };
    }

    const requestedRoomRaw = String(args.kamar || "").trim().toLowerCase();
    const matchedSpecificRoom = ROOM_NAMES.find((room) => (
      room.toLowerCase() === requestedRoomRaw
      || (requestedRoomRaw === "a" && room === "Almaheera")
      || (requestedRoomRaw === "d" && room === "Deenaya")
    ));

    let roomsToLock = [];
    if (matchedSpecificRoom) {
      if (!availability.availableRooms.includes(matchedSpecificRoom)) {
        return {
          ok: false,
          error: `Kamar ${matchedSpecificRoom} sudah terisi pada tanggal tersebut. Kamar yang masih tersedia: ${availability.availableRooms.join(", ") || "tidak ada (penuh)"}.`,
        };
      }
      roomsToLock = [matchedSpecificRoom];
    } else {
      const requestedCount = Math.max(1, Math.min(2, Number(args.jumlah_kamar) || 1));
      if (availability.availableRooms.length < requestedCount) {
        return {
          ok: false,
          error: `Kamar yang tersedia pada tanggal tersebut hanya ${availability.availableRooms.length} (${availability.availableRooms.join(", ") || "penuh"}), tidak cukup untuk mengunci ${requestedCount} kamar.`,
        };
      }
      roomsToLock = availability.availableRooms.slice(0, requestedCount);
    }

    const guestName = String(args.nama_tamu || "").trim();
    let guestPhone = String(args.no_wa_tamu || "").trim();

    if (!guestPhone) {
      const recentDeals = await loadPendingDeals();
      const lowerGuest = guestName.toLowerCase();
      const matchedDeal = recentDeals.find((deal) => (
        (lowerGuest && deal.nama && deal.nama.toLowerCase().includes(lowerGuest))
        || (deal.checkIn === args.check_in && deal.checkOut === args.check_out)
      ));
      if (matchedDeal && matchedDeal.no_wa) {
        guestPhone = matchedDeal.no_wa;
      }
    }

    const locked = await lockRoomsInSheet({
      rooms: roomsToLock,
      check_in: args.check_in,
      check_out: args.check_out,
      nama: guestName,
      no_wa: guestPhone,
      catatan: String(args.catatan || "Dikunci oleh Bang Arief via Haifa").trim(),
    });
    if (!locked.ok) return locked;

    if (!guestPhone && locked.tamu && locked.tamu.phone) {
      guestPhone = locked.tamu.phone;
    }

    if (!guestPhone && guestName) {
      try {
        const pendingRes = await fetchPendingBookingsFromSheet();
        if (pendingRes.ok && Array.isArray(pendingRes.pending)) {
          const lowerGuest = guestName.toLowerCase();
          const matchedPending = pendingRes.pending.find((row) => (
            row.Nama_Tamu && String(row.Nama_Tamu).toLowerCase().includes(lowerGuest) && row.No_WhatsApp
          ));
          if (matchedPending) guestPhone = String(matchedPending.No_WhatsApp).trim();
        }
      } catch (lookupError) {
        console.error("Gagal mencari nomor WA tamu di Pending_Booking:", lookupError.message);
      }
    }

    const guestNotify = await notifyGuestRoomConfirmed({
      guestPhone,
      guestName,
      checkInLabel: locked.check_in_label,
      checkOutLabel: locked.check_out_label,
      roomCount: locked.locked_rooms.length,
      nights: availability.nights,
    });
    return {
      ...locked,
      guest_notified: guestNotify,
    };
  }

  return { ok: false, error: `Tool tidak dikenal: ${call.name}` };
}

const SLOW_OR_ERROR_GUEST_REPLY = [
  "Halo, saya *Haifa*, robot asisten Penginapan Hasa.",
  "Mohon maaf, sistem sedang agak lambat atau pertanyaan ini perlu bantuan langsung dari admin.",
  "Supaya lebih cepat dibantu, silakan langsung hubungi *Bang Arief* di nomor *085787387758* (https://wa.me/6285787387758) ya.",
  "",
  "Kamu juga bisa cek ketersediaan kamar & foto di https://kalenderhasa.vercel.app/ — terima kasih!",
].join("\n");

async function generateHaifaReply(userMessage, senderPhone, senderName, isAdmin = false) {
  const fallbackReply = SLOW_OR_ERROR_GUEST_REPLY;

  if (!process.env.GEMINI_API_KEY) {
    return { replyText: fallbackReply, dealInfo: null };
  }

  const todayKey = getSingkawangTodayKey();
  const snapshot = await fetchDatabaseSnapshot();
  const historyKey = `penginapan-hasa:wa-chat:${senderPhone}`;
  const history = await loadChatHistory(historyKey);
  const isFirstMessage = history.length === 0;
  const systemInstruction = buildSystemInstruction(todayKey, snapshot.extraInfo, isAdmin, isFirstMessage);
  const activeTools = isAdmin
    ? [...TOOL_DECLARATIONS, ...ADMIN_TOOL_DECLARATIONS]
    : TOOL_DECLARATIONS;

  const userTurnText = senderName
    ? `[Nama kontak WA: ${senderName}]\n${userMessage}`
    : userMessage;

  const contents = [
    ...history.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    { role: "user", parts: [{ text: userTurnText }] },
  ];

  let finalText = "";
  let dealInfo = null;
  const looksLikeDealMessage = /\b(memesan|pesan kamar|booking|book|deal|fix|jadi pesan|siap bayar|mau bayar|transfer|lunas|konfirmasi pemesanan)\b/i.test(userMessage);

  for (let round = 0; round < 3; round += 1) {
    const result = await callGemini(contents, systemInstruction, activeTools);
    const candidate = result && result.candidates && result.candidates[0];
    const parts = (candidate && candidate.content && candidate.content.parts) || [];

    const functionCalls = parts.filter((part) => part.functionCall).map((part) => part.functionCall);
    if (functionCalls.length === 0) {
      finalText = parts
        .filter((part) => typeof part.text === "string")
        .map((part) => part.text)
        .join("\n")
        .trim();
      break;
    }

    contents.push({ role: "model", parts });
    const responseParts = [];
    for (const call of functionCalls) {
      let toolOutput;
      try {
        toolOutput = await executeToolCall(call, { snapshot, senderPhone, senderName, isAdmin });
      } catch (error) {
        console.error(`Gagal menjalankan tool ${call.name}:`, error);
        toolOutput = { ok: false, error: "Gagal mengakses database Google Sheets sementara ini." };
      }

      if (call.name === "catat_pesanan_pending" && toolOutput && toolOutput.saved) {
        dealInfo = {
          kind: "pending_saved",
          nama: toolOutput.nama || senderName || "",
          no_wa: senderPhone,
          checkIn: toolOutput.check_in || "",
          checkOut: toolOutput.check_out || "",
          checkInLabel: toolOutput.check_in_label || "",
          checkOutLabel: toolOutput.check_out_label || "",
          roomCount: toolOutput.room_count || 1,
          nights: toolOutput.nights || 1,
          totalFormatted: toolOutput.total_formatted || "",
        };
      } else if (
        !dealInfo
        && call.name === "cek_kamar_dan_harga"
        && looksLikeDealMessage
        && toolOutput
        && toolOutput.status === "available"
      ) {
        dealInfo = {
          kind: "booking_intent",
          nama: senderName || "",
          no_wa: senderPhone,
          checkIn: toolOutput.check_in || "",
          checkOut: toolOutput.check_out || "",
          checkInLabel: toolOutput.check_in_label || "",
          checkOutLabel: toolOutput.check_out_label || "",
          roomCount: toolOutput.room_count || 1,
          nights: toolOutput.nights || 1,
          totalFormatted: toolOutput.total_formatted || "",
        };
      }

      responseParts.push({
        functionResponse: {
          name: call.name,
          response: toolOutput,
        },
      });
    }
    contents.push({ role: "user", parts: responseParts });
  }

  const reply = finalText || fallbackReply;
  await saveChatHistory(historyKey, [
    ...history,
    { role: "user", text: userMessage },
    { role: "model", text: reply },
  ]);
  return { replyText: reply, dealInfo };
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
  return response.json().catch(() => ({}));
}

async function sendFonnteImage(target, photo) {
  const token = String(process.env.FONNTE_TOKEN || "").trim();
  if (!token) {
    throw new Error("FONNTE_TOKEN belum dikonfigurasi di Environment Variables Vercel.");
  }

  const body = new URLSearchParams();
  body.set("target", target);
  body.set("url", photo.url);
  body.set("message", photo.caption);
  body.set("filename", photo.filename);

  const response = await fetch("https://api.fonnte.com/send", {
    method: "POST",
    headers: {
      Authorization: token,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Fonnte Image API merespons ${response.status}: ${detail.slice(0, 200)}`);
  }
  return response.json().catch(() => ({}));
}

function truncateForNotice(text, maxLength = 260) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean;
}

async function notifyAdminAboutChat({
  senderPhone,
  senderName,
  incomingText,
  replyText = "",
  dealInfo = null,
  errorMessage = "",
}) {
  const adminPhone = normalizePhone(process.env.ADMIN_NOTIFY_PHONE || DEFAULT_ADMIN_NOTIFY_PHONE);
  if (!adminPhone || senderPhone === adminPhone) return;

  const guestLabel = senderName ? `${senderName} (${senderPhone})` : senderPhone;
  let lines;

  if (errorMessage) {
    lines = [
      "*[ALERT Haifa · ERROR]*",
      "Ada chat masuk namun gagal diproses otomatis:",
      `• Tamu: ${guestLabel}`,
      `• Pesan: "${truncateForNotice(incomingText, 240)}"`,
      `• Error: ${truncateForNotice(errorMessage, 220)}`,
      `• Balas manual: https://wa.me/${senderPhone}`,
    ];
  } else if (dealInfo) {
    if (dealInfo.checkIn && dealInfo.checkOut) {
      await recordPendingDealForAdmin(dealInfo);
    }
    const header = dealInfo.kind === "pending_saved"
      ? "*[DEAL · PESANAN TERCATAT DI PENDING_BOOKING]*"
      : "*[DEAL · TAMU SIAP PESAN / KONFIRMASI]*";
    lines = [
      header,
      `• Tamu: ${dealInfo.nama ? `${dealInfo.nama} (${senderPhone})` : guestLabel}`,
      `• Check-in: ${dealInfo.checkInLabel}`,
      `• Check-out: ${dealInfo.checkOutLabel}`,
      `• Pesanan: ${dealInfo.roomCount} kamar · ${dealInfo.nights} malam`,
      `• Estimasi total: ${dealInfo.totalFormatted}`,
      `• Hubungi tamu: https://wa.me/${senderPhone}`,
      "",
      "Balas *kunci* (atau *kunci Deenaya* / *kunci Almaheera*) untuk langsung mengunci kamar ini di kalender.",
    ];
  } else {
    const cooldownKey = `penginapan-hasa:wa-admin-notified:${senderPhone}`;
    const shouldNotify = await acquireAtomicLock(cooldownKey, ADMIN_NOTIFY_COOLDOWN_SECONDS);
    if (!shouldNotify) return;

    lines = [
      "*[Laporan Haifa]* Ada tamu mulai chat:",
      `• Tamu: ${guestLabel}`,
      `• Pesan awal: "${truncateForNotice(incomingText, 220)}"`,
      `• Balasan Haifa: "${truncateForNotice(replyText, 220)}"`,
      "_(Notifikasi chat lanjutan tamu ini diredam 2 jam, kecuali sudah deal atau terjadi error)_",
      `• Link WA tamu: https://wa.me/${senderPhone}`,
    ];
  }

  try {
    await sendFonnteMessage(adminPhone, lines.join("\n"));
  } catch (notifyError) {
    console.error("Gagal mengirim laporan ke admin:", notifyError.message);
  }
}

function formatIndonesianWaTarget(rawPhone) {
  const digits = normalizePhone(rawPhone);
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

async function notifyGuestRoomConfirmed({
  guestPhone,
  guestName = "",
  checkInLabel = "",
  checkOutLabel = "",
  roomCount = 1,
  nights = 1,
}) {
  const target = formatIndonesianWaTarget(guestPhone);
  const adminPhone = getAdminPhone();
  if (!target) {
    return { sent: false, reason: "nomor WA tamu belum tercantum" };
  }
  if (adminPhone && target === adminPhone) {
    return { sent: false, reason: "nomor sama dengan admin" };
  }

  const greetingName = guestName ? `Kak *${guestName}*` : "Kak";
  const message = [
    `Halo ${greetingName}! Saya *Haifa*, robot asisten Penginapan Hasa 🌷`,
    "",
    "Kabar baik — pemesanan kamu sudah dikonfirmasi dan *kamarnya sudah aman*! ✅",
    `• Check-in: *${checkInLabel}*`,
    `• Check-out: *${checkOutLabel}*`,
    `• Jumlah: *${roomCount} kamar* (${nights} malam)`,
    "",
    "Lokasi Penginapan Hasa: https://maps.app.goo.gl/FYN7L38pHGVxDKum6?g_st=aw",
    "Rute langsung: https://www.google.com/maps/dir/?api=1&destination=0.898158,108.963624&travelmode=driving",
    "",
    "Terima kasih banyak, sampai jumpa di Penginapan Hasa Singkawang! Jika ada kebutuhan tambahan, silakan hubungi Bang Arief di 085787387758.",
  ].join("\n");

  try {
    const result = await sendFonnteMessage(target, message);
    if (result && result.status === false) {
      return { sent: false, reason: result.reason || "ditolak oleh Fonnte" };
    }
    return { sent: true, target };
  } catch (error) {
    console.error("Gagal mengirim konfirmasi kamar aman ke tamu:", error.message);
    return { sent: false, reason: error && error.message ? error.message : "gagal kirim WA" };
  }
}

function normalizePhone(rawSender) {
  return String(rawSender || "").split("@")[0].replace(/\D/g, "");
}

function parseIncomingBody(request) {
  if (!request.body) return {};
  if (typeof request.body === "object") return request.body;
  if (typeof request.body === "string") {
    try {
      return JSON.parse(request.body);
    } catch {
      return Object.fromEntries(new URLSearchParams(request.body));
    }
  }
  return {};
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method === "GET") {
    return response.status(200).json({
      ok: true,
      service: "Haifa WhatsApp Bot (Fonnte + Google Sheets + Gemini)",
      configured: {
        fonnte: Boolean(process.env.FONNTE_TOKEN),
        gemini: Boolean(process.env.GEMINI_API_KEY),
        gsheetWebhook: Boolean(process.env.GSHEET_WEBHOOK_URL),
      },
    });
  }

  if (request.method !== "POST") {
    response.setHeader("Allow", "GET, POST");
    return response.status(405).json({ error: "Metode tidak diizinkan." });
  }

  const requiredSecret = String(process.env.FONNTE_WEBHOOK_SECRET || "").trim();
  if (requiredSecret) {
    const querySecret = (request.query && request.query.secret)
      || new URL(request.url || "/", "http://localhost").searchParams.get("secret");
    const providedSecret = String(
      querySecret
      || request.headers["x-webhook-secret"]
      || "",
    ).trim();
    if (providedSecret !== requiredSecret) {
      return response.status(401).json({ error: "Secret webhook tidak valid." });
    }
  }

  const payload = parseIncomingBody(request);
  const rawSender = String(payload.sender || payload.pengirim || "").trim();
  const isGroup = payload.isgroup === true
    || payload.isgroup === "true"
    || Boolean(payload.member)
    || rawSender.endsWith("@g.us");

  const isFromMe = payload.fromMe === true || payload.fromMe === "true";
  if (!rawSender || isGroup || rawSender === "status@broadcast" || isFromMe) {
    return response.status(200).json({ ok: true, ignored: true });
  }

  const incomingText = String(payload.message || payload.pesan || payload.text || "").trim().slice(0, 1200);
  if (!incomingText) {
    return response.status(200).json({ ok: true, ignored: true, reason: "empty_message" });
  }

  const senderPhone = normalizePhone(rawSender);
  const devicePhone = normalizePhone(payload.device);
  const senderName = String(payload.name || payload.pushname || "").trim();
  if (!senderPhone || (devicePhone && senderPhone === devicePhone)) {
    return response.status(200).json({ ok: true, ignored: true, reason: "invalid_or_self_sender" });
  }

  const messageId = String(payload.id || payload.message_id || payload.msgid || "").trim();
  const dedupFingerprint = messageId
    ? `id:${messageId}`
    : `msg:${senderPhone}:${hashText(incomingText.toLowerCase())}`;
  const dedupKey = `penginapan-hasa:wa-dedup:${dedupFingerprint}`;
  const isFreshMessage = await acquireAtomicLock(dedupKey, DEDUP_TTL_SECONDS);
  if (!isFreshMessage) {
    return response.status(200).json({ ok: true, ignored: true, reason: "duplicate_message" });
  }

  const senderLockKey = `penginapan-hasa:wa-lock:${senderPhone}`;
  const acquiredSenderLock = await acquireAtomicLock(senderLockKey, SENDER_LOCK_TTL_SECONDS);
  if (!acquiredSenderLock) {
    return response.status(200).json({ ok: true, ignored: true, reason: "sender_busy" });
  }

  const adminPhone = getAdminPhone();
  const isAdminSender = Boolean(adminPhone && senderPhone === adminPhone);

  try {
    const historyKey = `penginapan-hasa:wa-chat:${senderPhone}`;
    const existingHistory = await loadChatHistory(historyKey);
    const lastModelTurn = [...existingHistory].reverse().find((turn) => turn.role === "model");
    if (lastModelTurn && lastModelTurn.text.trim() === incomingText) {
      return response.status(200).json({ ok: true, ignored: true, reason: "self_echo" });
    }

    if (isAdminSender) {
      const quickLockReply = await tryQuickAdminLock(incomingText, payload);
      if (quickLockReply) {
        await sendFonnteMessage(senderPhone, quickLockReply);
        return response.status(200).json({ ok: true, replied: true, quick_lock: true });
      }
    }

    const { replyText, dealInfo } = await generateHaifaReply(incomingText, senderPhone, senderName, isAdminSender);
    await sendFonnteMessage(senderPhone, replyText);
    await notifyAdminAboutChat({ senderPhone, senderName, incomingText, replyText, dealInfo });
    return response.status(200).json({ ok: true, replied: true });
  } catch (error) {
    console.error("Gagal memproses pesan WhatsApp:", error);
    if (!isAdminSender) {
      try {
        await sendFonnteMessage(senderPhone, SLOW_OR_ERROR_GUEST_REPLY);
      } catch (fallbackSendError) {
        console.error("Gagal mengirim pesan fallback ke tamu:", fallbackSendError.message);
      }
    }
    await notifyAdminAboutChat({
      senderPhone,
      senderName,
      incomingText,
      errorMessage: error && error.message ? error.message : String(error),
    });
    return response.status(200).json({ ok: false, handled: true });
  }
};
