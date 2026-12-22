// Komponen bersama: kartu laporan, grup voting, banner + dialog renovasi.
// Semua data dari Supabase dirender lewat html`` (escape otomatis) — tidak ada innerHTML mentah.
import { api, download, prefetch } from './api.js';
import { openEditDialog } from './edit-report.js';
import {
  VOTES, avatar, fmtDate, handlingSummary, html, icon, locationPath, mount, stamp, statusBadge, toast, toHTML, todayISO, urgencyTag,
} from './ui.js';

// ---------- Voting: tombol pill tersegmentasi ----------
export function voteGroup(r) {
  const v = r.votes || {};
  const disabled = r.is_mine || ['selesai', 'ditolak', 'digabung'].includes(r.status);
  const reason = r.is_mine ? 'Anda tidak bisa memberi suara pada laporan sendiri'
    : r.status === 'selesai' ? 'Voting ditutup karena laporan sudah selesai'
      : r.status === 'ditolak' ? 'Voting ditutup karena laporan ditolak admin'
        : r.status === 'digabung' ? `Beri suara di laporan utama ${r.merged_into_code}` : '';
  return html`<div class="vote" role="group" aria-label="Voting prioritas ${r.code}" data-vote-group="${r.code}" ${reason ? html`title="${reason}"` : ''}>
    ${VOTES.map((o) => {
      const n = v[o.value] || 0;
      const on = v.mine === o.value;
      return html`<button type="button" class="vote-btn" data-vote="${o.value}" aria-pressed="${String(on)}" ${disabled ? html`disabled` : ''}
        aria-label="${o.label}: ${n} suara${on ? ', pilihan Anda' : ''}" title="${on ? `${o.label} — klik lagi untuk membatalkan` : reason || o.label}">
        ${icon(o.icon, 'i-sm')}<span class="lbl">${o.label}</span><span class="lbl-s">${o.short}</span><span class="n num">${n}</span></button>`;
    })}
  </div>`;
}

// ---------- Pratinjau media (rasio tetap 4:3) ----------
function mediaPreview(r) {
  if (!r.thumb_url) return '';
  const videos = r.video_count || 0;
  const photos = Math.max(0, (r.media_count || 0) - videos);
  const parts = [photos ? `${photos} foto` : '', videos ? `${videos} video` : ''].filter(Boolean).join(' · ');
  return html`<div class="rcard-media">
    ${r.thumb_kind === 'video'
      ? html`<video src="${r.thumb_url}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>`
      : html`<img src="${r.thumb_url}" alt="" loading="lazy" decoding="async">`}
    <span class="media-count num">${icon(videos && !photos ? 'video' : 'image', 'i-sm')}${parts}</span>
  </div>`;
}

// ---------- Kartu laporan ----------
// Kepala: foto + nama pelapor, waktu, status.  Isi: kode · urgensi, judul, kotak berjudul
// (Lokasi, Kategori, Tanggal rusak, Penanganan), kotak "Deskripsi kerusakan", foto 4:3.
// Aksi: voting (sekunder) · komentar · Lihat detail (tersier) · aksi khusus (extra).
export function reportCard(r, { extra = '' } = {}) {
  const hs = handlingSummary(r.handling, r.status);
  const desc = (r.description || '').trim();
  const anon = r.is_anonymous;
  return html`<article class="rcard" data-code="${r.code}">
    <header class="rcard-head">
      ${avatar(r.reporter_display, r.reporter_avatar_url, { size: 36, anon })}
      <div class="rcard-who">
        <b>${anon ? 'Anonim' : r.reporter_display}${r.is_mine ? html`<span class="you">Anda</span>` : ''}</b>
        <span>melaporkan ${stamp(r.created_at)}</span>
      </div>
      <span class="rcard-status">${statusBadge(r.status)}</span>
    </header>
    <div class="rcard-body">
      <div class="rcard-info">
        <div class="rcard-tags">
          <span class="rcode num">${r.code}</span>${urgencyTag(r.urgency)}
          ${r.reopen_count ? html`<span class="chip chip-acc">${icon('repeat', 'i-sm')}<span>Dibuka ulang <span class="num">${r.reopen_count}×</span></span></span>` : ''}
          ${r.merged_reporters ? html`<span class="chip chip-merge" title="${r.merged_count} laporan serupa digabung ke laporan ini">${icon('users', 'i-sm')}<span>Juga dilaporkan <span class="num">${r.merged_reporters}</span> orang</span></span>` : ''}
          ${r.item_report_count >= 2 ? html`<span class="chip chip-recur" title="Barang yang sama sudah ${r.item_report_count} kali dilaporkan rusak">${icon('layers', 'i-sm')}<span>Rusak berulang <span class="num">${r.item_report_count}×</span></span></span>` : ''}
        </div>
        <h3 class="rcard-title"><a href="#/laporan/${r.code}" data-open="${r.code}">${r.item_name}</a></h3>
        ${r.status === 'digabung' && r.merged_into_code ? html`<p class="merged-note">${icon('merge', 'i-sm')}<span>Digabung ke
          <a href="#/laporan/${r.merged_into_code}" data-open="${r.merged_into_code}" class="num">${r.merged_into_code}</a> karena kerusakannya sama.
          Status perbaikan: ${statusBadge(r.merged_into_status)}</span></p>` : ''}
        <dl class="rtiles">
          <div class="rtile rtile-loc"><dt>Lokasi</dt><dd>${locationPath(r.location)}</dd></div>
          <div class="rtile"><dt>Kategori</dt><dd>${r.category_name}</dd></div>
          <div class="rtile"><dt>Tanggal rusak</dt><dd class="num">${fmtDate(r.damaged_on)}</dd></div>
          ${hs ? html`<div class="rtile ${hs.late ? 'is-late' : 'is-ok'}"><dt>Penanganan</dt><dd>${icon(hs.method === 'beli' ? 'cart' : 'wrench', 'i-sm')}${hs.text}</dd></div>` : ''}
        </dl>
        ${desc ? html`<div class="rbox"><div class="box-title">Deskripsi kerusakan</div><p>${desc}</p></div>` : ''}
      </div>
      ${mediaPreview(r)}
    </div>
    <footer class="rcard-actions">
      ${voteGroup(r)}
      <span class="rcard-links">
        <button type="button" class="btn btn-ghost btn-sm" data-open="${r.code}" data-focus="comments" aria-label="${r.comment_count} komentar, buka diskusi">
          ${icon('message', 'i-sm')}<span class="num">${r.comment_count}</span></button>
        ${r.can_edit ? html`<button type="button" class="btn btn-ghost btn-sm btn-icon" data-edit="${r.code}" aria-label="Edit laporan ${r.code}" title="Edit laporan">${icon('edit', 'i-sm')}</button>` : ''}
        ${extra}
        <button type="button" class="btn btn-sm" data-open="${r.code}">Lihat detail ${icon('chevronRight', 'i-sm')}</button>
      </span>
    </footer>
  </article>`;
}

// Prefetch detail saat kursor berhenti di kartu atau jari mulai menekan, supaya drawer terbuka instan
export function bindPrefetch(container) {
  let timer;
  const go = (card) => {
    if (!card || card.dataset.pf) return;
    card.dataset.pf = '1';
    prefetch(`/reports/${card.dataset.code}`);
  };
  container.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const card = e.target.closest('.rcard[data-code]');
    clearTimeout(timer);
    if (card) timer = setTimeout(() => go(card), 120);
  });
  container.addEventListener('pointerdown', (e) => go(e.target.closest('.rcard[data-code]')));
  container.addEventListener('focusin', (e) => go(e.target.closest('.rcard[data-code]')));
}

// Pasang handler voting pada kontainer daftar; perbarui grup tombol tanpa render ulang seluruh daftar
// Ikon pensil di kartu: buka dialog edit langsung dari data kartu
export function bindEdit(container, ctx, findReport, onSaved) {
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-edit]');
    if (!btn) return;
    e.preventDefault();
    const r = findReport(btn.dataset.edit);
    if (!r) return;
    if (await openEditDialog(ctx, r, { canAnonymity: r.is_mine })) onSaved?.(r.code);
  });
}

export function bindVotes(container, findReport) {
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-vote]');
    if (!btn || btn.disabled || !btn.closest('[data-vote-group]')) return;
    const group = btn.closest('[data-vote-group]');
    const r = findReport(group.dataset.voteGroup);
    if (!r) return;
    const option = r.votes.mine === btn.dataset.vote ? null : btn.dataset.vote;
    group.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    group.setAttribute('aria-busy', 'true');
    try {
      const { votes } = await api(`/reports/${r.code}/vote`, { method: 'PUT', body: { option } });
      r.votes = votes;
      group.outerHTML = toHTML(voteGroup(r));
      toast(option ? `Suara tercatat: ${VOTES.find((o) => o.value === option).label}` : 'Suara dibatalkan');
    } catch (err) {
      toast(err.message, { error: true });
      group.removeAttribute('aria-busy');
      group.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  });
}

// ---------- Renovasi ----------
const daysLeft = (end) => (end ? Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${todayISO()}T00:00:00Z`)) / 86400000) : null);
const renoRange = (x) => `${fmtDate(x.starts_on, { year: false })} – ${x.ends_on ? fmtDate(x.ends_on) : 'belum ditentukan'}`;
const renoPhase = (x) => {
  const upcoming = x.starts_on > todayISO();
  if (upcoming) {
    const d = daysLeft(x.starts_on);
    return { upcoming, label: 'Terjadwal', note: d === 1 ? 'mulai besok' : `mulai ${d} hari lagi` };
  }
  const d = daysLeft(x.ends_on);
  return { upcoming, label: 'Sedang renovasi', note: d === null ? 'berlangsung' : d === 0 ? 'berakhir hari ini' : `sisa ${d} hari` };
};
const renoPlace = (x) => [x.buildings?.name, x.location_note].filter(Boolean).join(' · ');

export function renovationBanners(items) {
  if (!items?.length) return '';
  return html`<section class="renos" aria-label="Info renovasi">${items.map((x) => {
    const ph = renoPhase(x);
    return html`<article class="reno ${x.level === 'penting' ? 'penting' : ''}">
      <span class="reno-ic" aria-hidden="true">${icon(x.level === 'penting' ? 'alert' : 'megaphone')}</span>
      <div class="reno-main">
        <div class="reno-top">
          <span class="reno-tag">${ph.label}</span>${x.level === 'penting' ? html`<span class="reno-tag imp">Penting</span>` : ''}
          <h3>${x.title}</h3>
        </div>
        ${renoPlace(x) ? html`<p class="reno-place">${icon('map', 'i-sm')}${renoPlace(x)}</p>` : ''}
        ${x.body ? html`<p class="reno-desc">${x.body}</p>` : ''}
      </div>
      <div class="reno-when"><span class="num">${renoRange(x)}</span><small>${ph.note}</small></div>
      ${x.id ? html`<span class="reno-btns">
        <button type="button" class="btn btn-sm" data-reno="${x.id}">Detail renovasi</button>
        <button type="button" class="btn btn-sm btn-ghost" data-reno-letter="${x.id}" title="Unduh surat himbauan ${x.title} (PDF)">${icon('file', 'i-sm')} Surat PDF</button>
      </span>` : ''}
    </article>`;
  })}</section>`;
}

// Dialog detail renovasi. onFilterBuilding(id) dipanggil bila pengguna ingin melihat laporan di gedung itu.
export function renovationDialog(x, { onFilterBuilding } = {}) {
  const ph = renoPhase(x);
  const d = document.createElement('dialog');
  d.className = 'modal modal-wide';
  d.setAttribute('aria-labelledby', 'reno-dlg-title');
  mount(d, html`<div class="mbody">
      <div class="reno-top" style="margin-bottom:6px"><span class="reno-tag">${ph.label}</span>${x.level === 'penting' ? html`<span class="reno-tag imp">Penting</span>` : ''}</div>
      <h3 id="reno-dlg-title">${x.title}</h3>
      <dl class="kv" style="margin-top:12px">
        <div><dt>Mulai</dt><dd class="num">${fmtDate(x.starts_on)}</dd></div>
        <div><dt>Selesai</dt><dd class="num">${x.ends_on ? fmtDate(x.ends_on) : 'Belum ditentukan'}</dd></div>
        <div><dt>Status</dt><dd>${ph.note}</dd></div>
        <div style="grid-column:1 / -1"><dt>Lokasi</dt><dd>${renoPlace(x) || '—'}</dd></div>
      </dl>
      ${x.body ? html`<p class="reno-full">${x.body}</p>` : ''}
    </div>
    <div class="mfoot">
      <button class="btn" value="close">Tutup</button>
      ${x.id ? html`<button class="btn" type="button" data-reno-letter="${x.id}">${icon('file', 'i-sm')} Unduh surat himbauan (PDF)</button>` : ''}
      ${x.building_id && onFilterBuilding ? html`<button class="btn btn-pri" value="filter">${icon('search', 'i-sm')} Lihat laporan di ${x.buildings?.name || 'gedung ini'}</button>` : ''}
    </div>`);
  d.addEventListener('click', (e) => {
    const letter = e.target.closest('[data-reno-letter]');
    if (letter) { downloadRenovationLetter(letter.dataset.renoLetter, letter, x.title); return; }
    const v = e.target.closest('button')?.value;
    if (v) d.close(v);
    else if (e.target === d) d.close('close');
  });
  d.addEventListener('close', () => {
    if (d.returnValue === 'filter') onFilterBuilding?.(x.building_id);
    d.remove();
  });
  document.body.appendChild(d);
  d.showModal();
}

// Surat himbauan renovasi (PDF, judul & isi mengikuti data renovasi)
export async function downloadRenovationLetter(id, btn, title = '') {
  if (btn) btn.disabled = true;
  try {
    const name = await download(`/renovations/${id}/letter`, 'Surat-Himbauan-Renovasi.pdf');
    toast(`Surat himbauan${title ? ` ${title}` : ''} diunduh (${name})`);
  } catch (err) {
    toast(err.message, { error: true });
  } finally {
    if (btn) btn.disabled = false;
  }
}
