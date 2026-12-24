// Utilitas tampilan: templating aman (escape otomatis), format tanggal/angka, badge, ikon, toast, dialog.

// ---------- Templating ----------
const RAW = Symbol('raw');
export const raw = (s) => ({ [RAW]: String(s ?? '') });
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
function val(v) {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(val).join('');
  if (typeof v === 'object' && RAW in v) return v[RAW];
  return esc(v);
}
export function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => { out += s + (i < values.length ? val(values[i]) : ''); });
  return raw(out);
}
// '' / null / false aman dipasang (tidak lagi tampil sebagai teks "undefined")
export function mount(el, tpl) { el.innerHTML = val(tpl); return el; }
export const toHTML = (tpl) => val(tpl);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- Ikon (SVG garis) ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  report: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  megaphone: '<path d="M3 11v3a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 9a4 4 0 0 1 0 6"/><path d="M18 6a8 8 0 0 1 0 12"/>',
  map: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  building: '<path d="M4 21V5l8-2v18M12 7l8 2v12"/><path d="M8 8v.01M8 12v.01M8 16v.01M16 12v.01M16 16v.01M2 21h20"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/>',
  message: '<path d="M4 5h16v11H9l-5 4z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5a4 4 0 0 0-2-2z"/><path d="M5 19l-1 1"/>',
  cart: '<path d="M3 4h2l2.5 11h11L21 7H6.5"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.6 3.2M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6a8.6 8.6 0 0 0 4.4-1.2"/><path d="M9.9 10a3 3 0 0 0 4.1 4.1"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  zap: '<path d="M13 3 4 14h7l-1 7 9-11h-7z"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M16 6l3 3M14 8l2 2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
  phone: '<path d="M6.6 3.5h2.9l1.4 4.3-2 1.5a12 12 0 0 0 5.8 5.8l1.5-2 4.3 1.4v2.9a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
  wa: '<path d="M4.5 19.5 5.6 16A8 8 0 1 1 8.4 18.6z"/><path d="M9.2 8.6c.3 2.5 1.8 4.4 4.6 5.6l1.2-1.2 1.6.8c-.2 1-1 1.7-2 1.6-3.3-.4-6-3.1-6.4-6.4-.1-1 .6-1.8 1.6-2l.8 1.6z"/>',
  hardhat: '<path d="M3 17h18v2H3z"/><path d="M5 17v-3a7 7 0 0 1 14 0v3"/><path d="M10 7.3V5h4v2.3"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 15.3c1.7.6 2.7 2.2 3 4.7"/>',
  merge: '<path d="M6 4v5a5 5 0 0 0 5 5h7"/><path d="m15 11 3 3-3 3"/><path d="M6 20v-4"/>',
  split: '<path d="M6 4v16"/><path d="M6 12h6a6 6 0 0 0 6-6V4"/><path d="m15 7 3-3 3 3"/>',
  file: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  bookmark: '<path d="M7 4h10v17l-5-3.5L7 21z"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
};
export const icon = (name, cls = '') => raw(`<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`);

// ---------- Format ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const MONTHS_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const toDate = (v) => (v instanceof Date ? v : new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00+07:00` : v));
const jkt = (d) => new Date(toDate(d).getTime() + 7 * 3600 * 1000); // tampilkan dalam WIB

export function fmtDate(v, { year = true } = {}) {
  if (!v) return '—';
  const d = jkt(v);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`;
}
export function fmtDateTime(v) {
  if (!v) return '—';
  const d = jkt(v);
  return `${fmtDate(v)}, ${String(d.getUTCHours()).padStart(2, '0')}.${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
export function relTime(v) {
  if (!v) return '';
  const diff = (Date.now() - toDate(v).getTime()) / 1000;
  if (diff < 60) return 'baru saja';
  if (diff < 3600) return `${Math.floor(diff / 60)} mnt lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} hari lalu`;
  return fmtDate(v, { year: toDate(v).getFullYear() !== new Date().getFullYear() });
}
export const todayISO = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
export function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
export const fmtNum = (n) => new Intl.NumberFormat('id-ID').format(Number(n || 0));
export function fmtMoney(n, { compact = false } = {}) {
  if (n === null || n === undefined || n === '') return '—';
  const v = Number(n);
  if (compact && v >= 1e6) return `Rp${(v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  return `Rp${new Intl.NumberFormat('id-ID').format(v)}`;
}
export const fmtBytes = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

// Foto profil bulat: gambar bila ada, inisial bila tidak, ikon tersamar untuk pelapor anonim.
// Ukuran lewat --av supaya satu kelas dipakai di sidebar, kartu, komentar, dan halaman profil.
export function avatar(name, url, { size = 32, anon = false, cls = '' } = {}) {
  if (anon) return html`<span class="avatar avatar-anon ${cls}" style="--av:${size}px" aria-hidden="true">${icon('eyeoff', 'i-sm')}</span>`;
  if (url) {
    return html`<span class="avatar ${cls}" style="--av:${size}px"><img src="${url}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async"></span>`;
  }
  return html`<span class="avatar ${cls}" style="--av:${size}px" aria-hidden="true">${initials(name)}</span>`;
}

// ---------- Label domain ----------
export const STATUS = {
  menunggu: 'Menunggu',
  diproses: 'Diproses',
  perlu_konfirmasi: 'Perlu konfirmasi',
  selesai: 'Selesai',
  dibuka_ulang: 'Dilaporkan ulang',
  ditolak: 'Ditolak',
  digabung: 'Digabung',
};
export const URGENCY = { rendah: 'Rendah', sedang: 'Sedang', tinggi: 'Tinggi' };
export const DURATION = { '1-2_hari': '1–2 hari', '3-7_hari': '3–7 hari', '1-2_minggu': '1–2 minggu', '2-4_minggu': '2–4 minggu', custom: 'Khusus' };
export const VOTES = [
  { value: 'segera', label: 'Mohon segera diperbaiki', short: 'Segera', icon: 'zap' },
  { value: 'cukup', label: 'Masih cukup berfungsi', short: 'Cukup', icon: 'check' },
  { value: 'baru', label: 'Butuh beli yang baru', short: 'Beli baru', icon: 'cart' },
];

export const statusBadge = (s) => html`<span class="badge st-${s}">${STATUS[s] || s}</span>`;
// Urgensi: pill berikon "sinyal" 1–3 batang; tinggi = satu-satunya pill oranye solid di kartu
export const urgencyTag = (u, { long = false } = {}) => html`<span class="prio prio-${u}" title="Urgensi ${(URGENCY[u] || u).toLowerCase()}">
  <span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>${long ? html`Urgensi ${(URGENCY[u] || u).toLowerCase()}` : html`<span class="sr-only">Urgensi </span>${URGENCY[u] || u}`}</span>`;

// Waktu relatif + tanggal lengkap: "3 hari lalu · 18 Des 2026"
export function stamp(v) {
  if (!v) return '';
  const rel = relTime(v);
  const full = fmtDateTime(v);
  const isRelative = /lalu|baru saja/.test(rel);
  return html`<time class="num" datetime="${v}" title="${full} WIB">${isRelative ? html`${rel}<span class="stamp-full"> · ${fmtDate(v)}</span>` : full}</time>`;
}

export function locationPath(loc, { strongLast = true } = {}) {
  const parts = [loc.building_code && loc.building_code !== 'LAMA' ? `Gedung ${loc.building_code}` : loc.building, loc.floor, loc.room].filter(Boolean);
  return html`<span class="loc">${parts.map((p, i) => html`${i ? html`<span class="sep">›</span>` : ''}${strongLast && i === parts.length - 1 ? html`<b>${p}</b>` : html`<span>${p}</span>`}`)}</span>`;
}
export function locationText(loc) {
  return [loc.building_code && loc.building_code !== 'LAMA' ? `Gedung ${loc.building_code}` : loc.building, loc.floor, loc.room].filter(Boolean).join(' › ');
}

// Ringkasan penanganan: "Servis 3–7 hari · est. 18 Des" / "Beli baru"
export function handlingSummary(h, status) {
  if (!h) return null;
  if (h.method === 'BELI_BARU') {
    return { text: `Beli baru${h.estimated_done_on && !h.completed_at ? ` · tiba ±${fmtDate(h.estimated_done_on, { year: false })}` : ''}`, late: false, method: 'beli' };
  }
  const dur = h.service_duration === 'custom' ? `${h.service_days} hari` : DURATION[h.service_duration];
  const active = !h.completed_at && ['diproses'].includes(status);
  const late = active && h.estimated_done_on && h.estimated_done_on < todayISO();
  const tail = active && h.estimated_done_on ? (late ? ` · lewat estimasi ${fmtDate(h.estimated_done_on, { year: false })}` : ` · est. selesai ${fmtDate(h.estimated_done_on, { year: false })}`) : '';
  return { text: `Diservis ${dur}${tail}`, late, method: 'servis' };
}

// ---------- Komponen umum ----------
export const loadingRows = (n = 4) => html`<div class="rlist" aria-busy="true">${Array.from({ length: n }, () => html`
  <div class="skeleton"><div class="sk" style="height:76px"></div><div><div class="sk" style="height:14px;width:40%"></div>
  <div class="sk" style="height:12px;width:70%;margin-top:10px"></div><div class="sk" style="height:12px;width:55%;margin-top:8px"></div></div></div>`)}</div>`;
// Skeleton berbentuk kartu laporan (Beranda / Laporan Saya)
export const loadingCards = (n = 4) => html`<div class="rcards" aria-busy="true" aria-label="Memuat laporan">${Array.from({ length: n }, (_, i) => html`
  <div class="rcard rcard-sk">
    <div class="rcard-head"><span class="sk" style="width:64px;height:14px"></span><span class="sk" style="width:72px;height:20px;border-radius:999px"></span><span class="sk" style="width:120px;height:14px;margin-left:auto"></span></div>
    <div class="rcard-body"><div class="rcard-info">
      <span class="sk" style="width:${[46, 38, 52, 42][i % 4]}%;height:16px"></span>
      <span class="sk" style="width:58%;height:12px;margin-top:8px"></span>
      <span class="sk" style="width:84%;height:12px;margin-top:8px"></span>
      <span class="sk" style="width:36%;height:20px;margin-top:10px"></span></div>
      ${i % 2 ? '' : html`<span class="sk rcard-media"></span>`}</div>
    <div class="rcard-actions"><span class="sk" style="width:min(420px,70%);height:36px;border-radius:999px"></span></div>
  </div>`)}</div>`;
export const emptyState = (title, text, action = '') => html`<div class="state">${icon('inbox')}<b>${title}</b><span>${text}</span>${action}</div>`;
export const errorState = (err, retry = true) => html`<div class="state error">${icon('alert')}<b>Gagal memuat data</b><span>${err?.message || 'Periksa koneksi Anda lalu coba lagi.'}</span>
  ${retry ? html`<button class="btn btn-sm" data-action="retry">${icon('refresh', 'i-sm')} Coba lagi</button>` : ''}</div>`;

export function toast(message, { error = false, timeout = 3600 } = {}) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast${error ? ' err' : ''}`;
  el.innerHTML = `${(error ? icon('alert', 'i-sm') : icon('check', 'i-sm'))[RAW]}<span>${esc(message)}</span>`;
  box.appendChild(el);
  // Wadah toast adalah popover supaya tetap tampil di atas drawer/dialog modal (top layer)
  if (box.showPopover) {
    try { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } catch { /* browser lama */ }
  }
  setTimeout(() => el.remove(), timeout);
}

export function confirmDialog({ title, text, ok = 'Ya, lanjutkan', danger = false }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    mount(d, html`<div class="mbody"><h3>${title}</h3><p>${text}</p></div>
      <div class="mfoot"><button class="btn" value="no">Batal</button><button class="btn ${danger ? 'btn-acc' : 'btn-pri'}" value="yes">${ok}</button></div>`);
    document.body.appendChild(d);
    d.addEventListener('click', (e) => {
      const v = e.target.closest('button')?.value;
      if (v) { d.close(v); }
      else if (e.target === d) d.close('no');
    });
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
    d.showModal();
  });
}

export function lightbox(url, kind) {
  // <dialog> modal supaya bisa tampil di atas drawer detail yang juga modal
  const d = document.createElement('dialog');
  d.className = 'lightbox';
  d.setAttribute('aria-label', kind === 'video' ? 'Pratinjau video' : 'Pratinjau foto');
  mount(d, html`${kind === 'video' ? html`<video src="${url}" controls autoplay playsinline></video>` : html`<img src="${url}" alt="Foto bukti">`}
    <button class="btn btn-sm" aria-label="Tutup pratinjau">${icon('x', 'i-sm')} Tutup</button>`);
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('button')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
}

export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spin"></span>${esc(label || 'Memproses…')}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

// Tandai field yang salah berdasarkan details.field dari API
export function showFieldError(form, err) {
  $$('.is-invalid', form).forEach((el) => el.classList.remove('is-invalid'));
  $$('[data-error-for]', form).forEach((el) => { el.textContent = ''; });
  const field = err?.details?.field;
  if (!field) return false;
  const input = form.querySelector(`[name="${field}"]`);
  const slot = form.querySelector(`[data-error-for="${field}"]`);
  if (input) { input.classList.add('is-invalid'); input.focus?.(); }
  if (slot) slot.textContent = err.message;
  return Boolean(slot || input);
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---------- Kontak petugas ----------
// 085777293710 -> "0857-7729-3710"
export function fmtPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length > 8 ? `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8)}` : d;
}
// Tautan WhatsApp (format internasional 62…) dengan pesan terisi
export function waLink(phone, message = '') {
  const d = String(phone || '').replace(/\D/g, '').replace(/^0/, '62');
  return `https://wa.me/${d}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}
export const telLink = (phone) => `tel:${String(phone || '').replace(/\D/g, '')}`;
