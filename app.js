'use strict';
/* SensusKu PWA — pendataan warga desa/kelurahan (demo portofolio).
   Data tersimpan di localStorage perangkat. Login lokal hanya untuk demo;
   produksi nyata wajib memakai server + hashing kata sandi di backend. */

const LS_DATA = 'sensusku_data_v1';
const LS_SESSION = 'sensusku_session_v1';

/* Akun demo. Kata sandi sengaja ditampilkan di layar login & README. */
const USERS = [
  { username: 'petugas01', password: 'sensus123', name: 'Petugas 01 — Andi Pratama', role: 'petugas', roleLabel: 'Petugas RT/RW' },
  { username: 'petugas02', password: 'sensus123', name: 'Petugas 02 — Sari Wulandari', role: 'petugas', roleLabel: 'Petugas RT/RW' },
  { username: 'petugas03', password: 'sensus123', name: 'Petugas 03 — Budi Santoso', role: 'petugas', roleLabel: 'Petugas RT/RW' },
  { username: 'admin', password: 'admin123', name: 'Admin Desa/Kelurahan', role: 'admin', roleLabel: 'Admin Desa/Kelurahan' },
  { username: 'kades', password: 'kades123', name: 'Kepala Desa/Lurah', role: 'kades', roleLabel: 'Kepala Desa/Lurah' }
];

const RELATIONS = ['Kepala Keluarga', 'Istri', 'Suami', 'Anak', 'Orang Tua', 'Mertua', 'Cucu', 'Saudara', 'Lainnya'];
const EDUCATIONS = ['Tidak/Belum Sekolah', 'SD', 'SMP', 'SMA/SMK', 'D3', 'S1', 'S2/S3'];
const VULNERABLE = ['Lansia', 'Balita', 'Ibu Hamil', 'Disabilitas'];
const STATUS_LABEL = { waiting: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' };

let state = {
  user: null,          // pengguna yang sedang login
  households: [],      // data KK
  page: 'dashboard',   // dashboard | households | map | settings
  search: '',
  filterRt: '',
  filterRw: '',
  filterStatus: '',
  selectedMapId: null,
  deferredInstall: null
};

/* ---------------- util ---------------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const onlyDigits = (s) => String(s || '').replace(/\D/g, '');

function maskNumber(value) {
  const d = onlyDigits(value);
  if (d.length <= 8) return d ? '••••' + d.slice(-2) : '-';
  return d.slice(0, 4) + '••••••••' + d.slice(-4);
}

function ageFromDob(dob) {
  if (!dob) return null;
  const birth = new Date(dob + 'T00:00:00');
  if (isNaN(birth)) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age < 0 ? 0 : age;
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return '-';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function userLabel(username) {
  const u = USERS.find((x) => x.username === username);
  return u ? u.name + ' (' + u.username + ')' : (username || '-');
}

/* ---------------- lokasi Google Maps (tanpa API key) ---------------- */
function isValidCoord(lat, lng) {
  return isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
}

/* Baca koordinat dari tautan/teks Google Maps.
   Mengembalikan { lat, lng }, { shortLink: true } untuk tautan pendek
   maps.app.goo.gl (tidak bisa di-resolve dari browser karena CORS),
   atau null bila tidak ditemukan. */
function parseGoogleMapsInput(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  if (/(maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(raw)) return { shortLink: true };
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch (e) { /* pakai teks asli */ }
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [
    new RegExp('!3d' + num + '!4d' + num),                       // data tempat: !3dLAT!4dLNG
    new RegExp('@' + num + ',' + num),                            // .../@lat,lng,17z
    new RegExp('[?&](?:q|query|ll|center|destination)=' + num + '[,+ ]+' + num), // ?q=lat,lng
    new RegExp('^' + num + '\\s*[,;]\\s*' + num + '$')           // teks "lat, lng"
  ];
  for (const re of patterns) {
    const m = decoded.match(re);
    if (m) {
      const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
      if (isValidCoord(lat, lng)) return { lat, lng };
    }
  }
  return null;
}

const gmapsEmbedUrl = (lat, lng) => 'https://www.google.com/maps?q=' + lat + ',' + lng + '&z=17&output=embed';
const gmapsOpenUrl = (lat, lng) => 'https://www.google.com/maps/search/?api=1&query=' + lat + ',' + lng;

/* Pratinjau Google Maps; saat offline tampil fallback koordinat + tautan. */
function googleMapsBlock(lat, lng) {
  lat = parseFloat(lat); lng = parseFloat(lng);
  if (!isValidCoord(lat, lng)) return '';
  const coordText = lat.toFixed(6) + ', ' + lng.toFixed(6);
  const openBtn = `<a class="btn small ghost" href="${gmapsOpenUrl(lat, lng)}" target="_blank" rel="noopener">🗺️ Buka di Google Maps</a>`;
  if (!navigator.onLine) {
    return `<div class="gmaps-box"><p class="gmaps-note">📍 Titik rumah: <b>${coordText}</b><br>
      Pratinjau Google Maps butuh internet — Anda sedang offline. Data tetap tersimpan di perangkat.</p>
      <div class="gmaps-actions">${openBtn}</div></div>`;
  }
  return `<div class="gmaps-box">
    <iframe class="gmaps-embed" src="${gmapsEmbedUrl(lat, lng)}" loading="lazy"
      referrerpolicy="no-referrer-when-downgrade" title="Pratinjau lokasi rumah di Google Maps" allowfullscreen></iframe>
    <div class="gmaps-actions"><span class="gmaps-coord">📍 ${coordText}</span>${openBtn}</div>
  </div>`;
}

let toastTimer = null;
function toast(msg) {
  const old = $('.toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

/* ---------------- data demo (fiktif) ---------------- */
function seedData() {
  const heads = [
    ['Hendra Gunawan', 'Ratna Sari'], ['Slamet Riyadi', 'Sri Wahyuni'], ['Agus Salim', 'Dewi Lestari'],
    ['Joko Prasetyo', 'Fitri Rahmawati'], ['Bambang Sutrisno', 'Endang Susanti'], ['Dedi Supriadi', 'Maya Kusuma'],
    ['Rudi Hartono', 'Lilis Suryani'], ['Eko Purnomo', 'Ani Wijaya'], ['Fajar Ramadhan', 'Novi Anggraini'],
    ['Iwan Setiawan', 'Rina Marlina'], ['Yusuf Hamdani', 'Siti Aminah'], ['Tono Wibowo', 'Wati Sulastri'],
    ['Arif Budiman', 'Dian Permata'], ['Herman Syah', 'Yuni Astuti'], ['Dadang Supriatna', 'Iis Dahlia'],
    ['Wahyu Nugroho', 'Putri Ayu'], ['Sugeng Hartono', 'Tri Wahyuni'], ['Nanang Kosim', 'Euis Komariah'],
    ['Ujang Suryana', 'Neneng Hasanah'], ['Asep Hidayat', 'Cucu Nurhayati'], ['Maman Abdurahman', 'Titin Suprihatin'],
    ['Cecep Suparman', 'Kokom Komariah'], ['Entis Sutisna', 'Ai Siti'], ['Dede Kurniawan', 'Rosi Rosita'],
    ['Ahmad Fauzi', 'Nur Hidayah'], ['Rahmat Hidayat', 'Salsa Nabila']
  ];
  const childNames = ['Raka', 'Nadia', 'Fikri', 'Intan', 'Bagas', 'Alya', 'Galih', 'Sinta', 'Rizky', 'Tiara', 'Dimas', 'Citra'];
  const jobs = ['Petani', 'Buruh Pabrik', 'Pedagang', 'Guru', 'Sopir', 'Wiraswasta', 'Karyawan Swasta', 'Ibu Rumah Tangga', 'Pensiunan', 'Nelayan'];
  const dusun = ['Krajan', 'Sukamaju', 'Cikadu', 'Babakan'];
  const petugas = ['petugas01', 'petugas02', 'petugas03'];
  const baseLat = -6.2383, baseLng = 107.0000; // titik contoh sekitar Bekasi

  return heads.map((pair, i) => {
    const rt = String((i % 4) + 1).padStart(2, '0');
    const rw = String((i % 2) + 1).padStart(2, '0');
    const headAge = 34 + ((i * 7) % 42); // 34–75
    const wifeAge = Math.max(24, headAge - 3);
    const dob = (age, month, day) => (new Date().getFullYear() - age) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    const members = [
      { id: uid() + 'a', name: pair[0], relation: 'Kepala Keluarga', dob: dob(headAge, (i % 12) + 1, (i % 27) + 1), gender: 'Laki-laki', education: EDUCATIONS[1 + (i % 5)], job: jobs[i % jobs.length], vulnerable: headAge >= 60 ? ['Lansia'] : [] },
      { id: uid() + 'b', name: pair[1], relation: 'Istri', dob: dob(wifeAge, ((i + 3) % 12) + 1, ((i + 5) % 27) + 1), gender: 'Perempuan', education: EDUCATIONS[1 + ((i + 2) % 5)], job: jobs[(i + 4) % jobs.length], vulnerable: i === 8 ? ['Ibu Hamil'] : (wifeAge >= 60 ? ['Lansia'] : []) }
    ];
    const kids = i % 3; // 0–2 anak
    for (let k = 0; k < kids; k++) {
      const kidAge = [3, 9, 15][(i + k) % 3];
      members.push({
        id: uid() + 'k' + k,
        name: childNames[(i + k) % childNames.length] + ' ' + pair[0].split(' ').pop(),
        relation: 'Anak', dob: dob(kidAge, ((i + k * 4) % 12) + 1, ((i + k * 6) % 27) + 1),
        gender: (i + k) % 2 ? 'Perempuan' : 'Laki-laki',
        education: kidAge < 6 ? 'Tidak/Belum Sekolah' : (kidAge < 13 ? 'SD' : 'SMP'),
        job: 'Pelajar', vulnerable: kidAge < 5 ? ['Balita'] : []
      });
    }
    if (i === 4) members[0].vulnerable = Array.from(new Set(members[0].vulnerable.concat('Disabilitas')));
    const status = i < 19 ? 'approved' : (i < 24 ? 'waiting' : 'rejected');
    return {
      id: 'kk-demo-' + (i + 1),
      kk: '321601' + String(1000000000 + i * 137).slice(0, 10),
      nik: '321601' + String(2000000000 + i * 251).slice(0, 10),
      head: pair[0],
      rt, rw, dusun: dusun[i % dusun.length],
      address: 'Jl. ' + dusun[i % dusun.length] + ' No. ' + (i + 3),
      status,
      createdBy: petugas[i % 3],
      createdAt: new Date(Date.now() - (26 - i) * 86400000).toISOString(),
      verifiedBy: status === 'waiting' ? '' : 'admin',
      house: {
        condition: ['Permanen', 'Semi Permanen', 'Permanen', 'Tidak Layak Huni'][i % 4],
        electricity: i % 5 === 4 ? 'Non-PLN' : 'PLN',
        water: ['Sumur Bor', 'PDAM', 'Sumur Gali'][i % 3],
        toilet: i % 6 === 5 ? 'Bersama/Umum' : 'Milik Sendiri',
        lat: +(baseLat + ((i % 6) - 2.5) * 0.0016 + (i % 3) * 0.0004).toFixed(6),
        lng: +(baseLng + (Math.floor(i / 6) - 2) * 0.0018 + (i % 4) * 0.0003).toFixed(6)
      },
      members
    };
  });
}

function loadData() {
  try {
    const raw = localStorage.getItem(LS_DATA);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) { /* data rusak -> seed ulang */ }
  const seeded = seedData();
  localStorage.setItem(LS_DATA, JSON.stringify(seeded));
  return seeded;
}

function saveData() {
  localStorage.setItem(LS_DATA, JSON.stringify(state.households));
}

/* ---------------- sesi & hak akses ---------------- */
function loadSession() {
  const username = localStorage.getItem(LS_SESSION);
  state.user = USERS.find((u) => u.username === username) || null;
}
function login(username, password) {
  const u = USERS.find((x) => x.username === username.trim().toLowerCase() && x.password === password);
  if (!u) return false;
  state.user = u;
  localStorage.setItem(LS_SESSION, u.username);
  state.page = 'dashboard';
  return true;
}
function logout() {
  state.user = null;
  localStorage.removeItem(LS_SESSION);
  render();
}
const isPetugas = () => state.user && state.user.role === 'petugas';
const isAdmin = () => state.user && state.user.role === 'admin';
const isKades = () => state.user && state.user.role === 'kades';
const canCreate = () => isPetugas() || isAdmin();
const canExport = () => isAdmin() || isKades();
const canVerify = () => isAdmin();
function canEdit(h) {
  if (isAdmin()) return true;
  return isPetugas() && h.status === 'waiting' && h.createdBy === state.user.username;
}
const canDelete = canEdit;

/* ---------------- render: login ---------------- */
function renderLogin(errorMsg) {
  $('#app').innerHTML = `
  <div class="login-wrap">
    <div class="login-card">
      <div class="brand">
        <img src="icons/icon-192.png" alt="Logo SensusKu">
        <div><h1>SensusKu</h1><p>Pendataan warga desa/kelurahan</p></div>
      </div>
      <h2>Masuk ke akun petugas</h2>
      ${errorMsg ? `<div class="error-box">${esc(errorMsg)}</div>` : ''}
      <form id="loginForm">
        <div class="field"><label for="username">Nama pengguna</label>
          <input id="username" name="username" autocomplete="username" placeholder="mis. petugas01" required></div>
        <div class="field"><label for="password">Kata sandi</label>
          <input id="password" name="password" type="password" autocomplete="current-password" placeholder="Kata sandi" required></div>
        <button class="btn block" type="submit">Masuk</button>
      </form>
      <div class="demo-accounts">
        <strong>🔑 Akun demo (ketuk nama pengguna untuk mengisi otomatis)</strong>
        <table>
          ${USERS.map((u) => `<tr><td><button type="button" class="fill" data-fill="${u.username}|${u.password}">${u.username}</button></td>
            <td>${esc(u.roleLabel)}</td><td><code>${u.password}</code></td></tr>`).join('')}
        </table>
      </div>
      <p class="login-note">Data demo fiktif, tersimpan hanya di perangkat ini.<br>Bukan sensus resmi BPS.</p>
    </div>
  </div>`;
  $$('[data-fill]').forEach((b) => b.addEventListener('click', () => {
    const [u, p] = b.dataset.fill.split('|');
    $('#username').value = u;
    $('#password').value = p;
  }));
  $('#loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (login($('#username').value, $('#password').value)) render();
    else renderLogin('Nama pengguna atau kata sandi salah. Coba akun demo di bawah.');
  });
}

/* ---------------- render: kerangka aplikasi ---------------- */
function navItems() {
  const items = [{ page: 'dashboard', icon: '📊', label: 'Dashboard' }];
  if (!isKades()) {
    items.push({ page: 'households', icon: '👨‍👩‍👧', label: 'Data KK' });
    items.push({ page: 'map', icon: '🗺️', label: 'Peta Rumah' });
  }
  items.push({ page: 'settings', icon: '⚙️', label: 'Lainnya' });
  return items;
}

function render() {
  if (!state.user) return renderLogin();
  if (isKades() && (state.page === 'households' || state.page === 'map')) state.page = 'dashboard';
  const online = navigator.onLine;
  $('#app').innerHTML = `
  <header class="topbar"><div class="topbar-inner">
    <img src="icons/icon-192.png" alt="">
    <div class="titles"><h1>SensusKu</h1><div class="sub">${esc(state.user.roleLabel)} · Desa/Kelurahan Contoh</div></div>
    <span class="net-dot ${online ? '' : 'off'}" id="netDot"><i></i>${online ? 'Online' : 'Offline'}</span>
    <div class="user-chip">
      <div class="who"><b>${esc(state.user.name)}</b>${esc(state.user.username)}</div>
      <button class="logout-btn" id="logoutBtn" type="button">Keluar</button>
    </div>
  </div></header>
  <main class="main" id="main"></main>
  <nav class="bottom-nav">
    ${navItems().map((n) => `<button type="button" data-page="${n.page}" class="${state.page === n.page ? 'active' : ''}">
      <span class="ic">${n.icon}</span>${n.label}</button>`).join('')}
  </nav>`;
  $('#logoutBtn').addEventListener('click', logout);
  $$('.bottom-nav button').forEach((b) => b.addEventListener('click', () => { state.page = b.dataset.page; render(); }));
  if (state.page === 'dashboard') renderDashboard();
  else if (state.page === 'households') renderHouseholds();
  else if (state.page === 'map') renderMap();
  else renderSettings();
}

/* ---------------- dashboard ---------------- */
function approvedHouseholds() { return state.households.filter((h) => h.status === 'approved'); }

function barRows(entries, amber) {
  const max = Math.max(1, ...entries.map((e) => e[1]));
  return `<div class="bars">${entries.map(([name, val]) => `
    <div class="bar-row"><span class="name" title="${esc(name)}">${esc(name)}</span>
      <div class="bar-track"><div class="bar-fill ${amber ? 'amber' : ''}" style="width:${Math.round(val / max * 100)}%"></div></div>
      <span class="val">${val}</span></div>`).join('')}</div>`;
}

function renderDashboard() {
  const approved = approvedHouseholds();
  const members = approved.flatMap((h) => h.members);
  const male = members.filter((m) => m.gender === 'Laki-laki').length;
  const female = members.length - male;
  const vulnerableCount = members.filter((m) => (m.vulnerable || []).length).length;
  const waiting = state.households.filter((h) => h.status === 'waiting').length;
  const rejected = state.households.filter((h) => h.status === 'rejected').length;

  const ageGroups = [['0–4 th', 0], ['5–14 th', 0], ['15–24 th', 0], ['25–44 th', 0], ['45–59 th', 0], ['60+ th', 0]];
  members.forEach((m) => {
    const a = ageFromDob(m.dob);
    if (a == null) return;
    const idx = a < 5 ? 0 : a < 15 ? 1 : a < 25 ? 2 : a < 45 ? 3 : a < 60 ? 4 : 5;
    ageGroups[idx][1]++;
  });

  const byRtRw = {};
  approved.forEach((h) => { const k = 'RT ' + h.rt + ' / RW ' + h.rw; byRtRw[k] = (byRtRw[k] || 0) + h.members.length; });
  const rtEntries = Object.entries(byRtRw).sort((a, b) => a[0].localeCompare(b[0]));

  const byEdu = {};
  members.forEach((m) => { byEdu[m.education] = (byEdu[m.education] || 0) + 1; });
  const eduEntries = EDUCATIONS.filter((e) => byEdu[e]).map((e) => [e, byEdu[e]]);

  const vulEntries = VULNERABLE.map((v) => [v, members.filter((m) => (m.vulnerable || []).includes(v)).length]);

  $('#main').innerHTML = `
  <div class="page-head"><h2>Dashboard Penduduk</h2>
    <p class="hint">Statistik dari data berstatus <b>disetujui</b>. Selamat datang, ${esc(state.user.name)}.</p></div>
  <div class="demo-banner">📌 <b>Data demo fiktif</b> untuk portofolio — bukan data warga asli dan bukan sensus resmi BPS.</div>
  <div class="stat-grid">
    <div class="stat"><div class="num">${members.length}</div><div class="lbl">Total Penduduk</div></div>
    <div class="stat"><div class="num">${approved.length}</div><div class="lbl">Kepala Keluarga (KK)</div></div>
    <div class="stat amber"><div class="num">${male} / ${female}</div><div class="lbl">Laki-laki / Perempuan</div></div>
    <div class="stat red"><div class="num">${vulnerableCount}</div><div class="lbl">Warga Rentan</div></div>
  </div>
  <div class="card"><h3>Status Verifikasi Data</h3><div class="queue-note">
    <span class="pill approved">✅ Disetujui: ${approved.length} KK</span>
    <span class="pill waiting">⏳ Menunggu: ${waiting} KK</span>
    <span class="pill rejected">✖ Ditolak: ${rejected} KK</span>
    ${isAdmin() && waiting ? '<span class="pill gray">Ada data menunggu verifikasi Anda di menu Data KK.</span>' : ''}
  </div></div>
  <div class="two-col">
    <div class="card"><h3>Kelompok Usia</h3>${barRows(ageGroups)}</div>
    <div class="card"><h3>Penduduk per RT/RW</h3>${barRows(rtEntries)}</div>
    <div class="card"><h3>Tingkat Pendidikan</h3>${barRows(eduEntries)}</div>
    <div class="card"><h3>Warga Rentan</h3>${barRows(vulEntries, true)}</div>
  </div>
  ${canExport() ? `<div class="card"><h3>Unduh Laporan</h3>
    <p style="color:var(--muted);margin:0 0 12px;font-size:.9rem">Export seluruh data KK &amp; anggota ke CSV (terbuka rapi di Excel). No. KK/NIK tersamar.</p>
    <button class="btn" id="exportBtn" type="button">⬇ Export CSV</button></div>` : ''}`;
  const eb = $('#exportBtn');
  if (eb) eb.addEventListener('click', exportCsv);
}

/* ---------------- daftar KK ---------------- */
function filteredHouseholds() {
  const q = state.search.trim().toLowerCase();
  return state.households.filter((h) => {
    if (state.filterRt && h.rt !== state.filterRt) return false;
    if (state.filterRw && h.rw !== state.filterRw) return false;
    if (state.filterStatus && h.status !== state.filterStatus) return false;
    if (!q) return true;
    return h.head.toLowerCase().includes(q) || h.dusun.toLowerCase().includes(q) ||
      h.address.toLowerCase().includes(q) || onlyDigits(h.kk).includes(onlyDigits(q)) ||
      h.members.some((m) => m.name.toLowerCase().includes(q));
  }).sort((a, b) => a.head.localeCompare(b.head));
}

function statusPill(status) {
  const icon = status === 'approved' ? '✅' : status === 'waiting' ? '⏳' : '✖';
  return `<span class="pill ${status}">${icon} ${STATUS_LABEL[status]}</span>`;
}

function renderHouseholds() {
  const rts = Array.from(new Set(state.households.map((h) => h.rt))).sort();
  const rws = Array.from(new Set(state.households.map((h) => h.rw))).sort();
  const list = filteredHouseholds();
  $('#main').innerHTML = `
  <div class="page-head"><h2>Data Kartu Keluarga</h2>
    ${canCreate() ? '<button class="btn" id="addBtn" type="button">＋ Tambah KK</button>' : ''}
    <p class="hint">${isPetugas() ? 'Anda dapat menambah data dan mengubah data berstatus menunggu milik Anda sendiri.' :
      'Anda dapat memverifikasi, mengubah, dan menghapus semua data.'} Menampilkan ${list.length} dari ${state.households.length} KK.</p></div>
  <div class="filters">
    <input id="searchInput" type="search" placeholder="🔎 Cari nama, dusun, alamat, no. KK…" value="${esc(state.search)}">
    <select id="filterRt"><option value="">Semua RT</option>${rts.map((r) => `<option ${state.filterRt === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
    <select id="filterRw"><option value="">Semua RW</option>${rws.map((r) => `<option ${state.filterRw === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
    <select id="filterStatus"><option value="">Semua status</option>
      ${Object.entries(STATUS_LABEL).map(([v, l]) => `<option value="${v}" ${state.filterStatus === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
  </div>
  <div class="kk-list">
    ${list.length ? list.map((h) => `
    <button type="button" class="kk-card" data-open="${h.id}">
      <div class="kk-top"><h3>${esc(h.head)}</h3>${statusPill(h.status)}</div>
      <div class="kk-meta">
        <span>No. KK <b>${maskNumber(h.kk)}</b></span>
        <span>RT ${esc(h.rt)} / RW ${esc(h.rw)} · ${esc(h.dusun)}</span>
        <span><b>${h.members.length}</b> anggota</span>
        <span>Diinput: <b>${esc(userLabel(h.createdBy))}</b></span>
      </div>
    </button>`).join('') : '<div class="empty">Tidak ada data yang cocok dengan pencarian/filter.</div>'}
  </div>`;
  const add = $('#addBtn');
  if (add) add.addEventListener('click', () => openHouseholdForm(null));
  $('#searchInput').addEventListener('input', (e) => {
    state.search = e.target.value;
    const pos = e.target.selectionStart;
    renderHouseholds();
    const input = $('#searchInput');
    input.focus(); input.setSelectionRange(pos, pos);
  });
  $('#filterRt').addEventListener('change', (e) => { state.filterRt = e.target.value; renderHouseholds(); });
  $('#filterRw').addEventListener('change', (e) => { state.filterRw = e.target.value; renderHouseholds(); });
  $('#filterStatus').addEventListener('change', (e) => { state.filterStatus = e.target.value; renderHouseholds(); });
  $$('[data-open]').forEach((c) => c.addEventListener('click', () => openDetail(c.dataset.open)));
}

/* ---------------- modal ---------------- */
function openModal(html) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.id = 'modalBack';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  document.body.appendChild(back);
  return back;
}
function closeModal() { const m = $('#modalBack'); if (m) m.remove(); }

function openDetail(id) {
  const h = state.households.find((x) => x.id === id);
  if (!h) return;
  const house = h.house || {};
  openModal(`
  <div class="modal-head"><h2>${esc(h.head)}</h2>${statusPill(h.status)}
    <button class="close-btn" type="button" data-close aria-label="Tutup">✕</button></div>
  <table class="detail-table">
    <tr><td>No. KK</td><td>${maskNumber(h.kk)}</td></tr>
    <tr><td>NIK Kepala Keluarga</td><td>${maskNumber(h.nik)}</td></tr>
    <tr><td>Alamat</td><td>${esc(h.address)}, Dusun ${esc(h.dusun)}, RT ${esc(h.rt)} / RW ${esc(h.rw)}</td></tr>
    <tr><td>Diinput oleh</td><td>${esc(userLabel(h.createdBy))} · ${fmtDate(h.createdAt)}</td></tr>
    ${h.verifiedBy ? `<tr><td>Diverifikasi oleh</td><td>${esc(userLabel(h.verifiedBy))}</td></tr>` : ''}
    <tr><td>Kondisi rumah</td><td>${esc(house.condition || '-')}</td></tr>
    <tr><td>Listrik / Air / Jamban</td><td>${esc(house.electricity || '-')} / ${esc(house.water || '-')} / ${esc(house.toilet || '-')}</td></tr>
    <tr><td>Koordinat rumah</td><td>${house.lat != null ? house.lat + ', ' + house.lng : '-'}</td></tr>
  </table>
  ${googleMapsBlock(house.lat, house.lng)}
  <h3 style="margin-bottom:10px">Anggota Keluarga (${h.members.length})</h3>
  ${h.members.map((m) => {
    const age = ageFromDob(m.dob);
    return `<div class="member-item"><b>${esc(m.name)}</b>
      <span>${esc(m.relation)} · ${esc(m.gender)}${age != null ? ' · ' + age + ' th' : ''} · ${esc(m.education)} · ${esc(m.job || '-')}</span>
      ${(m.vulnerable || []).length ? `<div style="margin-top:5px">${m.vulnerable.map((v) => `<span class="pill waiting">${esc(v)}</span>`).join(' ')}</div>` : ''}
    </div>`;
  }).join('')}
  <div class="actions">
    ${canVerify() && h.status !== 'approved' ? `<button class="btn" type="button" data-verify="approved">✅ Setujui</button>` : ''}
    ${canVerify() && h.status !== 'rejected' ? `<button class="btn warn" type="button" data-verify="rejected">✖ Tolak</button>` : ''}
    ${canEdit(h) ? `<button class="btn ghost" type="button" data-edit>✏️ Ubah</button>` : ''}
    ${canDelete(h) ? `<button class="btn danger" type="button" data-delete>🗑 Hapus</button>` : ''}
  </div>
  ${isPetugas() && !canEdit(h) ? '<p style="color:var(--muted);font-size:.85rem;margin-top:12px">Data ini hanya bisa diubah petugas penginput selama statusnya menunggu, atau oleh admin.</p>' : ''}`);
  $('[data-close]').addEventListener('click', closeModal);
  $$('[data-verify]').forEach((b) => b.addEventListener('click', () => {
    h.status = b.dataset.verify;
    h.verifiedBy = state.user.username;
    saveData(); closeModal(); render();
    toast('Data ' + h.head + ' ' + STATUS_LABEL[h.status].toLowerCase() + '.');
  }));
  const editBtn = $('[data-edit]');
  if (editBtn) editBtn.addEventListener('click', () => openHouseholdForm(h));
  const delBtn = $('[data-delete]');
  if (delBtn) delBtn.addEventListener('click', () => {
    if (!confirm('Hapus data KK ' + h.head + '? Tindakan ini tidak bisa dibatalkan.')) return;
    state.households = state.households.filter((x) => x.id !== h.id);
    saveData(); closeModal(); render();
    toast('Data KK ' + h.head + ' dihapus.');
  });
}

/* ---------------- form KK ---------------- */
function memberFields(m, idx) {
  m = m || { name: '', relation: idx === 0 ? 'Kepala Keluarga' : 'Anak', dob: '', gender: 'Laki-laki', education: 'SD', job: '', vulnerable: [] };
  return `<div class="member-box" data-member>
    <div class="member-head"><b>Anggota ${idx + 1}</b>
      <button type="button" class="btn small danger" data-remove-member>Hapus</button></div>
    <div class="form-grid">
      <div class="field full"><label>Nama lengkap</label><input name="m_name" value="${esc(m.name)}" required></div>
      <div class="field"><label>Hubungan keluarga</label><select name="m_relation">
        ${RELATIONS.map((r) => `<option ${m.relation === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="field"><label>Tanggal lahir</label><input name="m_dob" type="date" value="${esc(m.dob)}" required></div>
      <div class="field"><label>Jenis kelamin</label><select name="m_gender">
        ${['Laki-laki', 'Perempuan'].map((g) => `<option ${m.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
      <div class="field"><label>Pendidikan terakhir</label><select name="m_education">
        ${EDUCATIONS.map((e) => `<option ${m.education === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
      <div class="field full"><label>Pekerjaan</label><input name="m_job" value="${esc(m.job)}" placeholder="mis. Petani, Guru, Pelajar"></div>
    </div>
    <label style="font-size:.85rem;font-weight:600">Penanda rentan (bila ada)</label>
    <div class="checks">${VULNERABLE.map((v) => `<label><input type="checkbox" name="m_vuln" value="${v}" ${(m.vulnerable || []).includes(v) ? 'checked' : ''}> ${v}</label>`).join('')}</div>
  </div>`;
}

function openHouseholdForm(existing) {
  const h = existing || { kk: '', nik: '', head: '', rt: '01', rw: '01', dusun: '', address: '',
    house: { condition: 'Permanen', electricity: 'PLN', water: 'Sumur Bor', toilet: 'Milik Sendiri', lat: '', lng: '' },
    members: [null] };
  const house = h.house || {};
  const modal = openModal(`
  <div class="modal-head"><h2>${existing ? 'Ubah Data KK' : 'Tambah Data KK'}</h2>
    <button class="close-btn" type="button" data-close aria-label="Tutup">✕</button></div>
  <div id="formError"></div>
  <form id="kkForm">
    <fieldset><legend>Kartu Keluarga</legend>
      <div class="form-grid">
        <div class="field full"><label>Nama kepala keluarga</label><input name="head" value="${esc(h.head)}" required></div>
        <div class="field"><label>No. KK (16 digit)</label><input name="kk" inputmode="numeric" value="${esc(h.kk)}" placeholder="3216…" required></div>
        <div class="field"><label>NIK kepala keluarga (16 digit)</label><input name="nik" inputmode="numeric" value="${esc(h.nik)}" placeholder="3216…" required></div>
        <div class="field"><label>RT</label><input name="rt" value="${esc(h.rt)}" required></div>
        <div class="field"><label>RW</label><input name="rw" value="${esc(h.rw)}" required></div>
        <div class="field"><label>Dusun/Kampung</label><input name="dusun" value="${esc(h.dusun)}" required></div>
        <div class="field"><label>Alamat</label><input name="address" value="${esc(h.address)}" required></div>
      </div>
      <p style="color:var(--muted);font-size:.82rem;margin:0">No. KK/NIK selalu ditampilkan tersamar. Jangan isi data warga asli pada demo ini.</p>
    </fieldset>
    <fieldset><legend>Data Rumah</legend>
      <div class="form-grid">
        <div class="field"><label>Kondisi rumah</label><select name="condition">
          ${['Permanen', 'Semi Permanen', 'Tidak Layak Huni'].map((v) => `<option ${house.condition === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>Listrik</label><select name="electricity">
          ${['PLN', 'Non-PLN', 'Tidak Ada'].map((v) => `<option ${house.electricity === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>Sumber air</label><select name="water">
          ${['PDAM', 'Sumur Bor', 'Sumur Gali', 'Sungai/Hujan'].map((v) => `<option ${house.water === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>Jamban</label><select name="toilet">
          ${['Milik Sendiri', 'Bersama/Umum', 'Tidak Ada'].map((v) => `<option ${house.toilet === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>Latitude</label><input name="lat" inputmode="decimal" value="${house.lat == null ? '' : house.lat}" placeholder="-6.238300"></div>
        <div class="field"><label>Longitude</label><input name="lng" inputmode="decimal" value="${house.lng == null ? '' : house.lng}" placeholder="107.000000"></div>
        <div class="field full"><label>Tempel tautan / koordinat Google Maps</label>
          <input id="gmapsInput" type="text" placeholder="mis. https://www.google.com/maps/@-6.2383,107.0000,17z atau -6.2383, 107.0000">
          <p class="field-hint">Koordinat terbaca otomatis dari tautan Google Maps. Untuk tautan pendek
          <b>maps.app.goo.gl</b>: buka tautannya di Google Maps, tekan lama titik rumah sampai koordinat tampil, lalu salin koordinatnya ke sini.</p>
          <div id="gmapsStatus" class="gmaps-status" role="status"></div>
        </div>
      </div>
      <div class="gmaps-actions">
        <button type="button" class="btn small ghost" id="gpsBtn">📍 Ambil Lokasi GPS</button>
        <a class="btn small ghost" href="https://www.google.com/maps" target="_blank" rel="noopener">🗺️ Pilih di Google Maps</a>
        <button type="button" class="btn small ghost" id="gmapsApplyBtn">Terapkan Tautan</button>
      </div>
      <div id="gmapsPreview">${googleMapsBlock(house.lat, house.lng)}</div>
    </fieldset>
    <fieldset><legend>Anggota Keluarga</legend>
      <div id="membersWrap">${h.members.map((m, i) => memberFields(m, i)).join('')}</div>
      <button type="button" class="btn small ghost" id="addMemberBtn">＋ Tambah anggota</button>
    </fieldset>
    <div class="actions">
      <button type="button" class="btn ghost" data-close>Batal</button>
      <button type="submit" class="btn">${existing ? 'Simpan Perubahan' : 'Simpan Data KK'}</button>
    </div>
    ${!existing && isPetugas() ? '<p style="color:var(--muted);font-size:.85rem;margin-top:10px">Data baru masuk berstatus <b>menunggu</b> verifikasi admin, tercatat atas nama ' + esc(state.user.username) + '.</p>' : ''}
  </form>`);

  $$('[data-close]', modal).forEach((b) => b.addEventListener('click', closeModal));
  const wrap = $('#membersWrap', modal);
  const bindRemove = () => $$('[data-remove-member]', wrap).forEach((b) => {
    b.onclick = () => {
      if ($$('[data-member]', wrap).length <= 1) return toast('Minimal satu anggota keluarga.');
      b.closest('[data-member]').remove();
      $$('[data-member] .member-head b', wrap).forEach((el, i) => { el.textContent = 'Anggota ' + (i + 1); });
    };
  });
  bindRemove();
  $('#addMemberBtn', modal).addEventListener('click', () => {
    wrap.insertAdjacentHTML('beforeend', memberFields(null, $$('[data-member]', wrap).length));
    bindRemove();
  });
  const latInput = $('[name=lat]', modal);
  const lngInput = $('[name=lng]', modal);
  const gmapsInput = $('#gmapsInput', modal);
  const gmapsStatus = $('#gmapsStatus', modal);
  const updateGmapsPreview = () => {
    $('#gmapsPreview', modal).innerHTML = googleMapsBlock(latInput.value, lngInput.value);
  };
  const applyGmapsInput = (showError) => {
    const value = gmapsInput.value.trim();
    if (!value) { gmapsStatus.textContent = ''; gmapsStatus.className = 'gmaps-status'; return; }
    const parsed = parseGoogleMapsInput(value);
    if (parsed && parsed.shortLink) {
      gmapsStatus.className = 'gmaps-status warn';
      gmapsStatus.textContent = 'Tautan pendek maps.app.goo.gl tidak bisa dibaca langsung. Buka tautan itu di Google Maps, tekan lama titik rumah sampai koordinat tampil, lalu salin koordinatnya (mis. -6.238300, 107.000000) ke kolom ini.';
      return;
    }
    if (parsed) {
      latInput.value = parsed.lat.toFixed(6);
      lngInput.value = parsed.lng.toFixed(6);
      gmapsStatus.className = 'gmaps-status ok';
      gmapsStatus.textContent = '✅ Koordinat terbaca dari Google Maps: ' + latInput.value + ', ' + lngInput.value;
      updateGmapsPreview();
      return;
    }
    if (showError) {
      gmapsStatus.className = 'gmaps-status warn';
      gmapsStatus.textContent = 'Koordinat tidak ditemukan. Tempel tautan Google Maps yang memuat @lat,lng atau ?q=lat,lng, atau tulis koordinatnya langsung: -6.238300, 107.000000.';
    }
  };
  gmapsInput.addEventListener('input', () => applyGmapsInput(false));
  gmapsInput.addEventListener('change', () => applyGmapsInput(true));
  $('#gmapsApplyBtn', modal).addEventListener('click', () => applyGmapsInput(true));
  latInput.addEventListener('change', updateGmapsPreview);
  lngInput.addEventListener('change', updateGmapsPreview);
  $('#gpsBtn', modal).addEventListener('click', () => {
    if (!navigator.geolocation) return toast('Perangkat tidak mendukung GPS.');
    toast('Mengambil lokasi…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        latInput.value = pos.coords.latitude.toFixed(6);
        lngInput.value = pos.coords.longitude.toFixed(6);
        gmapsStatus.className = 'gmaps-status ok';
        gmapsStatus.textContent = '✅ Lokasi rumah terisi dari GPS perangkat.';
        updateGmapsPreview();
        toast('Lokasi rumah terisi dari GPS.');
      },
      () => toast('Gagal mengambil lokasi. Pilih titik di Google Maps atau isi koordinat manual.'),
      { timeout: 10000 }
    );
  });

  $('#kkForm', modal).addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const kk = onlyDigits(fd.get('kk'));
    const nik = onlyDigits(fd.get('nik'));
    const showError = (msg) => { $('#formError', modal).innerHTML = `<div class="error-box">${esc(msg)}</div>`; modal.querySelector('.modal').scrollTop = 0; };
    if (kk.length !== 16) return showError('No. KK harus 16 digit angka.');
    if (nik.length !== 16) return showError('NIK kepala keluarga harus 16 digit angka.');
    const duplicate = state.households.find((x) => onlyDigits(x.kk) === kk && (!existing || x.id !== existing.id));
    if (duplicate) return showError('No. KK ' + maskNumber(kk) + ' sudah terdaftar atas nama ' + duplicate.head + ' (diinput ' + duplicate.createdBy + '). Periksa lagi, jangan sampai data dobel.');

    const members = $$('[data-member]', wrap).map((box) => ({
      id: uid(),
      name: $('[name=m_name]', box).value.trim(),
      relation: $('[name=m_relation]', box).value,
      dob: $('[name=m_dob]', box).value,
      gender: $('[name=m_gender]', box).value,
      education: $('[name=m_education]', box).value,
      job: $('[name=m_job]', box).value.trim(),
      vulnerable: $$('[name=m_vuln]:checked', box).map((c) => c.value)
    }));
    const latRaw = String(fd.get('lat') || '').trim();
    const lngRaw = String(fd.get('lng') || '').trim();

    const record = {
      id: existing ? existing.id : uid(),
      kk, nik,
      head: String(fd.get('head')).trim(),
      rt: String(fd.get('rt')).trim().padStart(2, '0'),
      rw: String(fd.get('rw')).trim().padStart(2, '0'),
      dusun: String(fd.get('dusun')).trim(),
      address: String(fd.get('address')).trim(),
      status: existing ? existing.status : (isAdmin() ? 'approved' : 'waiting'),
      createdBy: existing ? existing.createdBy : state.user.username,
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
      verifiedBy: existing ? (existing.verifiedBy || '') : (isAdmin() ? 'admin' : ''),
      house: {
        condition: fd.get('condition'), electricity: fd.get('electricity'),
        water: fd.get('water'), toilet: fd.get('toilet'),
        lat: latRaw === '' ? null : parseFloat(latRaw),
        lng: lngRaw === '' ? null : parseFloat(lngRaw)
      },
      members
    };
    if (existing) {
      const idx = state.households.findIndex((x) => x.id === existing.id);
      state.households[idx] = record;
    } else {
      state.households.unshift(record);
    }
    saveData(); closeModal(); render();
    toast(existing ? 'Perubahan tersimpan.' : 'Data KK ' + record.head + ' tersimpan (' + STATUS_LABEL[record.status].toLowerCase() + ').');
  });
}

/* ---------------- peta rumah (skematik offline) ---------------- */
function renderMap() {
  const withCoords = state.households.filter((h) => h.house && h.house.lat != null && h.house.lng != null);
  const selected = withCoords.find((h) => h.id === state.selectedMapId);
  $('#main').innerHTML = `
  <div class="page-head"><h2>Peta Rumah Warga</h2>
    <p class="hint">Peta skematik dari koordinat rumah — tetap tampil offline. Ketuk pin atau pilih rumah di daftar untuk melihat titiknya di Google Maps (pratinjau Google Maps butuh internet). ${withCoords.length} rumah bertitik lokasi.</p></div>
  <div class="map-wrap">
    <canvas id="mapCanvas" width="1000" height="620" aria-label="Peta skematik rumah warga"></canvas>
    <div class="map-legend">
      <span><i class="dot approved"></i> Disetujui</span>
      <span><i class="dot waiting"></i> Menunggu</span>
      <span><i class="dot rejected"></i> Ditolak</span>
      <span>— jalan desa (skema)</span>
    </div>
  </div>
  <div id="mapDetail">${selected ? mapDetailHtml(selected) : '<div class="empty">Ketuk salah satu pin rumah pada peta untuk melihat ringkasannya dan titiknya di Google Maps.</div>'}</div>
  ${withCoords.length ? `<div class="card"><h3>Rumah di Google Maps</h3>
    <div class="map-house-list">
    ${withCoords.map((h) => `<div class="map-house-row ${h.id === state.selectedMapId ? 'selected' : ''}">
      <button type="button" class="map-house-pick" data-map-pick="${h.id}">
        <b>${esc(h.head)}</b><span>RT ${esc(h.rt)} / RW ${esc(h.rw)} · ${esc(h.dusun)}</span>
      </button>
      <a class="btn small ghost" href="${gmapsOpenUrl(h.house.lat, h.house.lng)}" target="_blank" rel="noopener">🗺️ Buka di Google Maps</a>
    </div>`).join('')}
    </div></div>` : ''}`;

  const canvas = $('#mapCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height, PAD = 56;
  // latar + grid
  ctx.fillStyle = '#e8f3ec'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(11,93,78,.12)'; ctx.lineWidth = 1;
  for (let x = PAD; x < W; x += 62) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = PAD; y < H; y += 62) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  // sungai & jalan skematik
  ctx.strokeStyle = 'rgba(74,144,217,.55)'; ctx.lineWidth = 16; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-20, H * 0.82); ctx.bezierCurveTo(W * 0.3, H * 0.66, W * 0.62, H * 0.98, W + 20, H * 0.74); ctx.stroke();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 20;
  ctx.beginPath(); ctx.moveTo(-20, H * 0.46); ctx.bezierCurveTo(W * 0.35, H * 0.38, W * 0.6, H * 0.56, W + 20, H * 0.42); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W * 0.48, -20); ctx.bezierCurveTo(W * 0.44, H * 0.35, W * 0.55, H * 0.65, W * 0.5, H + 20); ctx.stroke();
  ctx.strokeStyle = 'rgba(232,161,58,.9)'; ctx.lineWidth = 2.5; ctx.setLineDash([14, 12]);
  ctx.beginPath(); ctx.moveTo(-20, H * 0.46); ctx.bezierCurveTo(W * 0.35, H * 0.38, W * 0.6, H * 0.56, W + 20, H * 0.42); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(11,93,78,.65)'; ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillText('Ds. Contoh', 24, 38);
  ctx.font = '600 16px system-ui, sans-serif'; ctx.fillStyle = 'rgba(74,120,180,.9)';
  ctx.fillText('Sungai', W * 0.72, H * 0.93);
  // kompas
  ctx.fillStyle = '#0b5d4e'; ctx.beginPath(); ctx.arc(W - 46, 46, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '800 19px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('U', W - 46, 41);
  ctx.beginPath(); ctx.moveTo(W - 46, 48); ctx.lineTo(W - 52, 62); ctx.lineTo(W - 40, 62); ctx.closePath(); ctx.fill();
  ctx.textAlign = 'left';

  if (!withCoords.length) {
    ctx.fillStyle = '#5d6f67'; ctx.font = '600 22px system-ui, sans-serif';
    ctx.fillText('Belum ada rumah dengan koordinat.', PAD, H / 2);
    return;
  }
  const lats = withCoords.map((h) => h.house.lat), lngs = withCoords.map((h) => h.house.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const spanLat = (maxLat - minLat) || 0.001, spanLng = (maxLng - minLng) || 0.001;
  const points = withCoords.map((h) => ({
    h,
    x: PAD + (h.house.lng - minLng) / spanLng * (W - PAD * 2),
    y: H - PAD - (h.house.lat - minLat) / spanLat * (H - PAD * 2)
  }));
  const colors = { approved: '#0e7a64', waiting: '#e8a13a', rejected: '#c0392b' };
  points.forEach(({ h, x, y }) => {
    const isSel = h.id === state.selectedMapId;
    ctx.beginPath(); ctx.arc(x, y, isSel ? 17 : 12, 0, Math.PI * 2);
    ctx.fillStyle = colors[h.status]; ctx.fill();
    ctx.lineWidth = isSel ? 5 : 3.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '800 ' + (isSel ? 17 : 13) + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⌂', x, y + (isSel ? 6 : 5));
    ctx.textAlign = 'left';
  });

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * W;
    const y = (e.clientY - rect.top) / rect.height * H;
    let best = null, bestDist = 42;
    points.forEach((p) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) { bestDist = d; best = p.h; }
    });
    if (best) { state.selectedMapId = best.id; renderMap(); }
  });
  bindMapDetail();
}

function mapDetailHtml(h) {
  return `<div class="card"><div class="kk-top"><h3>${esc(h.head)}</h3>${statusPill(h.status)}</div>
    <div class="kk-meta">
      <span>No. KK <b>${maskNumber(h.kk)}</b></span>
      <span>${esc(h.address)}, ${esc(h.dusun)}, RT ${esc(h.rt)} / RW ${esc(h.rw)}</span>
      <span><b>${h.members.length}</b> anggota</span>
      <span>Rumah: <b>${esc(h.house.condition)}</b></span>
      <span>Diinput: <b>${esc(userLabel(h.createdBy))}</b></span>
    </div>
    ${googleMapsBlock(h.house.lat, h.house.lng)}
    <div class="actions"><button class="btn ghost" type="button" data-map-open="${h.id}">Lihat Detail KK</button></div></div>`;
}
function bindMapDetail() {
  const b = $('[data-map-open]');
  if (b) b.addEventListener('click', () => openDetail(b.dataset.mapOpen));
  $$('[data-map-pick]').forEach((btn) => btn.addEventListener('click', () => {
    state.selectedMapId = btn.dataset.mapPick;
    renderMap();
    const detail = $('#mapDetail');
    if (detail) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}

/* ---------------- export CSV ---------------- */
function exportCsv() {
  if (!canExport()) return toast('Export hanya untuk admin dan kepala desa/lurah.');
  const header = ['No KK (tersamar)', 'Kepala Keluarga', 'RT', 'RW', 'Dusun', 'Alamat', 'Status', 'Diinput Oleh',
    'Nama Anggota', 'Hubungan', 'Tanggal Lahir', 'Usia', 'Jenis Kelamin', 'Pendidikan', 'Pekerjaan', 'Penanda Rentan',
    'Kondisi Rumah', 'Listrik', 'Air', 'Jamban', 'Latitude', 'Longitude'];
  const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const rows = [header.map(cell).join(';')];
  state.households.forEach((h) => {
    h.members.forEach((m) => {
      rows.push([maskNumber(h.kk), h.head, h.rt, h.rw, h.dusun, h.address, STATUS_LABEL[h.status], h.createdBy,
        m.name, m.relation, m.dob, ageFromDob(m.dob), m.gender, m.education, m.job, (m.vulnerable || []).join(', '),
        h.house.condition, h.house.electricity, h.house.water, h.house.toilet, h.house.lat, h.house.lng].map(cell).join(';'));
    });
  });
  const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sensusku-data-warga.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('CSV terunduh. Buka dengan Excel untuk melihatnya.');
}

/* ---------------- halaman lainnya / pengaturan ---------------- */
function renderSettings() {
  const online = navigator.onLine;
  $('#main').innerHTML = `
  <div class="page-head"><h2>Lainnya</h2><p class="hint">Masuk sebagai <b>${esc(state.user.name)}</b> (${esc(state.user.username)}) — ${esc(state.user.roleLabel)}.</p></div>
  <div class="card">
    <div class="setting-row"><div class="grow"><b>📲 Instal di HP</b>
      <p>Pasang SensusKu di layar utama agar dibuka seperti aplikasi biasa dan jalan offline.</p></div>
      <button class="btn" id="installBtn" type="button">Instal Aplikasi</button></div>
    <div class="setting-row"><div class="grow"><b>${online ? '🟢 Sedang online' : '🟠 Sedang offline'}</b>
      <p>Data tersimpan di perangkat ini, jadi pendataan tetap bisa jalan tanpa sinyal.</p></div></div>
    ${canExport() ? `<div class="setting-row"><div class="grow"><b>⬇ Export CSV</b>
      <p>Unduh data warga untuk Excel. No. KK/NIK tersamar.</p></div>
      <button class="btn ghost" id="exportBtn2" type="button">Export</button></div>` : ''}
    <div class="setting-row"><div class="grow"><b>↺ Reset data demo</b>
      <p>Kembalikan 26 KK demo fiktif seperti awal. Data yang Anda ubah/tambah akan hilang.</p></div>
      <button class="btn warn" id="resetBtn" type="button">Reset</button></div>
    <div class="setting-row"><div class="grow"><b>🚪 Keluar</b>
      <p>Selesai bertugas? Keluar dari akun ${esc(state.user.username)}.</p></div>
      <button class="btn danger" id="logoutBtn2" type="button">Keluar</button></div>
  </div>
  <div class="card"><h3>Tentang &amp; Privasi</h3>
    <p style="color:var(--muted);font-size:.9rem;margin:0">SensusKu adalah aplikasi pendataan internal desa/kelurahan untuk portofolio, bukan sensus resmi BPS.
    Seluruh data pada versi demo ini fiktif dan tersimpan hanya di localStorage perangkat ini — tidak dikirim ke server mana pun.
    Pengecualian: pratinjau Google Maps memuat peta dari Google saat online, sehingga koordinat rumah yang sedang dibuka terkirim ke Google; tanpa internet pratinjau tidak dimuat.
    No. KK/NIK selalu ditampilkan dan diexport dalam keadaan tersamar. Untuk pemakaian nyata, aplikasi harus memakai server
    dengan login terenkripsi, hashing kata sandi, dan persetujuan warga.</p></div>`;
  $('#installBtn').addEventListener('click', installApp);
  const ex = $('#exportBtn2');
  if (ex) ex.addEventListener('click', exportCsv);
  $('#resetBtn').addEventListener('click', () => {
    if (!confirm('Reset ke 26 KK demo fiktif? Perubahan Anda akan hilang.')) return;
    state.households = seedData();
    saveData(); state.selectedMapId = null; render();
    toast('Data demo dikembalikan seperti awal.');
  });
  $('#logoutBtn2').addEventListener('click', logout);
}

async function installApp() {
  if (state.deferredInstall) {
    state.deferredInstall.prompt();
    const choice = await state.deferredInstall.userChoice;
    if (choice.outcome === 'accepted') toast('SensusKu terinstal. Cek layar utama HP Anda.');
    state.deferredInstall = null;
    return;
  }
  openModal(`
  <div class="modal-head"><h2>Cara Instal di HP</h2>
    <button class="close-btn" type="button" data-close aria-label="Tutup">✕</button></div>
  <ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:9px">
    <li>Buka halaman ini di <b>Chrome Android</b> lewat alamat <b>HTTPS</b> (setelah di-deploy, mis. Vercel/Netlify).</li>
    <li>Ketuk menu <b>⋮</b> di kanan atas Chrome.</li>
    <li>Pilih <b>“Instal aplikasi”</b> atau <b>“Tambahkan ke layar utama”</b>.</li>
    <li>Konfirmasi <b>Instal/Tambah</b>. Ikon SensusKu muncul di layar utama dan bisa dibuka offline.</li>
  </ol>
  <p style="color:var(--muted);font-size:.88rem">Tombol instal otomatis hanya muncul bila browser menilai aplikasi memenuhi syarat PWA (HTTPS + manifest + service worker).
  Di iPhone Safari: tombol Bagikan → “Tambahkan ke Layar Utama”.</p>
  <div class="actions"><button class="btn" type="button" data-close>Mengerti</button></div>`);
  $$('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
}

/* ---------------- inisialisasi ---------------- */
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstall = e;
});
window.addEventListener('appinstalled', () => toast('SensusKu berhasil terinstal di HP ini.'));
function refreshNetDot() {
  const dot = $('#netDot');
  if (!dot) return;
  const online = navigator.onLine;
  dot.className = 'net-dot' + (online ? '' : ' off');
  dot.innerHTML = '<i></i>' + (online ? 'Online' : 'Offline');
  if (state.page === 'settings' && state.user) renderSettings();
}
window.addEventListener('online', refreshNetDot);
window.addEventListener('offline', refreshNetDot);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* tetap jalan tanpa SW, mis. file:// */ });
  });
}

state.households = loadData();
loadSession();
render();
