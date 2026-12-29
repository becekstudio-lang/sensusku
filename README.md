# SensusKu — PWA Pendataan Warga Desa/Kelurahan

Aplikasi web progresif (PWA) untuk pendataan warga internal desa/kelurahan:
data Kartu Keluarga (KK) dan anggota keluarga, data rumah beserta titik
lokasinya, alur verifikasi, dashboard statistik, dan export CSV untuk Excel.

> **Catatan:** Ini proyek portofolio/demo. Bukan sensus resmi BPS.
> Seluruh data awal (26 KK) adalah **data fiktif** dan tersimpan hanya di
> perangkat pengguna (localStorage) — tidak dikirim ke server mana pun.

## Fitur

- **Login 3 petugas lapangan** (`petugas01`, `petugas02`, `petugas03`),
  **admin desa/kelurahan**, dan **kepala desa/lurah**, dengan hak akses berbeda:
  - Petugas: menambah data KK (masuk berstatus *menunggu*), mengubah/menghapus
    data *menunggu* miliknya sendiri. Setiap data mencatat petugas penginputnya.
  - Admin: memverifikasi (setujui/tolak) semua data, mengubah/menghapus semua
    data, dan export CSV.
  - Kepala desa/lurah: dashboard statistik dan export CSV saja.
- CRUD KK + anggota keluarga (hubungan, tanggal lahir/usia otomatis, jenis
  kelamin, pendidikan, pekerjaan, penanda rentan: lansia, balita, ibu hamil,
  disabilitas) dan data rumah (kondisi, listrik, air, jamban, koordinat GPS).
- No. KK/NIK selalu ditampilkan dan diexport dalam keadaan **tersamar**.
- Deteksi duplikat no. KK saat menyimpan.
- Dashboard: total penduduk, KK, laki-laki/perempuan, kelompok usia,
  warga rentan, penduduk per RT/RW, tingkat pendidikan.
- Pencarian serta filter RT/RW/status.
- Peta rumah skematik (canvas) dari koordinat rumah — tampil **offline**
  tanpa tile peta internet; ketuk pin untuk ringkasan KK.
- **Lokasi Google Maps** (tanpa API key/biaya): ambil titik rumah dari GPS
  perangkat, pilih titik di Google Maps lalu tempel tautan/koordinatnya
  (terbaca otomatis dari format `@lat,lng`, `?q=lat,lng`, dan teks
  `lat, lng`), pratinjau peta Google Maps di detail KK dan tab Peta,
  serta tombol **Buka di Google Maps** per rumah. Tautan pendek
  `maps.app.goo.gl` tidak bisa dibaca langsung dari browser — aplikasi
  memandu pengguna menyalin koordinatnya dari Google Maps.
- Export CSV (UTF-8 BOM) yang terbuka rapi di Excel.
- PWA: bisa diinstal di layar utama HP, berjalan offline setelah terinstal,
  ada indikator online/offline dan tombol reset data demo.

## Akun demo

| Nama pengguna | Kata sandi  | Peran                  |
| ------------- | ----------- | ---------------------- |
| `petugas01`   | `sensus123` | Petugas RT/RW          |
| `petugas02`   | `sensus123` | Petugas RT/RW          |
| `petugas03`   | `sensus123` | Petugas RT/RW          |
| `admin`       | `admin123`  | Admin Desa/Kelurahan   |
| `kades`       | `kades123`  | Kepala Desa/Lurah      |

Akun-akun ini juga ditampilkan di layar login agar mudah didemokan.

> ⚠️ **Login lokal ini hanya untuk demo/portofolio.** Kata sandi tersimpan
> apa adanya di kode aplikasi dan data hanya ada di satu perangkat.
> Untuk produksi nyata wajib memakai server/backend dengan hashing kata
> sandi (mis. bcrypt/argon2), HTTPS, pencatatan audit, dan persetujuan warga.

## Menjalankan di komputer (lokal)

Tidak perlu build step dan tidak ada dependensi. Cukup jalankan server statis
apa pun dari folder ini, contoh:

```bash
cd sensusku-pwa
python3 -m http.server 8080
```

Lalu buka <http://localhost:8080> di browser.

Membuka `index.html` langsung sebagai file (`file://`) juga menampilkan
aplikasinya, tetapi service worker dan instalasi PWA tidak aktif pada
protokol `file://`.

## Deploy gratis agar bisa diinstal di HP

PWA hanya bisa diinstal bila dibuka lewat **HTTPS** (atau `localhost`).
Deploy folder ini apa adanya (tanpa build command) ke salah satu layanan
gratis berikut:

- **Vercel** — `vercel deploy` dari folder ini, atau import repo GitHub;
  framework preset: *Other*, build command dikosongkan, output directory `.`.
- **Netlify** — seret folder ini ke <https://app.netlify.com/drop>, atau
  hubungkan repo GitHub dengan publish directory `.`.
- **GitHub Pages** — push folder ini ke repo, lalu Settings → Pages →
  deploy dari branch utama. Perhatikan: bila aplikasi berada di subpath
  (`namapengguna.github.io/namarepo/`), semua path di proyek ini sudah
  relatif sehingga tetap bekerja.

Setelah deploy, buka alamat HTTPS-nya di HP dan instal seperti di bawah.

## Cara instal di Android (Chrome)

1. Buka alamat HTTPS aplikasi di **Chrome Android**.
2. Ketuk tombol **“Instal Aplikasi”** di menu *Lainnya* dalam aplikasi, atau
   ketuk menu **⋮** di kanan atas Chrome.
3. Pilih **“Instal aplikasi”** atau **“Tambahkan ke layar utama”**.
4. Konfirmasi **Instal/Tambah**. Ikon SensusKu muncul di layar utama,
   aplikasi terbuka full screen, dan tetap berjalan saat offline.

Di iPhone (Safari): tombol **Bagikan** → **“Tambahkan ke Layar Utama”**.

## Lokasi Google Maps

Titik rumah diambil dari Google Maps/GPS:

1. Di form KK, ketuk **Ambil Lokasi GPS** saat berada di rumah warga, atau
2. Ketuk **Pilih di Google Maps**, tentukan titik rumah, salin tautan atau
   koordinatnya, lalu tempel ke kolom *Tempel tautan / koordinat Google
   Maps* — latitude/longitude terisi otomatis. Untuk tautan pendek
   `maps.app.goo.gl`, buka dulu tautannya, tekan lama titik rumah sampai
   koordinat tampil, lalu salin koordinatnya.
3. Detail KK dan tab Peta menampilkan pratinjau Google Maps serta tombol
   **Buka di Google Maps** untuk navigasi ke rumah warga.

Pratinjau Google Maps **butuh internet**; saat offline aplikasi menampilkan
koordinat dan tautannya saja, sementara data pendataan tetap tersimpan dan
bisa diisi offline. Peta skematik di tab Peta juga tetap tampil offline.

## Privasi data

- Data hanya tersimpan di **localStorage perangkat**; tidak ada pengiriman
  ke server atau analitik. Satu-satunya pihak ketiga adalah **Google Maps**:
  saat pratinjau peta dimuat (online), koordinat rumah yang sedang dibuka
  terkirim ke Google. Saat offline pratinjau tidak dimuat.
- No. KK/NIK ditampilkan dan diexport **tersamar** (4 digit awal + 4 digit akhir).
- Jangan memasukkan data warga asli ke versi demo ini. Pemakaian nyata harus
  melalui persetujuan warga, server yang aman, pembatasan akses per peran di
  sisi server, enkripsi, dan kebijakan retensi data yang jelas.

## Struktur file

```
sensusku-pwa/
├── index.html            # kerangka halaman
├── styles.css            # tampilan (mobile-first)
├── app.js                # seluruh logika aplikasi
├── manifest.webmanifest  # manifest PWA
├── sw.js                 # service worker (cache offline)
├── icons/                # ikon 192, 512, dan maskable 512
└── README.md
```

Teknologi: HTML, CSS, dan JavaScript murni — tanpa framework, tanpa CDN,
tanpa build step, sehingga ringan dan bisa offline (kecuali pratinjau
Google Maps yang memang memuat peta dari Google saat online).
