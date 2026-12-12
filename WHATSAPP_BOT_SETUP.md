# Panduan Pasang Chatbot WhatsApp Haifa (Fonnte + Google Sheets + Gemini AI)

Chatbot **Haifa** berjalan langsung di Vercel milikmu (`/api/whatsapp`), membaca jadwal kamar dari **Google Sheets**, menghitung estimasi harga resmi Penginapan Hasa, menjawab dengan bahasa ramah memakai **Gemini AI**, dan mencatat permintaan pesanan masuk ke tab **`Pending_Booking`**.

---

## Langkah 1 — Pasang Google Apps Script di Google Sheets (3 menit)

1. Buka Google Sheet Penginapan Hasa.
2. Klik menu **Ekstensi (*Extensions*) → Apps Script**.
3. Hapus kode bawaan yang ada, lalu salin-tempel seluruh isi file [`google_apps_script/Code.gs`](./google_apps_script/Code.gs).
4. Pada baris `BOT_SECRET`, ganti `"GANTI_DENGAN_SECRET_ACAK_KAMU"` dengan kata sandi acak buatanmu sendiri (misalnya `hasa_bot_2027_rahasia`).
5. Klik ikon **Simpan (Save)**.
6. Klik tombol biru **Deploy → New deployment**:
   - Klik ikon gerigi → pilih **Web app**
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - Klik **Deploy** → beri izin (*Authorize access*) pada akun Google-mu.
7. **Salin Web app URL** yang muncul (berakhiran `/exec`). Simpan sementara untuk Langkah 4.

*(Opsional)* Kamu bisa membuat tab baru bernama **`Info_Bot`** di Google Sheet dengan 2 kolom (`Topik` di kolom A, `Isi` di kolom B) — misalnya `Jam Check-in` | `14.00 WIB`, `Info DP` | `Transfer DP minimal 50%`. Bot Haifa otomatis membaca tab ini! Tab **`Pending_Booking`** akan dibuat otomatis saat pesanan pertama masuk.

---

## Langkah 2 — Ambil Gemini API Key Gratis (2 menit)

1. Buka https://aistudio.google.com/apikey dan login dengan akun Google.
2. Klik **Create API Key** → salin kunci API yang muncul.

---

## Langkah 3 — Siapkan Fonnte untuk Nomor WA `08980398712` (3 menit)

1. Daftar / login di https://fonnte.com/.
2. Tambahkan device baru dengan nomor WhatsApp `08980398712`, lalu **scan QR** lewat aplikasi WhatsApp di HP (nomor tetap bisa dipakai chat biasa di HP).
3. Salin **Token** device Fonnte kamu.
4. Masuk ke pengaturan device → isi **Webhook URL** dengan:
   ```text
   https://kalenderhasa.vercel.app/api/whatsapp?secret=SECRET_WEBHOOK_KAMU
   ```
   *(Ganti `SECRET_WEBHOOK_KAMU` dengan kata sandi acak buatanmu sendiri.)*
5. Pastikan opsi **Autoreply / Webhook** di Fonnte aktif (dan matikan autoreply bawaan Fonnte jika ada agar tidak balas ganda).

---

## Langkah 4 — Masukkan Environment Variables di Vercel & Deploy (2 menit)

1. Push dulu perubahan repo ini ke GitHub dari terminal:
   ```powershell
   git add .
   git commit -m "Tambah chatbot WhatsApp Haifa dengan Fonnte, Google Sheets, dan Gemini AI"
   git push origin main
   ```
2. Buka dashboard **Vercel** → pilih project **Kalender_Hasa** → **Settings → Environment Variables**.
3. Tambahkan variabel berikut (untuk Environment: *Production*, *Preview*, *Development*):

   | Name | Value |
   | --- | --- |
   | `FONNTE_TOKEN` | Token device dari Fonnte |
   | `FONNTE_WEBHOOK_SECRET` | `SECRET_WEBHOOK_KAMU` yang kamu pasang di URL webhook Fonnte |
   | `GEMINI_API_KEY` | API key dari Google AI Studio |
   | `GSHEET_WEBHOOK_URL` | Web app URL (`/exec`) dari Google Apps Script |
   | `GSHEET_WEBHOOK_SECRET` | Nilai `BOT_SECRET` yang kamu tulis di `Code.gs` |

   *(Opsional)* `GEMINI_MODEL` — default-nya `gemini-3.5-flash-lite` (tidak perlu diisi kecuali ingin mengganti model).

4. Setelah semua disimpan, masuk ke tab **Deployments** di Vercel → klik titik tiga pada deployment terbaru → **Redeploy** agar semua Environment Variables aktif.

---

## Langkah 5 — Tes Chatbot Haifa

1. Cek status server di browser: buka `https://kalenderhasa.vercel.app/api/whatsapp`.
   Pastikan muncul:
   ```json
   {
     "ok": true,
     "configured": {
       "fonnte": true,
       "gemini": true,
       "gsheetWebhook": true
     }
   }
   ```
2. Kirim chat WhatsApp dari HP lain ke `08980398712`, misalnya:
   - *"Halo kak, tanggal 20 sampai 22 ada kamar kosong? Berapa ya?"*
   - *"Kalau mau pesan 1 kamar atas nama Budi buat tanggal itu bisa?"*
3. Cek Google Sheet kamu — tab **`Pending_Booking`** akan otomatis terisi 1 baris baru dengan status **`Menunggu Konfirmasi`**!

---

## Keamanan & Catatan Penting
- Bot **otomatis mengabaikan grup WhatsApp** dan status broadcast, jadi hanya membalas chat pribadi dari tamu.
- Bot **tidak pernah menampilkan sisa jumlah kamar** atau nama internal (`Almaheera`/`Deenaya`) — hanya menjawab **Tersedia** atau **Penuh**.
- Pesanan yang dicatat bot masuk ke **`Pending_Booking`** (tidak mengubah tab `Booking` utama) sampai kamu verifikasi dan konfirmasi ke tamu.
- Jangan pernah menuliskan token atau API key langsung di file kode GitHub; selalu simpan di **Vercel Environment Variables**.
