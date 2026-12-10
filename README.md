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

API membaca kolom `kamar`, `Check_in`, `Check_out`, dan label kamar (`label_kalender` atau `label_kalendar`) dari tab `Booking`. Jika label kamar tidak tersedia atau nilainya tidak dikenali, nilai `kamar` 5 dipetakan ke Deenaya dan 6 ke Almaheera. Tanggal menginap dihitung dari tanggal check-in hingga sebelum tanggal check-out. Nama tamu, nomor telepon, pembayaran, dan data kamar lain tidak dikirim ke aplikasi.

Bagian simulasi memeriksa ketersediaan kamar untuk setiap malam yang dipilih, lalu menyiapkan permintaan pemesanan ke WhatsApp `+62 857-5489-8215` jika kamar tersedia. Simulasi tidak menyimpan reservasi ke spreadsheet; pemesanan baru berlaku setelah dikonfirmasi melalui WhatsApp. Tarif per kamar per malam: 24 Desember–4 Januari setiap tahun Rp200.000; di luar tanggal tersebut 1–2 malam Rp180.000, 3–7 malam Rp150.000, dan lebih dari 7 malam Rp100.000. Tarif khusus berlaku pada malam yang jatuh dalam periode tersebut. Kalender menyediakan data sampai satu tahun ke depan.

**Privasi:** spreadsheet ini berisi nomor telepon tamu. Jangan ubah aksesnya menjadi publik hanya agar kalender berfungsi: akses publik dapat membuka tab lain, terlepas dari data yang dipilih API kalender. Sumber saat ini hanya dapat dibaca jika spreadsheet memang sudah dapat diakses publik. Untuk penggunaan privat dengan login dan popup kontak, spreadsheet perlu dibatasi dan backend Vercel perlu dikonfigurasi untuk membacanya dengan kredensial read-only; fitur tersebut belum diaktifkan.

Browser hanya mengakses endpoint project sendiri; endpoint mengambil data kalender dari Google Sheets tanpa cache.
