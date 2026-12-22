// Detail laporan: info lengkap, bukti, penanganan admin, bukti perbaikan, konfirmasi/laporan ulang,
// voting, riwayat status, dan komentar.
import { api, takePrefetched } from '../api.js';
import { MediaPicker } from '../media-picker.js';
import { openEditDialog } from '../edit-report.js';
import {
  $, $$, DURATION, STATUS, VOTES, avatar, confirmDialog, daysBetween, fmtDate, fmtDateTime, fmtMoney, html, icon,
  fmtPhone, lightbox, locationPath, mount, relTime, setBusy, showFieldError, stamp, statusBadge, telLink, toast, todayISO, urgencyTag, waLink,
} from '../ui.js';

export async function render(page, ctx, { code }, alive) {
  const focus = /aksi=konfirmasi/.test(location.hash) ? 'followup' : null;
  await renderReport(page, ctx, code, { alive, focus });
}

// Dipakai halaman detail (#/laporan/FR-xxxx) dan drawer detail di Beranda / Laporan Saya.
// compact = satu kolom (drawer). onChange dipanggil setelah ada perubahan (vote, komentar, status…),
// onDeleted setelah laporan dihapus.
export async function renderReport(container, ctx, code, {
  alive = () => true, compact = false, focus = null, onChange, onDeleted, onLoaded,
} = {}) {
  const c = code.toUpperCase();
  let first = true;
  const reload = async () => {
    // Pertama kali: pakai hasil prefetch (bila ada) supaya detail tampil seketika
    const pre = first ? takePrefetched(`/reports/${c}`) : null;
    const data = (pre && await pre) || await api(`/reports/${c}`);
    if (!alive()) return;
    draw(container, ctx, data, reload, { compact, onDeleted });
    onLoaded?.(data);
    if (!first) onChange?.(data);
    first = false;
  };
  mount(container, html`<div class="panel"><div class="state"><span class="btn btn-ghost"><span class="spin"></span></span>Memuat laporan <span class="num">${c}</span>…</div></div>`);
  await reload();
  const target = focus && $(`#${focus}`, container);
  if (target) {
    // Di drawer: gulir hanya isi drawer (scrollIntoView ikut menggulir halaman di belakangnya)
    const scroller = container.closest('.drawer-body');
    if (scroller) {
      const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12;
      scroller.scrollTo({ top, behavior: 'smooth' });
    } else target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

const gallery = (items, label) => (items.length ? html`<div class="gallery">${items.map((m) => (m.kind === 'video'
  ? html`<div class="vid"><video src="${m.public_url}" controls playsinline preload="metadata" aria-label="Video ${label}"></video></div>`
  : html`<a href="${m.public_url}" data-lightbox="${m.public_url}" data-kind="image"><img src="${m.public_url}" alt="Foto ${label}" loading="lazy"></a>`))}</div>` : '');

function handlingBlock(h, report, isAdmin) {
  if (!h) {
    return html`<div class="handling-empty">${icon('clock')}<span><b>Belum ada penanganan.</b> Laporan menunggu ditinjau admin sarpras.</span></div>`;
  }
  const servis = h.method === 'SERVIS';
  const dur = servis ? (h.service_duration === 'custom' ? `${h.service_days} hari` : DURATION[h.service_duration]) : null;
  const active = !h.completed_at;
  let progress = '';
  if (servis && active && h.estimated_done_on) {
    const total = Math.max(1, daysBetween(h.started_on, h.estimated_done_on));
    const elapsed = Math.max(0, daysBetween(h.started_on, todayISO()));
    const late = elapsed > total;
    progress = html`<div class="progress ${late ? 'late' : ''}"><div class="bar"><i style="width:${Math.min(100, Math.round((elapsed / total) * 100))}%"></i></div>
      <div class="lbl"><span>Hari ke-${elapsed} dari ±${total}</span><span>${late ? `terlambat ${elapsed - total} hari` : `sisa ±${total - elapsed} hari`}</span></div></div>`;
  }
  return html`<div class="handling">
    <span class="mark ${servis ? '' : 'beli'}">${icon(servis ? 'wrench' : 'cart')}</span>
    <div>
      <h3>${servis ? `Diservis · ${dur}` : 'Beli baru (penggantian unit)'}</h3>
      <div class="muted" style="font-size:12.5px">${active ? (report.status === 'diproses' ? 'Sedang ditangani' : 'Penanganan tercatat') : `Selesai dikerjakan ${fmtDateTime(h.completed_at)}`}</div>
      ${report.status === 'dibuka_ulang' && !active ? html`<span class="chip chip-acc" style="margin-top:6px">${icon('repeat', 'i-sm')}Dilaporkan ulang — menunggu penanganan baru dari admin</span>` : ''}
      <dl class="kv">
        ${h.officer_name ? html`<div><dt>Dikerjakan oleh</dt><dd>${h.officer_name}</dd></div>` : ''}
        <div><dt>Mulai</dt><dd class="num">${fmtDate(h.started_on)}</dd></div>
        <div><dt>${servis ? 'Estimasi selesai servis' : 'Estimasi unit tiba'}</dt><dd class="num">${h.estimated_done_on ? fmtDate(h.estimated_done_on) : '—'}</dd></div>
        ${isAdmin ? html`<div><dt>Estimasi biaya <span class="adm-only">admin</span></dt><dd class="num">${h.estimated_cost ? fmtMoney(h.estimated_cost) : 'Tidak dicatat'}</dd></div>
          <div><dt>Vendor <span class="adm-only">admin</span></dt><dd>${h.vendor || 'Tidak dicatat'}</dd></div>` : ''}
      </dl>
      ${h.note ? html`<p style="margin-top:10px;color:var(--ink-2)">${h.note}</p>` : ''}
      ${progress}
    </div>
  </div>`;
}

function mediaSection(media, handlings) {
  const done = handlings.filter((h) => h.completed_at);
  const loose = media.perbaikan.filter((m) => !handlings.some((h) => h.id === m.handling_id));
  const hasAfter = media.perbaikan.length || done.some((h) => h.completion_note);
  if (!media.laporan.length && !hasAfter) return '';
  return html`<section class="panel" id="media">
    <div class="panel-head"><h2>Foto & video</h2><span class="sub">sebelum dan sesudah perbaikan</span></div>
    <div class="ba">
      <div class="ba-col">
        <div class="ba-label">Sebelum <span class="num muted">${media.laporan.length} file</span></div>
        ${media.laporan.length ? gallery(media.laporan, 'bukti kerusakan') : html`<p class="muted ba-empty">Pelapor tidak melampirkan foto/video.</p>`}
      </div>
      <div class="ba-col">
        <div class="ba-label">Sesudah perbaikan <span class="num muted">${media.perbaikan.length} file</span></div>
        ${hasAfter ? html`${done.map((h) => html`<div class="ba-item">
            <div class="ba-note"><span class="num">${fmtDateTime(h.completed_at)}</span>${h.completion_note ? html` — ${h.completion_note}` : ''}</div>
            ${gallery(media.perbaikan.filter((m) => m.handling_id === h.id), 'bukti perbaikan')}</div>`)}
          ${gallery(loose, 'bukti perbaikan')}`
          : html`<p class="muted ba-empty">Belum ada bukti perbaikan dari admin.</p>`}
      </div>
    </div>
  </section>`;
}

function draw(pageEl, ctx, data, reload, opts = {}) {
  // Wadah baru setiap render supaya listener lama ikut terbuang
  const page = document.createElement('div');
  pageEl.replaceChildren(page);
  const { report: r, media, handlings, followups, history, comments, can } = data;
  const isAdmin = ctx.isAdmin;
  const latest = handlings[handlings.length - 1];
  const earlier = handlings.slice(0, -1);
  const totalVotes = r.votes.total || 0;

  const head = html`<article class="panel">
    <div class="dhead">
      <div class="top">${statusBadge(r.status)}${urgencyTag(r.urgency, { long: true })}<span class="rcode num">${r.code}</span>
        ${r.reopen_count ? html`<span class="chip chip-acc">${icon('repeat', 'i-sm')}<span>Dilaporkan ulang <span class="num">${r.reopen_count}×</span></span></span>` : ''}
        ${r.merged_reporters ? html`<a class="chip chip-merge" href="#merged" data-jump="merged">${icon('users', 'i-sm')}<span>Juga dilaporkan <span class="num">${r.merged_reporters}</span> orang</span></a>` : ''}
        ${r.item_report_count >= 2 ? html`<a class="chip chip-recur" href="#item-history" data-jump="item-history">${icon('layers', 'i-sm')}<span>Rusak berulang <span class="num">${r.item_report_count}×</span></span></a>` : ''}
        <span style="margin-left:auto;display:flex;gap:6px">
          ${can.edit ? html`<button class="btn btn-sm btn-ghost" data-action="edit" title="Edit data laporan">${icon('edit', 'i-sm')} Edit</button>` : ''}
          ${can.delete ? html`<button class="btn btn-sm btn-ghost btn-danger" data-action="delete">${icon('trash', 'i-sm')} Hapus</button>` : ''}
        </span></div>
      <h1>${r.item_name}</h1>
      ${locationPath(r.location)}
    </div>
    <dl class="facts">
      <div><dt>Pelapor</dt><dd class="who-dd">${avatar(r.reporter_display, r.reporter_avatar_url, { size: 24, anon: r.is_anonymous })}<span>${r.is_anonymous ? html`${r.reporter_display}${isAdmin ? html` <span class="muted">(${r.reporter_full_name})</span>` : ''}` : r.reporter_display}${r.is_mine ? ' · Anda' : ''}</span></dd></div>
      <div><dt>Tgl. kerusakan</dt><dd class="num">${fmtDate(r.damaged_on)}</dd></div>
      <div><dt>Kategori</dt><dd>${r.category_name}</dd></div>
      <div><dt>Dilaporkan</dt><dd>${stamp(r.created_at)}</dd></div>
    </dl>
    ${r.description ? html`<div class="desc"><div class="box-title">Deskripsi kerusakan</div><p>${r.description}</p></div>` : ''}
  </article>`;

  const handlingSec = html`<section class="panel">
    <div class="panel-head"><h2>Penanganan</h2>${handlings.length > 1 ? html`<span class="sub"><span class="num">${handlings.length}</span> kali ditangani</span>` : ''}</div>
    <div class="panel-body">${handlingBlock(latest, r, isAdmin)}
      ${earlier.length ? html`<div class="label" style="margin:16px 0 6px">Penanganan sebelumnya</div>
        <ul class="timeline">${earlier.map((h) => html`<li><span class="dot st-selesai"></span><div>
          <div class="t">${h.method === 'SERVIS' ? `Diservis ${h.service_duration === 'custom' ? `${h.service_days} hari` : DURATION[h.service_duration]}` : 'Beli baru'}</div>
          <div class="m num">${fmtDate(h.started_on)} – ${h.completed_at ? fmtDate(h.completed_at) : '…'}${isAdmin && h.estimated_cost ? ` · ${fmtMoney(h.estimated_cost)}` : ''}${isAdmin && h.vendor ? ` · ${h.vendor}` : ''}</div></div></li>`)}</ul>` : ''}
    </div>
  </section>`;

  const followupsSec = followups.length ? html`<section class="panel">
    <div class="panel-head"><h2>Tindak lanjut pelapor</h2></div>
    <div class="panel-body"><ul class="timeline">${followups.map((f) => html`<li>
      <span class="dot ${f.action === 'konfirmasi' ? 'st-selesai' : 'st-dibuka_ulang'}"></span>
      <div><div class="t">${f.action === 'konfirmasi' ? 'Konfirmasi selesai' : 'Dilaporkan kembali — masih rusak'}</div>
        ${f.note ? html`<div class="n">${f.note}</div>` : ''}<div class="m">${f.by} · <span class="num">${fmtDateTime(f.created_at)}</span></div>
        ${f.action === 'laporkan_ulang' ? html`<div style="margin-top:8px">${gallery(media.laporan_ulang.filter((m) => m.followup_id === f.id), 'laporan ulang')}</div>` : ''}
      </div></li>`)}</ul></div></section>` : '';

  const commentsSec = html`<section class="panel" id="comments">
    <div class="panel-head"><h2>Komentar</h2><span class="sub"><span class="num">${comments.length}</span> komentar</span></div>
    <div class="panel-body">
      ${comments.length ? html`<ul class="comments">${comments.map((c) => html`<li class="comment">
        ${avatar(c.by, c.avatar_url, { size: 32, anon: c.is_reporter && r.is_anonymous && !isAdmin && !c.by.startsWith('Anda'), cls: c.is_admin ? 'adm' : '' })}
        <div><div class="who-line"><b>${c.by}</b>${c.from_code ? html`<span class="from-tag" title="Komentar dari laporan ${c.from_code} yang digabung">dari ${c.from_code}</span>` : ''}<time class="num" datetime="${c.created_at}" title="${fmtDateTime(c.created_at)}">${relTime(c.created_at)}</time>
          ${c.can_delete ? html`<button class="del" data-del-comment="${c.id}">Hapus</button>` : ''}</div>
          <div class="body">${c.body}</div></div></li>`)}</ul>`
        : html`<p class="muted">Belum ada komentar. Tambahkan info yang membantu, misalnya sejak kapan rusak atau dampaknya.</p>`}
      ${!can.comment ? html`<p class="hint">Komentar baru ditulis di laporan utama ${data.merged_into ? html`<a href="#/laporan/${data.merged_into.code}" class="num">${data.merged_into.code}</a>` : ''}.</p>` : ''}
      <form class="comment-form" data-form="comment" novalidate ${can.comment ? '' : html`hidden`}>
        <label class="sr-only" for="c-body">Tulis komentar</label>
        <textarea class="textarea" id="c-body" name="body" maxlength="500" rows="3" placeholder="Tulis komentar…" style="min-height:72px"></textarea>
        <div class="row"><span class="error-text" data-error-for="body"></span><button class="btn btn-pri btn-sm" type="submit">${icon('message', 'i-sm')} Kirim komentar</button></div>
      </form>
    </div>
  </section>`;

  const voteSec = html`<section class="panel vote-panel">
    <div class="panel-head"><h2>Voting prioritas</h2><span class="sub"><span class="num">${totalVotes}</span> suara</span></div>
    <div class="panel-body">
      ${VOTES.map((o) => {
        const n = r.votes[o.value] || 0;
        const pct = totalVotes ? Math.round((n / totalVotes) * 100) : 0;
        const mine = r.votes.mine === o.value;
        return html`<button class="opt" data-vote="${o.value}" aria-pressed="${String(mine)}" ${can.vote ? '' : html`disabled`}>
          <b>${icon(o.icon, 'i-sm')}${o.label}</b><span class="c num">${n} <span class="muted" style="font-weight:500">· ${pct}%</span></span>
          <span class="meter"><i style="width:${pct}%"></i></span>${mine ? html`<span class="mine">Pilihan Anda · klik untuk batal</span>` : ''}</button>`;
      })}
      <p class="vote-note">${can.vote ? 'Satu suara per pengguna. Pilih opsi lain untuk mengganti, klik pilihan Anda untuk membatalkan.'
        : r.is_mine ? 'Anda tidak bisa memberi suara pada laporan sendiri.'
          : r.status === 'ditolak' ? 'Voting ditutup karena laporan ditolak admin.'
            : r.status === 'digabung' ? 'Laporan ini sudah digabung. Suara dipindahkan ke laporan utama.' : 'Voting ditutup karena laporan sudah selesai.'}</p>
      ${can.follow ? html`<div class="follow-row">
        ${data.is_following
          ? html`<span>${icon('bookmark', 'i-sm')} Anda mengikuti laporan ini</span><button class="btn btn-ghost btn-sm" data-action="unfollow">Berhenti mengikuti</button>`
          : html`<span class="muted">Pantau perkembangannya dari tab Diikuti di Laporan Saya.</span><button class="btn btn-sm" data-action="follow">${icon('bookmark', 'i-sm')} Ikuti</button>`}
      </div>` : ''}
    </div>
  </section>`;

  const historySec = html`<section class="panel">
    <div class="panel-head"><h2>Riwayat status</h2></div>
    <div class="panel-body"><ul class="timeline">${[...history].reverse().map((h) => html`<li>
      <span class="dot ${h.kind === 'koreksi' ? 'dot-edit' : h.kind === 'gabung' ? 'dot-merge' : `st-${h.to_status}`}"></span>
      <div><div class="t">${h.kind === 'koreksi' ? html`${icon('edit', 'i-sm')} Data dikoreksi`
        : h.kind === 'gabung' ? html`${icon('merge', 'i-sm')} ${h.to_status === 'digabung' ? 'Digabung' : h.from_status === 'digabung' ? 'Dipisahkan' : 'Laporan serupa'}`
          : STATUS[h.to_status] || h.to_status}</div>${h.note ? html`<div class="n">${h.kind === 'koreksi' ? h.note.replace(/^Data laporan dikoreksi( oleh admin)?: /, 'Diubah: ') : h.note}</div>` : ''}
        <div class="m">${h.by} · <span class="num">${fmtDateTime(h.created_at)}</span></div></div></li>`)}</ul></div>
  </section>`;

  const admin = html`${isAdmin ? officerPanel(data, r) : ''}${isAdmin && (can.handle || can.complete) ? adminPanel(r, latest, can, data.officers) : ''}${mergePanel(data)}${rejectPanel(can)}${reporterPanel(data, r)}`;
  const top = html`${mergedIntoBlock(data)}${rejectedBlock(data)}${followupBlock(r, can, data.auto_close)}`;
  const mergedSec = mergedSection(data);
  const itemSec = itemHistorySection(r, data.item_history || []);
  const media2 = mediaSection(media, handlings);

  if (opts.compact) {
    // Drawer: satu kolom, aksi yang menunggu pengguna/admin di atas, diskusi di bawah
    mount(page, html`<div class="detail compact">
      ${head}${top}${media2}${mergedSec}${admin}${handlingSec}${voteSec}${itemSec}${historySec}${followupsSec}${commentsSec}
    </div>`);
  } else {
    mount(page, html`
      <div class="crumbs"><a href="#/beranda">Beranda</a><span>›</span><span class="mono">${r.code}</span></div>
      <div class="detail">
        <div class="stack">${head}${top}${media2}${mergedSec}${handlingSec}${followupsSec}${commentsSec}</div>
        <aside class="stack">${admin}${voteSec}${itemSec}${historySec}</aside>
      </div>`);
  }

  bind(page, ctx, data, reload, opts);
}

// Riwayat kerusakan barang yang sama (aset master atau nama barang di ruangan yang sama)
function itemHistorySection(r, items) {
  const n = items.length;
  const dates = items.map((x) => x.damaged_on).sort();
  const span = n >= 2 ? daysBetween(dates[0], dates[n - 1]) : 0;
  const avg = n >= 2 ? Math.round(span / (n - 1)) : null;
  const servis = items.filter((x) => x.handling_method === 'SERVIS').length;
  const beli = items.filter((x) => x.handling_method === 'BELI_BARU').length;
  return html`<section class="panel" id="item-history">
    <div class="panel-head"><h2>Riwayat kerusakan barang ini</h2>
      <span class="sub"><span class="num">${n}</span>× dilaporkan</span></div>
    <div class="panel-body">
      ${n < 2 ? html`<p class="muted">Baru kali ini <b>${r.item_name}</b> di ${r.location.room} dilaporkan rusak.</p>` : html`
        <div class="recur-sum ${n >= 3 ? 'hot' : ''}">
          ${icon('layers', 'i-sm')}<span><b>${r.item_name}</b> sudah <b class="num">${n}×</b> rusak${avg !== null ? html`, rata-rata tiap <b class="num">${avg}</b> hari` : ''}.
          ${servis || beli ? html` Ditangani: ${[servis ? `${servis}× servis` : '', beli ? `${beli}× beli baru` : ''].filter(Boolean).join(', ')}.` : ''}
          ${n >= 3 && servis >= 2 ? html` <span class="recur-tip">Pertimbangkan penggantian unit.</span>` : ''}</span>
        </div>
        <ol class="recur-list">${items.map((x) => html`<li class="${x.current ? 'is-current' : ''}">
          <span class="recur-date num">${fmtDate(x.damaged_on)}</span>
          <span class="recur-main">${x.current ? html`<span class="rcode num">${x.code}</span> <span class="muted">laporan ini</span>`
            : html`<a href="#/laporan/${x.code}" class="rcode num">${x.code}</a>`}
            ${x.handling_method ? html`<small>${icon(x.handling_method === 'SERVIS' ? 'wrench' : 'cart', 'i-sm')}${x.handling_method === 'SERVIS' ? 'Servis' : 'Beli baru'}${x.reopen_count ? ` · dibuka ulang ${x.reopen_count}×` : ''}</small>` : ''}</span>
          ${statusBadge(x.status)}</li>`)}</ol>`}
    </div>
  </section>`;
}

const REJECT_REASONS = [
  'Laporan tidak valid / iseng',
  'Bukan kerusakan / fasilitas berfungsi normal',
  'Di luar wewenang sarpras FST',
  'Informasi tidak cukup untuk ditindaklanjuti',
  'Termasuk pekerjaan renovasi yang sedang berjalan',
];

// Admin: petugas yang memegang lantai laporan ini + tombol WhatsApp (pesan terisi) dan telepon
function officerPanel(data, r) {
  const off = data.officers;
  if (!off || ['selesai', 'ditolak', 'digabung'].includes(r.status)) return '';
  const where = `${r.location.building} › ${r.location.floor} › ${r.location.room}`;
  const message = (o) => [
    `Assalamu'alaikum ${o.full_name}, ada laporan kerusakan yang perlu dicek:`,
    `${r.item_name} (${r.code}) di ${where}`,
    `Urgensi: ${r.urgency}${r.description ? ` · ${r.description.slice(0, 140)}${r.description.length > 140 ? '…' : ''}` : ''}`,
    `Detail: ${location.origin}/#/laporan/${r.code}`,
    'Terima kasih.',
  ].join('\n');
  return html`<section class="panel" id="officer-panel">
    <div class="panel-head"><h2>${icon('hardhat', 'i-sm')} Petugas ${r.location.floor}</h2></div>
    <div class="panel-body">
      ${off.floor.length ? html`<ul class="off-contacts">${off.floor.map((o) => html`<li>
        <div><b>${o.full_name}</b><small class="num">${fmtPhone(o.phone)}${o.note ? ` · ${o.note}` : ''}</small></div>
        <span class="off-actions">
          <a class="btn btn-sm btn-wa" href="${waLink(o.phone, message(o))}" target="_blank" rel="noopener">${icon('wa', 'i-sm')} WhatsApp</a>
          <a class="btn btn-sm btn-ghost" href="${telLink(o.phone)}" aria-label="Telepon ${o.full_name}">${icon('phone', 'i-sm')}</a>
        </span></li>`)}</ul>
        <p class="hint">Pesan WhatsApp sudah berisi kode, barang, lokasi, dan tautan laporan.</p>`
        : html`<p class="hint">Belum ada petugas untuk ${r.location.floor} di ${r.location.building}. <a href="#/admin/petugas">Atur di menu Petugas</a>.</p>`}
    </div>
  </section>`;
}

// Laporan ini digabung ke laporan utama: tampilkan tautan + status perbaikan laporan utama
function mergedIntoBlock(data) {
  const m = data.merged_into;
  if (!m) return '';
  return html`<section class="callout callout-merge" id="followup">
    <h3>${icon('merge', 'i-sm')} Laporan ini digabung ke ${m.code}</h3>
    <p>Kerusakan yang sama sudah dilaporkan di <b class="num">${m.code}</b>, jadi penanganannya dipantau di sana.
      Foto dan komentar laporan ini tetap terlihat di laporan utama.${m.note ? html` Catatan admin: ${m.note}` : ''}</p>
    <p class="merge-status">Status perbaikan sekarang: ${statusBadge(m.status)}</p>
    <div class="actions">
      <a class="btn btn-pri btn-sm" href="#/laporan/${m.code}">${icon('chevronRight', 'i-sm')} Lihat laporan utama ${m.code}</a>
      ${data.can.unmerge ? html`<button class="btn btn-sm" data-action="unmerge">${icon('split', 'i-sm')} Pisahkan lagi</button>` : ''}
    </div>
  </section>`;
}

// Laporan ganda yang sudah digabung ke laporan ini (pelapor pendukung + foto mereka)
function mergedSection(data) {
  const list = data.merged_reports || [];
  if (!list.length) return '';
  const photos = data.media.pendukung || [];
  return html`<section class="panel" id="merged">
    <div class="panel-head"><h2>Laporan serupa yang digabung</h2><span class="sub"><span class="num">${list.length}</span> laporan</span></div>
    <div class="panel-body">
      <p class="hint" style="margin-bottom:10px">Orang lain melaporkan kerusakan yang sama. Laporan mereka digabung ke sini supaya ditangani sekali.</p>
      <ul class="merged-list">${list.map((m) => html`<li>
        <a href="#/laporan/${m.code}" class="num rcode">${m.code}</a><span>${m.reporter}</span>
        <time class="num muted" datetime="${m.created_at}" title="${fmtDateTime(m.created_at)}">${relTime(m.created_at)}</time></li>`)}</ul>
      ${photos.length ? html`<div class="label" style="margin:12px 0 6px">Foto & video dari laporan yang digabung</div>${gallery(photos, 'bukti laporan serupa')}` : ''}
    </div>
  </section>`;
}

// Admin: gabungkan laporan ganda ke laporan utama di ruangan yang sama
function mergePanel(data) {
  if (!data.can.merge) return '';
  const cands = data.merge_candidates || [];
  return html`<section class="panel" id="merge-panel">
    <div class="panel-head"><h2>${icon('merge', 'i-sm')} Laporan ganda?</h2></div>
    <div class="panel-body">
      ${cands.length ? html`<p class="hint" style="margin-bottom:10px">Gabungkan bila laporan ini sama dengan laporan lain di ruangan yang sama. Pelapor tetap bisa memantau perbaikannya, dan suara dukungannya ikut dipindahkan.</p>
      <form data-form="merge" class="form-stack" novalidate>
        <div class="field"><label for="mg-into">Gabungkan ke laporan utama</label>
          <select class="select" id="mg-into" name="into">
            ${cands.map((c, i) => html`<option value="${c.code}" ${i === 0 ? html`selected` : ''}>${c.code} · ${c.item_name}${c.same_item ? ' (barang sama)' : ''} · ${STATUS[c.status]} · ${c.reporter}</option>`)}
          </select></div>
        <div class="field"><label for="mg-note">Catatan <span class="opt">(opsional)</span></label>
          <input class="input" id="mg-note" name="note" maxlength="300" placeholder="mis. Sama-sama AC tidak dingin sejak Senin"></div>
        <div class="error-text" data-error-for="_form"></div>
        <div><button class="btn btn-sm btn-pri" type="submit">${icon('merge', 'i-sm')} Gabungkan laporan</button></div>
      </form>` : html`<p class="hint">Tidak ada laporan aktif lain di ruangan ini yang bisa dijadikan laporan utama.</p>`}
    </div>
  </section>`;
}

// Admin: rekam jejak pelapor + blokir akun (laporan iseng/spam)
const BLOCK_REASONS = ['Laporan iseng / palsu berulang', 'Konten tidak pantas di laporan atau komentar', 'Menyalahgunakan fitur laporan'];
function reporterPanel(data, r) {
  const u = data.reporter_info;
  if (!u || r.is_mine || u.role === 'admin') return '';
  return html`<section class="panel" id="reporter-panel">
    <div class="panel-head"><h2>${icon('user', 'i-sm')} Pelapor</h2>${u.blocked ? html`<span class="badge st-ditolak">Diblokir</span>` : ''}</div>
    <div class="panel-body">
      <p class="rep-line"><b>${u.full_name}</b> <span class="muted">@${u.username}</span></p>
      <p class="rep-stats"><span><span class="num">${u.total}</span> laporan</span>
        <span class="${u.ditolak >= 2 ? 'warn' : ''}"><span class="num">${u.ditolak}</span> ditolak</span></p>
      ${u.blocked ? html`<p class="hint">Diblokir: ${u.blocked_reason}. Buka blokir dari menu Pengguna.</p>` : ''}
      ${data.can.block_reporter ? html`
        <button type="button" class="btn btn-sm btn-ghost btn-danger" data-action="show-block">${icon('ban', 'i-sm')} Blokir pelapor…</button>
        <form data-form="block" hidden novalidate class="form-stack" style="margin-top:6px">
          <div class="reason-picks" role="group" aria-label="Alasan cepat">
            ${BLOCK_REASONS.map((x) => html`<button type="button" class="chip chip-pick" data-block-reason="${x}">${x}</button>`)}
          </div>
          <div class="field"><label for="bl-reason">Alasan blokir</label>
            <textarea class="textarea" id="bl-reason" name="reason" maxlength="300" style="min-height:64px" placeholder="Alasan ini ditampilkan saat ia mencoba masuk."></textarea>
            <span class="error-text" data-error-for="reason"></span></div>
          <label class="check"><input type="checkbox" name="reject_open" checked> Tolak juga laporannya yang masih menunggu</label>
          <div class="error-text" data-error-for="_form"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-acc btn-sm" type="submit">${icon('ban', 'i-sm')} Blokir akun</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="hide-block">Batal</button></div>
        </form>` : ''}
    </div>
  </section>`;
}

// Kotak alasan penolakan (dilihat semua pengguna) + tombol batalkan untuk admin
function rejectedBlock(data) {
  const { rejection: rj, can } = data;
  if (!rj) return '';
  return html`<section class="callout callout-muted" id="followup">
    <h3>${icon('ban', 'i-sm')} Laporan ini ditolak admin sarpras</h3>
    <div class="reject-reason"><div class="box-title">Alasan penolakan</div><p>${rj.reason || '—'}</p></div>
    <p class="muted" style="font-size:12.5px">${rj.by} · <span class="num">${fmtDateTime(rj.at)}</span>. Voting ditutup. Bila keberatan, tulis komentar di bawah.</p>
    ${can.unreject ? html`<div class="actions"><button class="btn btn-sm" data-action="unreject">${icon('repeat', 'i-sm')} Batalkan penolakan</button></div>` : ''}
  </section>`;
}

// Panel admin: tolak laporan dengan alasan wajib
function rejectPanel(can) {
  if (!can.reject) return '';
  return html`<section class="panel" id="reject-panel">
    <div class="panel-head"><h2>${icon('ban', 'i-sm')} Tolak laporan</h2></div>
    <div class="panel-body">
      <p class="hint" style="margin-bottom:10px">Untuk laporan yang bukan kerusakan, iseng, atau di luar wewenang. Laporan ganda sebaiknya <b>digabung</b>, bukan ditolak. Alasan ditampilkan ke pelapor.</p>
      <button type="button" class="btn btn-sm btn-ghost btn-danger" data-action="show-reject">${icon('ban', 'i-sm')} Tolak laporan…</button>
      <form data-form="reject" hidden novalidate class="form-stack" style="margin-top:4px">
        <div class="reason-picks" role="group" aria-label="Alasan cepat">
          ${REJECT_REASONS.map((x) => html`<button type="button" class="chip chip-pick" data-reason="${x}">${x}</button>`)}
        </div>
        <div class="field"><label for="rj-reason">Alasan penolakan</label>
          <textarea class="textarea" id="rj-reason" name="reason" maxlength="500" style="min-height:72px" placeholder="Jelaskan singkat, mis. sudah dilaporkan di FR-0012."></textarea>
          <span class="error-text" data-error-for="reason"></span></div>
        <div class="error-text" data-error-for="_form"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-acc btn-sm" type="submit">${icon('ban', 'i-sm')} Tolak laporan</button>
          <button class="btn btn-ghost btn-sm" type="button" data-action="hide-reject">Batal</button></div>
      </form>
    </div>
  </section>`;
}

function autoCloseNote(ac) {
  if (!ac) return '';
  const left = Math.ceil((new Date(ac.at).getTime() - Date.now()) / 86400000);
  return html`<p class="auto-note">${icon('clock', 'i-sm')}<span>Bila tidak ada konfirmasi, laporan otomatis berstatus Selesai pada
    <b class="num">${fmtDateTime(ac.at)}</b>${left > 0 ? html` (<span class="num">${left}</span> hari lagi)` : ' (segera)'}.</span></p>`;
}

function followupBlock(r, can, autoClose) {
  if (can.confirm) {
    return html`<section class="callout" id="followup">
      <h3>${icon('alert', 'i-sm')} Perbaikan selesai — mohon konfirmasi</h3>
      <p>Admin menandai laporan ini sudah diperbaiki. Periksa bukti perbaikan di bawah, lalu pastikan kondisinya di lokasi.</p>
      ${autoCloseNote(autoClose)}
      <div class="actions">
        <button class="btn btn-pri" data-action="confirm">${icon('check', 'i-sm')} Konfirmasi selesai</button>
        <button class="btn" data-action="show-reopen">${icon('repeat', 'i-sm')} Laporkan kembali jika masih rusak</button>
      </div>
      ${reopenForm()}
    </section>`;
  }
  if (autoClose) {
    // Bukan pelapor (mis. admin): info status menunggu konfirmasi + tenggat otomatis
    return html`<section class="callout callout-muted" id="followup">
      <h3>${icon('clock', 'i-sm')} Menunggu konfirmasi pelapor</h3>
      ${autoCloseNote(autoClose)}
    </section>`;
  }
  if (can.reopen) {
    return html`<section class="callout pri" id="followup">
      <h3>${icon('check', 'i-sm')} Laporan ini sudah selesai diperbaiki</h3>
      <p>Masih menemukan kerusakan yang sama? Laporkan kembali supaya sarpras menindaklanjuti.</p>
      <div class="actions"><button class="btn" data-action="show-reopen">${icon('repeat', 'i-sm')} Laporkan kembali jika masih rusak</button></div>
      ${reopenForm()}
    </section>`;
  }
  return '';
}

const reopenForm = () => html`<form data-form="reopen" hidden novalidate style="margin-top:14px;display:grid;gap:10px">
  <div class="field"><label for="ro-note">Apa yang masih rusak?</label>
    <textarea class="textarea" id="ro-note" name="note" maxlength="500" placeholder="Contoh: AC dingin sebentar lalu kembali hanya keluar angin."></textarea>
    <span class="error-text" data-error-for="note"></span></div>
  <div><div class="label" style="margin-bottom:6px">Bukti terbaru <span class="opt">(opsional)</span></div><div data-picker="laporan_ulang"></div></div>
  <div style="display:flex;gap:8px"><button class="btn btn-acc" type="submit">Kirim laporan ulang</button><button class="btn btn-ghost" type="button" data-action="hide-reopen">Batal</button></div>
</form>`;

function adminPanel(r, latest, can, officers) {
  const active = latest && !latest.completed_at ? latest : null;
  const method = active?.method || 'SERVIS';
  const duration = active?.service_duration || '3-7_hari';
  return html`<section class="panel" id="admin-panel">
    <div class="panel-head"><h2>${icon('wrench', 'i-sm')} Tindakan admin</h2>${statusBadge(r.status)}</div>
    ${can.handle ? html`<form class="panel-body" data-form="handling" novalidate style="display:grid;gap:12px">
      <div class="label">1 · Detail penanganan</div>
      <div class="choice" style="grid-template-columns:1fr 1fr">
        <label><input type="radio" name="method" value="SERVIS" ${method === 'SERVIS' ? html`checked` : ''}><b>Diservis</b><small>Diperbaiki teknisi/vendor</small></label>
        <label><input type="radio" name="method" value="BELI_BARU" ${method === 'BELI_BARU' ? html`checked` : ''}><b>Beli baru</b><small>Diganti unit baru</small></label>
      </div>
      <div data-servis ${method === 'SERVIS' ? '' : html`hidden`} style="display:grid;gap:10px">
        <div class="field"><span class="label">Durasi sedang diservis</span>
          <div class="seg" style="flex-wrap:wrap">${Object.entries(DURATION).map(([v, l]) => html`<label><input type="radio" name="service_duration" value="${v}" ${v === duration ? html`checked` : ''}>${v === 'custom' ? 'Hari…' : l}</label>`)}</div>
          <span class="error-text" data-error-for="service_duration"></span></div>
        <div class="field" data-custom ${duration === 'custom' ? '' : html`hidden`}><label for="h-days">Jumlah hari servis</label>
          <input class="input" id="h-days" name="service_days" type="number" min="1" max="365" value="${active?.service_duration === 'custom' ? active.service_days : ''}">
          <span class="error-text" data-error-for="service_days"></span></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="h-start">Mulai</label><input class="input" id="h-start" type="date" name="started_on" value="${active?.started_on || todayISO()}"></div>
        <div class="field"><label for="h-eta" data-eta-label>${method === 'SERVIS' ? 'Estimasi selesai' : 'Estimasi tiba'}</label><input class="input" id="h-eta" type="date" name="estimated_done_on" value="${active?.estimated_done_on || ''}">
          <span class="error-text" data-error-for="estimated_done_on"></span></div>
      </div>
      ${officers?.building?.length ? html`<div class="field"><label for="h-officer">Petugas yang mengerjakan <span class="opt">(opsional)</span></label>
        <select class="select" id="h-officer" name="officer_id">
          <option value="">— Tidak dicatat / vendor luar —</option>
          ${officers.building.map((o) => {
            const own = officers.floor.some((x) => x.id === o.id);
            const sel = active ? active.officer_id === o.id : own && officers.floor[0]?.id === o.id;
            return html`<option value="${o.id}" ${sel ? html`selected` : ''}>${o.full_name}${own ? ' · petugas lantai ini' : ` · ${o.floors.map((f) => f.name).join(', ')}`}</option>`;
          })}
        </select></div>` : ''}
      <div class="grid-2">
        <div class="field"><label for="h-cost">Estimasi biaya <span class="opt">(opsional)</span></label><input class="input mono" id="h-cost" name="estimated_cost" inputmode="numeric" placeholder="Rp" value="${active?.estimated_cost ? Math.round(active.estimated_cost) : ''}">
          <span class="error-text" data-error-for="estimated_cost"></span></div>
        <div class="field"><label for="h-vendor">Vendor <span class="opt">(opsional)</span></label><input class="input" id="h-vendor" name="vendor" maxlength="120" value="${active?.vendor || ''}"></div>
      </div>
      <div class="field"><label for="h-note">Catatan untuk pelapor <span class="opt">(opsional)</span></label><textarea class="textarea" id="h-note" name="note" maxlength="500" style="min-height:64px">${active?.note || ''}</textarea></div>
      <div class="error-text" data-error-for="_form"></div>
      <button class="btn btn-pri" type="submit">${active ? 'Perbarui penanganan' : 'Simpan & ubah status ke Diproses'}</button>
    </form>` : ''}
    ${can.complete ? html`<form class="panel-body" data-form="complete" novalidate style="display:grid;gap:12px;border-top:1px solid var(--line-soft)">
      <div class="label">2 · Tandai selesai diperbaiki</div>
      <p class="hint">Unggah minimal satu foto/video kondisi setelah diperbaiki. Pelapor akan diminta mengonfirmasi.</p>
      <div data-picker="perbaikan"></div>
      <div class="field"><label for="cp-note">Catatan penyelesaian <span class="opt">(opsional)</span></label><input class="input" id="cp-note" name="note" maxlength="500" placeholder="mis. Lampu proyektor diganti, sudah diuji 30 menit"></div>
      <div class="error-text" data-error-for="_form"></div>
      <button class="btn btn-acc" type="submit">${icon('check', 'i-sm')} Tandai selesai & minta konfirmasi</button>
    </form>` : ''}
  </section>`;
}

function bind(page, ctx, data, reload, opts = {}) {
  const { report: r } = data;
  const pickers = {};
  $$('[data-picker]', page).forEach((el) => {
    pickers[el.dataset.picker] = new MediaPicker(el, {
      purpose: el.dataset.picker,
      label: el.dataset.picker === 'perbaikan' ? 'Unggah bukti sudah diperbaiki' : 'Unggah foto/video kondisi terbaru',
    });
  });

  page.addEventListener('click', async (e) => {
    const lb = e.target.closest('[data-lightbox]');
    if (lb) { e.preventDefault(); lightbox(lb.dataset.lightbox, lb.dataset.kind); return; }

    const vote = e.target.closest('.vote-panel [data-vote]');
    if (vote && !vote.disabled) {
      const option = r.votes.mine === vote.dataset.vote ? null : vote.dataset.vote;
      $$('.vote-panel [data-vote]', page).forEach((b) => { b.disabled = true; });
      try {
        await api(`/reports/${r.code}/vote`, { method: 'PUT', body: { option } });
        toast(option ? 'Suara tercatat' : 'Suara dibatalkan');
      } catch (err) { toast(err.message, { error: true }); }
      reload();
      return;
    }

    const jump = e.target.closest('[data-jump]');
    if (jump) {
      e.preventDefault();
      const t = $(`#${jump.dataset.jump}`, page);
      const scroller = page.closest('.drawer-body');
      if (t && scroller) scroller.scrollTo({ top: t.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12, behavior: 'smooth' });
      else t?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'edit') {
      if (await openEditDialog(ctx, r, { canAnonymity: data.can.edit_anonymity })) reload();
      return;
    }
    if (action === 'show-reopen' || action === 'hide-reopen') {
      const f = $('[data-form=reopen]', page);
      f.hidden = action === 'hide-reopen';
      if (!f.hidden) $('textarea', f).focus();
    }
    if (action === 'show-reject' || action === 'hide-reject') {
      const f = $('[data-form=reject]', page);
      f.hidden = action === 'hide-reject';
      $('[data-action=show-reject]', page).hidden = !f.hidden;
      if (!f.hidden) $('textarea', f).focus();
    }
    const pick = e.target.closest('[data-reason]');
    if (pick) {
      const ta = $('[data-form=reject] textarea', page);
      ta.value = pick.dataset.reason;
      ta.focus();
    }
    if (action === 'follow' || action === 'unfollow') {
      try {
        await api(`/reports/${r.code}/follow`, { method: action === 'follow' ? 'PUT' : 'DELETE' });
        toast(action === 'follow' ? 'Laporan diikuti. Lihat di tab Diikuti pada Laporan Saya.' : 'Berhenti mengikuti laporan ini');
        reload();
      } catch (err) { toast(err.message, { error: true }); }
      return;
    }
    if (action === 'unmerge') {
      const ok = await confirmDialog({ title: `Pisahkan ${r.code}?`, text: `Laporan kembali berdiri sendiri dengan status seperti sebelum digabung ke ${data.merged_into?.code}.`, ok: 'Pisahkan' });
      if (!ok) return;
      try {
        await api(`/reports/${r.code}/unmerge`, { method: 'POST' });
        toast('Laporan dipisahkan dari laporan utama');
        ctx.refreshBadges();
        reload();
      } catch (err) { toast(err.message, { error: true }); }
      return;
    }
    if (action === 'show-block' || action === 'hide-block') {
      const f = $('[data-form=block]', page);
      f.hidden = action === 'hide-block';
      $('[data-action=show-block]', page).hidden = !f.hidden;
      if (!f.hidden) $('textarea', f).focus();
    }
    const bpick = e.target.closest('[data-block-reason]');
    if (bpick) {
      const ta = $('[data-form=block] textarea', page);
      ta.value = bpick.dataset.blockReason;
      ta.focus();
    }
    if (action === 'unreject') {
      const ok = await confirmDialog({ title: `Batalkan penolakan ${r.code}?`, text: 'Laporan kembali ke antrian dengan status Menunggu dan voting dibuka lagi.', ok: 'Batalkan penolakan' });
      if (!ok) return;
      try {
        await api(`/reports/${r.code}/unreject`, { method: 'POST' });
        toast('Penolakan dibatalkan. Laporan kembali ke antrian.');
        ctx.refreshBadges();
        reload();
      } catch (err) { toast(err.message, { error: true }); }
    }
    if (action === 'confirm') {
      const ok = await confirmDialog({ title: 'Konfirmasi perbaikan selesai?', text: `Laporan ${r.code} akan ditutup dengan status Selesai. Jika nanti rusak lagi, Anda tetap bisa melaporkannya kembali.`, ok: 'Ya, sudah beres' });
      if (!ok) return;
      try {
        await api(`/reports/${r.code}/followup`, { method: 'POST', body: { action: 'konfirmasi' } });
        toast('Terima kasih! Laporan ditandai selesai.');
        ctx.refreshBadges();
        reload();
      } catch (err) { toast(err.message, { error: true }); }
    }
    if (action === 'delete') {
      const ok = await confirmDialog({ title: `Hapus laporan ${r.code}?`, text: 'Laporan, komentar, voting, dan seluruh foto/video buktinya dihapus permanen.', ok: 'Hapus permanen', danger: true });
      if (!ok) return;
      try {
        await api(`/reports/${r.code}`, { method: 'DELETE' });
        toast(`Laporan ${r.code} dihapus`);
        ctx.refreshBadges();
        if (opts.onDeleted) opts.onDeleted(r.code);
        else ctx.go(ctx.isAdmin ? '/admin' : '/laporan-saya');
      } catch (err) { toast(err.message, { error: true }); }
    }
    const del = e.target.closest('[data-del-comment]');
    if (del) {
      const ok = await confirmDialog({ title: 'Hapus komentar?', text: 'Komentar akan dihapus permanen.', ok: 'Hapus', danger: true });
      if (!ok) return;
      try { await api(`/comments/${del.dataset.delComment}`, { method: 'DELETE' }); reload(); } catch (err) { toast(err.message, { error: true }); }
    }
  });

  // Komentar
  $('[data-form=comment]', page)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = form.body.value.trim();
    if (!body) { showFieldError(form, { message: 'Komentar tidak boleh kosong', details: { field: 'body' } }); return; }
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Mengirim…');
    try {
      await api(`/reports/${r.code}/comments`, { method: 'POST', body: { body } });
      await reload();
      toast('Komentar terkirim');
    } catch (err) { setBusy(btn, false); showFieldError(form, err) || toast(err.message, { error: true }); }
  });

  // Laporan ulang
  $('[data-form=reopen]', page)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const note = form.note.value.trim();
    if (note.length < 5) { showFieldError(form, { message: 'Jelaskan kerusakan yang masih terjadi (min. 5 karakter)', details: { field: 'note' } }); return; }
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Mengirim…');
    try {
      const media = await pickers.laporan_ulang.upload();
      await api(`/reports/${r.code}/followup`, { method: 'POST', body: { action: 'laporkan_ulang', note, media } });
      toast('Laporan dibuka kembali dan masuk antrian admin.');
      ctx.refreshBadges();
      reload();
    } catch (err) {
      setBusy(btn, false);
      if (err.details?.field === 'media') pickers.laporan_ulang.setError(err.message);
      else if (!showFieldError(form, err)) toast(err.message, { error: true });
    }
  });

  // Admin: gabungkan laporan ganda
  $('[data-form=merge]', page)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const into = form.into.value;
    const ok = await confirmDialog({
      title: `Gabungkan ${r.code} ke ${into}?`,
      text: `${r.code} berstatus Digabung dan tidak tampil lagi di Beranda. Pelapornya tetap bisa memantau perbaikan lewat ${into}. Bisa dipisahkan lagi kapan saja.`,
      ok: 'Gabungkan',
    });
    if (!ok) return;
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Menggabungkan…');
    try {
      await api(`/reports/${r.code}/merge`, { method: 'POST', body: { into, note: form.note.value } });
      toast(`${r.code} digabung ke ${into}`);
      ctx.refreshBadges();
      reload();
    } catch (err) { setBusy(btn, false); $('[data-error-for=_form]', form).textContent = err.message; }
  });

  // Admin: blokir pelapor
  $('[data-form=block]', page)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const reason = form.reason.value.trim();
    if (reason.length < 5) { showFieldError(form, { message: 'Tulis alasan blokir (min. 5 karakter)', details: { field: 'reason' } }); return; }
    const u = data.reporter_info;
    const ok = await confirmDialog({
      title: `Blokir ${u.full_name}?`,
      text: `Akun @${u.username} tidak bisa masuk lagi dan sesinya langsung berakhir. Admin bisa membuka blokir dari menu Pengguna.`,
      ok: 'Blokir akun', danger: true,
    });
    if (!ok) return;
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Memblokir…');
    try {
      const res = await api(`/admin/users/${u.id}/block`, { method: 'POST', body: { reason, reject_open: form.reject_open.checked } });
      toast(`${u.full_name} diblokir${res.rejected.length ? `, ${res.rejected.length} laporan ditolak` : ''}`);
      ctx.refreshBadges();
      reload();
    } catch (err) { setBusy(btn, false); if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message; }
  });

  // Admin: tolak laporan
  $('[data-form=reject]', page)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const reason = form.reason.value.trim();
    if (reason.length < 5) { showFieldError(form, { message: 'Tulis alasan penolakan (min. 5 karakter)', details: { field: 'reason' } }); return; }
    const ok = await confirmDialog({ title: `Tolak laporan ${r.code}?`, text: `Pelapor akan melihat alasan: “${reason}”. Penolakan bisa dibatalkan nanti.`, ok: 'Tolak laporan', danger: true });
    if (!ok) return;
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Menolak…');
    try {
      await api(`/reports/${r.code}/reject`, { method: 'POST', body: { reason } });
      toast(`Laporan ${r.code} ditolak`);
      ctx.refreshBadges();
      reload();
    } catch (err) {
      setBusy(btn, false);
      if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message;
    }
  });

  // Admin: penanganan
  const hf = $('[data-form=handling]', page);
  if (hf) {
    const sync = () => {
      const method = hf.method.value;
      $('[data-servis]', hf).hidden = method !== 'SERVIS';
      $('[data-eta-label]', hf).textContent = method === 'SERVIS' ? 'Estimasi selesai' : 'Estimasi tiba';
      const dur = hf.querySelector('[name=service_duration]:checked')?.value;
      $('[data-custom]', hf).hidden = dur !== 'custom';
    };
    // Estimasi selesai otomatis = mulai + durasi preset (masih bisa diubah manual)
    const autoEta = () => {
      if (hf.method.value !== 'SERVIS') return;
      const dur = hf.querySelector('[name=service_duration]:checked')?.value;
      const days = { '1-2_hari': 2, '3-7_hari': 7, '1-2_minggu': 14, '2-4_minggu': 28 }[dur] || Number(hf.service_days.value) || 0;
      if (!days || !hf.started_on.value) return;
      const d = new Date(`${hf.started_on.value}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + days);
      hf.estimated_done_on.value = d.toISOString().slice(0, 10);
    };
    hf.addEventListener('change', (e) => {
      sync();
      if (['service_duration', 'started_on', 'service_days', 'method'].includes(e.target.name)) autoEta();
    });
    sync();
    if (!hf.estimated_done_on.value) autoEta();
    hf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(hf));
      if (fd.method !== 'SERVIS') { delete fd.service_duration; delete fd.service_days; }
      const btn = $('button[type=submit]', hf);
      setBusy(btn, true, 'Menyimpan…');
      try {
        await api(`/reports/${r.code}/handling`, { method: 'PUT', body: fd });
        toast(fd.method === 'SERVIS' ? 'Penanganan servis disimpan' : 'Penanganan beli baru disimpan');
        ctx.refreshBadges();
        reload();
      } catch (err) {
        setBusy(btn, false);
        if (!showFieldError(hf, err)) $('[data-error-for=_form]', hf).textContent = err.message;
      }
    });
  }

  // Admin: tandai selesai + bukti
  const cf = $('[data-form=complete]', page);
  cf?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err0 = $('[data-error-for=_form]', cf);
    err0.textContent = '';
    if (!pickers.perbaikan.count) { pickers.perbaikan.setError('Unggah minimal satu foto/video bukti perbaikan'); return; }
    const btn = $('button[type=submit]', cf);
    setBusy(btn, true, 'Mengunggah bukti…');
    try {
      const media = await pickers.perbaikan.upload();
      await api(`/reports/${r.code}/complete`, { method: 'POST', body: { note: cf.note.value, media } });
      toast('Ditandai selesai. Menunggu konfirmasi pelapor.');
      ctx.refreshBadges();
      reload();
    } catch (err) {
      setBusy(btn, false);
      if (err.details?.field === 'media') pickers.perbaikan.setError(err.message);
      else err0.textContent = err.message;
    }
  });
}
