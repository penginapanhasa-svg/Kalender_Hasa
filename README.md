# Kalender Penginapan Hasa

Kalender ketersediaan dua kamar, Almaheera dan Deenaya, yang membaca pemesanan dari Google Sheets. Aplikasi ini tidak memiliki fungsi untuk mengubah spreadsheet dan tidak menyalin data sheet ke repository.

## Jalankan lokal

Python 3 sudah cukup; tidak perlu memasang paket tambahan. Buka terminal di folder project dan jalankan:

```bash
cd D:\Kalender_Hasa
python dev_server.py
```

Buka http://127.0.0.1:8000. Biarkan terminal tetap berjalan selama kalender digunakan. Jangan membuka `index.html` dengan klik ganda karena halaman perlu endpoint API untuk memuat data.

Jika ingin menjalankan lewat Vercel CLI, Node.js LTS diperlukan:

```bash
npx vercel dev
```

## Deploy ke GitHub dan Vercel

1. Unggah file project ini ke repository GitHub.
2. Impor repository tersebut di Vercel. Gunakan pengaturan default; tidak perlu build command.
3. Buat database Redis dari integrasi Upstash di Vercel. Endpoint penghitung menerima `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` atau `UPSTASH_REDIS_KV_REST_API_URL`/`UPSTASH_REDIS_KV_REST_API_TOKEN` yang dibuat integrasi Vercel. Jangan commit nilai rahasia ini.
4. Deploy. Vercel menyajikan halaman kalender, endpoint serverless baca-saja `/api/calendar`, dan penghitung kunjungan `/api/visitors`.

API membaca kolom `kamar`, `Check_in`, `Check_out`, dan label kamar (`label_kalender` atau `label_kalendar`) dari tab `Booking`. Jika label kamar tidak tersedia atau nilainya tidak dikenali, nilai `kamar` 5 dipetakan ke Deenaya dan 6 ke Almaheera. Tanggal menginap dihitung dari tanggal check-in hingga sebelum tanggal check-out. Kalender publik hanya menampilkan status ketersediaan kamar (`Tersedia` atau `Penuh`) per tanggal tanpa menampilkan jumlah kamar. Nama tamu, nomor telepon, pembayaran, dan data kamar lain tidak dikirim ke aplikasi.

Bagian pencarian menerima jumlah 1–12 kamar. Kalender hanya melacak ketersediaan dua kamar harian; jumlah di atas 2 menampilkan estimasi dan menyediakan jalur konfirmasi manual melalui WhatsApp. Memilih tanggal pada kalender akan mengisi check-in serta check-out keesokan hari; tanggal dapat diubah pada formulir. Untuk masa inap 1–14 malam, estimasi tarif per malam adalah 1–2 malam Rp150.000 (Minggu–Jumat) dan Rp180.000 khusus malam Sabtu serta H-1 (malam sebelum) hari libur nasional 2027, 3–7 malam Rp125.000, dan 8–14 malam Rp100.000 per kamar, kecuali malam 31 Desember 2026 yang bertarif Rp230.000. Untuk masa inap 1–2 malam yang mencakup 24 Desember–4 Januari, tarif malam lainnya Rp200.000 tanpa biaya tambahan. Untuk masa inap 3–14 malam yang mencakup satu atau lebih malam dalam periode tersebut, tambahkan biaya hari libur Rp100.000 sekali per pesanan. Untuk masa inap lebih dari 14 malam, harga bulanan dan ketersediaan dikonfirmasi melalui WhatsApp. Simulasi tidak menyimpan reservasi ke spreadsheet; pemesanan baru berlaku setelah dikonfirmasi Hasa melalui WhatsApp. Kalender menyediakan data sampai satu tahun ke depan.

Di samping logo tersedia pintasan berikon untuk menghubungi Hasa melalui WhatsApp dan membuka lokasi Penginapan Hasa. Bagian lokasi menampilkan peta interaktif OpenStreetMap dengan pin berlabel Penginapan Hasa, Singkawang Grand Mall, Three Koi, dan Tugu AI. Tombol “Bagikan lokasi” menggunakan fitur berbagi perangkat atau menyalin tautan peta jika fitur berbagi tidak tersedia. Galeri di bagian bawah halaman menampilkan foto kamar tidur, tampak depan penginapan, dan kamar mandi dalam bentuk karusel yang bisa digeser (swipe).

**Privasi:** spreadsheet ini berisi nomor telepon tamu. Jangan ubah aksesnya menjadi publik hanya agar kalender berfungsi: akses publik dapat membuka tab lain, terlepas dari data yang dipilih API kalender. Sumber saat ini hanya dapat dibaca jika spreadsheet memang sudah dapat diakses publik. Untuk penggunaan privat dengan login dan popup kontak, spreadsheet perlu dibatasi dan backend Vercel perlu dikonfigurasi untuk membacanya dengan kredensial read-only; fitur tersebut belum diaktifkan.

Browser hanya mengakses endpoint project sendiri; endpoint mengambil data kalender dari Google Sheets tanpa cache.
