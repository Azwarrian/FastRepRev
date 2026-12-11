// Komponen bersama: baris laporan, grup voting, banner renovasi.
import { api } from './api.js';
import {
  VOTES, fmtDate, handlingSummary, html, icon, locationPath, relTime, statusBadge, toast, toHTML, urgencyTag,
} from './ui.js';

const CAT_GLYPH = {
  listrik: 'alert', ac: 'layers', furnitur: 'building', elektronik: 'image', sanitasi: 'map', bangunan: 'building', mekanikal: 'layers', lainnya: 'wrench',
};

export function thumb(r) {
  if (r.thumb_url && r.thumb_kind === 'image') {
    return html`<div class="thumb"><img src="${r.thumb_url}" alt="" loading="lazy">${r.media_count > 1 ? html`<span class="tag">+${r.media_count - 1}</span>` : ''}</div>`;
  }
  if (r.thumb_url && r.thumb_kind === 'video') {
    return html`<div class="thumb"><video src="${r.thumb_url}#t=0.5" muted playsinline preload="metadata"></video><span class="tag">${icon('video', 'i-sm')}video</span></div>`;
  }
  return html`<div class="thumb"><span class="glyph">${icon(CAT_GLYPH[r.category_code] || 'wrench')}<span>${r.category_name}</span></span></div>`;
}

export function voteGroup(r, { disabledReason } = {}) {
  const v = r.votes || {};
  const disabled = r.is_mine || r.status === 'selesai';
  const reason = disabledReason || (r.is_mine ? 'Laporan Anda sendiri' : r.status === 'selesai' ? 'Voting ditutup — laporan selesai' : '');
  return html`<div class="vote" role="group" aria-label="Voting prioritas" data-vote-group="${r.code}" title="${reason}">
    ${VOTES.map((o) => html`<button type="button" data-vote="${o.value}" aria-pressed="${String(v.mine === o.value)}" ${disabled ? html`disabled` : ''}
      title="${o.label}${v.mine === o.value ? ' — klik lagi untuk membatalkan' : ''}"><span class="full">${o.label}</span><span class="short">${o.short}</span><span class="c">${v[o.value] || 0}</span></button>`)}
  </div>`;
}

export function reportRow(r, { extra = '' } = {}) {
  const hs = handlingSummary(r.handling, r.status);
  return html`<article class="ritem" data-code="${r.code}">
    ${thumb(r)}
    <div class="rmain">
      <div class="rhead"><span class="rcode">${r.code}</span>${urgencyTag(r.urgency)}${r.reopen_count ? html`<span class="chip chip-acc">${icon('repeat', 'i-sm')}dibuka ulang ${r.reopen_count}×</span>` : ''}</div>
      <a class="rtitle" href="#/laporan/${r.code}">${r.item_name}</a>
      ${locationPath(r.location)}
      <div class="rmeta">
        <span>${icon('calendar', 'i-sm')}${fmtDate(r.damaged_on)}</span>
        <span>${r.category_name}</span>
        <span>${r.is_anonymous ? html`${icon('eyeoff', 'i-sm')}Anonim` : html`${icon('user', 'i-sm')}${r.reporter_display}`}${r.is_mine ? ' (Anda)' : ''}</span>
        ${hs ? html`<span class="service ${hs.late ? 'late' : ''}">${icon(hs.method === 'beli' ? 'cart' : 'wrench', 'i-sm')}${hs.text}</span>` : ''}
      </div>
      <div class="rfoot">
        ${voteGroup(r)}
        <span class="talk">${icon('message', 'i-sm')}${r.comment_count} komentar</span>
        ${extra}
      </div>
    </div>
    <div class="raside">${statusBadge(r.status)}<span class="muted" style="font-size:12px" title="${r.created_at}">${relTime(r.created_at)}</span></div>
  </article>`;
}

// Pasang handler voting pada kontainer daftar; perbarui tombol tanpa render ulang seluruh daftar
export function bindVotes(container, findReport) {
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-vote]');
    if (!btn || btn.disabled) return;
    const group = btn.closest('[data-vote-group]');
    const r = findReport(group.dataset.voteGroup);
    if (!r) return;
    const option = r.votes.mine === btn.dataset.vote ? null : btn.dataset.vote;
    group.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const { votes } = await api(`/reports/${r.code}/vote`, { method: 'PUT', body: { option } });
      r.votes = votes;
      group.outerHTML = toHTML(voteGroup(r));
      toast(option ? `Suara tercatat: ${VOTES.find((o) => o.value === option).label}` : 'Suara dibatalkan');
    } catch (err) {
      toast(err.message, { error: true });
      group.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  });
}

export function renovationBanners(items) {
  if (!items?.length) return '';
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  return html`<section class="renos" aria-label="Info renovasi">${items.map((x) => {
    const upcoming = x.starts_on > today;
    return html`<div class="reno ${x.level}">
      <span class="ic">${icon(x.level === 'penting' ? 'alert' : 'megaphone')}</span>
      <div>
        <div class="kicker">${upcoming ? 'Renovasi terjadwal' : 'Sedang renovasi'}${x.level === 'penting' ? ' · penting' : ''}</div>
        <h3>${x.title}</h3>
        ${x.buildings || x.location_note ? html`<div class="loc" style="margin-top:2px">${icon('map', 'i-sm')}${[x.buildings?.name, x.location_note].filter(Boolean).join(' · ')}</div>` : ''}
        ${x.body ? html`<p>${x.body}</p>` : ''}
      </div>
      <div class="when"><b>${upcoming ? 'Mulai' : 'Berlangsung'}</b>${fmtDate(x.starts_on, { year: false })} – ${x.ends_on ? fmtDate(x.ends_on, { year: false }) : 'selesai'}</div>
    </div>`;
  })}</section>`;
}
