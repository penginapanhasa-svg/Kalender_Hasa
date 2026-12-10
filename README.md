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
2. Impor repository tersebut di Vercel. Gunakan pengaturan default; tidak perlu build command atau environment variable.
3. Deploy. Vercel menyajikan halaman kalender dan endpoint serverless baca-saja `/api/calendar`.

API membaca kolom `kamar`, `Check_in`, `Check_out`, dan label kamar (`label_kalender` atau `label_kalendar`) dari tab `Booking`. Jika label kamar tidak tersedia atau nilainya tidak dikenali, nilai `kamar` 5 dipetakan ke Deenaya dan 6 ke Almaheera. Tanggal menginap dihitung dari tanggal check-in hingga sebelum tanggal check-out. Kalender menandai tanggal check-out dengan ikon sapu sebagai pengingat kamar perlu dibersihkan/disiapkan. Nama tamu, nomor telepon, pembayaran, dan data kamar lain tidak dikirim ke aplikasi.

Bagian simulasi menerima jumlah 1–12 kamar. Kalender hanya melacak ketersediaan dua kamar harian; jumlah di atas 2 hanya menampilkan estimasi dan ketersediaannya perlu dikonfirmasi manual. Untuk masa inap 1–14 malam, simulasi menghitung tarif per malam (1–2 malam Rp180.000, 3–7 malam Rp150.000, dan 8–14 malam Rp100.000 per kamar). Untuk masa inap 1–2 malam yang mencakup 24 Desember–4 Januari, tarifnya Rp200.000 per malam tanpa biaya tambahan. Untuk masa inap 3–14 malam yang mencakup satu atau lebih malam dalam periode tersebut, tambahkan biaya hari libur Rp100.000 sekali per pesanan. Untuk masa inap lebih dari 14 malam, hitungan dialihkan ke tarif bulanan; harga dan ketersediaan kamar harus dikonfirmasi melalui WhatsApp dan tidak dihitung otomatis. Untuk 1–2 kamar sampai 14 malam, simulasi memeriksa setiap malam dan menyiapkan permintaan WhatsApp `+62 857-5489-8215` jika kamar tersedia. Simulasi tidak menyimpan reservasi ke spreadsheet; pemesanan baru berlaku setelah dikonfirmasi melalui WhatsApp. Kalender menyediakan data sampai satu tahun ke depan.

Di samping logo tersedia pintasan berikon untuk menghubungi Kak Mimi melalui WhatsApp `+62 857-5489-8215` dan membuka lokasi Penginapan Hasa. Bagian lokasi menampilkan koordinat Penginapan Hasa (0.898158, 108.963624) pada peta OpenStreetMap dengan Singkawang Grand Mall sebagai patokan sekitar, serta menyediakan tautan Google Maps terbaru. Tombol “Bagikan lokasi” menggunakan fitur berbagi perangkat atau menyalin tautan peta jika fitur berbagi tidak tersedia. Galeri di bagian bawah halaman menampilkan foto kamar tidur dan kamar mandi.

**Privasi:** spreadsheet ini berisi nomor telepon tamu. Jangan ubah aksesnya menjadi publik hanya agar kalender berfungsi: akses publik dapat membuka tab lain, terlepas dari data yang dipilih API kalender. Sumber saat ini hanya dapat dibaca jika spreadsheet memang sudah dapat diakses publik. Untuk penggunaan privat dengan login dan popup kontak, spreadsheet perlu dibatasi dan backend Vercel perlu dikonfigurasi untuk membacanya dengan kredensial read-only; fitur tersebut belum diaktifkan.

Browser hanya mengakses endpoint project sendiri; endpoint mengambil data kalender dari Google Sheets tanpa cache.
