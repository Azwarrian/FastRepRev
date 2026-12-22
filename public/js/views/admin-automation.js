// Admin · Otomasi: laporan "Perlu konfirmasi" yang tidak dikonfirmasi pelapor dalam 7 hari
// otomatis berstatus Selesai (laporan tetap tersimpan). Jadwal berjalan di database (pg_cron) tiap jam;
// halaman ini menampilkan aturan, laporan yang mendekati tenggat, dan riwayat penutupan otomatis.
import { api } from '../api.js';
import {
  $, confirmDialog, emptyState, errorState, fmtDateTime, html, icon, mount, relTime, setBusy, statusBadge, toast,
} from '../ui.js';

const DAY = 86400000;

function remaining(at) {
  const ms = new Date(at).getTime() - Date.now();
  if (ms <= 0) return { text: 'Lewat tenggat, ditutup pada jalan berikutnya', cls: 'due-over' };
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / 3600000);
  if (days >= 1) return { text: `Sisa ${days} hari${hours ? ` ${hours} jam` : ''}`, cls: days <= 1 ? 'due-soon' : '' };
  return { text: `Sisa ${Math.max(1, hours)} jam`, cls: 'due-soon' };
}

export async function render(page, ctx, _p, alive) {
  mount(page, html`
    <div class="page-head">
      <div><h1>Otomasi</h1><p>Aturan yang berjalan sendiri supaya laporan tidak menggantung menunggu pelapor.</p></div>
      <button class="btn btn-pri" data-action="run">${icon('zap', 'i-sm')} Jalankan sekarang</button>
    </div>
    <div id="auto"><div class="panel"><div class="state"><span class="btn btn-ghost"><span class="spin"></span></span>Memuat otomasi…</div></div></div>`);
  const box = $('#auto', page);
  let data = null;

  async function load() {
    try {
      data = await api('/admin/automation');
      if (!alive()) return;
      draw();
    } catch (err) {
      mount(box, html`<div class="panel">${errorState(err)}</div>`);
      $('[data-action=retry]', box)?.addEventListener('click', load);
    }
  }

  function draw() {
    const { rule, schedule, last_run: last, due, runs, closed } = data;
    const overdue = due.filter((d) => d.overdue).length;
    const scheduleText = schedule.scheduled && schedule.active
      ? 'Aktif · diperiksa otomatis setiap jam'
      : 'Jadwal otomatis belum aktif di database ini · gunakan “Jalankan sekarang”';

    mount(box, html`
      <section class="panel rule-card">
        <div class="rule-main">
          <span class="rule-ic">${icon('zap')}</span>
          <div>
            <h2>Konfirmasi otomatis setelah <span class="num">${rule.days}</span> hari</h2>
            <p>Bila admin sudah menandai perbaikan selesai tetapi pelapor tidak mengonfirmasi atau melaporkan ulang dalam
              <b><span class="num">${rule.days}</span> hari</b>, status laporan berubah sendiri menjadi Selesai.
              Laporan, foto, komentar, dan riwayatnya tetap tersimpan, dan siapa pun masih bisa melaporkan kembali bila rusak lagi.</p>
            <div class="rule-flow" aria-label="Perubahan status">${statusBadge(rule.from_status)}
              <span class="rule-arrow">${icon('chevronRight', 'i-sm')}<small><span class="num">${rule.days}</span> hari tanpa respons</small></span>
              ${statusBadge(rule.to_status)}</div>
          </div>
        </div>
        <dl class="rule-facts">
          <div><dt>Jadwal</dt><dd class="dd-live"><span class="dot-live ${schedule.scheduled && schedule.active ? 'on' : ''}"></span><span>${scheduleText}</span></dd></div>
          <div><dt>Terakhir diperiksa</dt><dd>${last?.last_run_at
            ? html`<span title="${fmtDateTime(last.last_run_at)}">${relTime(last.last_run_at)}</span> <span class="muted">· ${last.last_trigger === 'manual' ? 'manual' : 'terjadwal'}</span>`
            : html`<span class="muted">Belum pernah</span>`}</dd></div>
          <div><dt>Tercatat di riwayat sebagai</dt><dd>Sistem</dd></div>
        </dl>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>Menunggu konfirmasi pelapor</h2>
          <span class="sub"><span class="num">${due.length}</span> laporan${overdue ? html` · <b class="due-over"><span class="num">${overdue}</span> lewat tenggat</b>` : ''}</span></div>
        ${due.length ? html`<div class="table-wrap"><table class="table">
          <thead><tr><th>Laporan</th><th>Pelapor</th><th>Ditandai selesai admin</th><th>Otomatis selesai</th></tr></thead>
          <tbody>${due.map((d) => {
            const rem = remaining(d.auto_close_at);
            return html`<tr class="clickable" data-code="${d.code}" tabindex="0">
              <td class="item"><b>${d.item_name}</b><small><span class="num">${d.code}</span> · ${d.location}</small></td>
              <td>${d.reporter}</td>
              <td><span class="num">${fmtDateTime(d.waiting_since)}</span></td>
              <td><span class="num">${fmtDateTime(d.auto_close_at)}</span><small class="due ${rem.cls}">${rem.text}</small></td>
            </tr>`;
          })}</tbody></table></div>`
          : emptyState('Tidak ada laporan yang menunggu konfirmasi', 'Laporan yang ditandai selesai oleh admin akan muncul di sini bersama tenggatnya.')}
      </section>

      <div class="grid-2 auto-grid">
        <section class="panel">
          <div class="panel-head"><h2>Ditutup otomatis</h2><span class="sub">terbaru</span></div>
          ${closed.length ? html`<ul class="auto-list">${closed.map((c) => html`<li>
              <a href="#/laporan/${c.code}"><b>${c.item_name}</b><small><span class="num">${c.code}</span></small></a>
              <time class="num" datetime="${c.at}" title="${fmtDateTime(c.at)}">${relTime(c.at)}</time></li>`)}</ul>`
            : html`<div class="panel-body"><p class="muted">Belum ada laporan yang ditutup otomatis.</p></div>`}
        </section>
        <section class="panel">
          <div class="panel-head"><h2>Riwayat jalan</h2><span class="sub">yang menutup laporan atau dijalankan manual</span></div>
          ${runs.length ? html`<ul class="auto-list">${runs.map((r) => html`<li>
              <div><b>${r.closed_count ? html`<span class="num">${r.closed_count}</span> laporan ditutup` : 'Tidak ada yang ditutup'}</b>
                <small>${r.trigger === 'manual' ? `Manual${r.by ? ` oleh ${r.by}` : ''}` : 'Terjadwal'}${r.codes.length ? html` · <span class="num">${r.codes.join(', ')}</span>` : ''}</small></div>
              <time class="num" datetime="${r.ran_at}" title="${fmtDateTime(r.ran_at)}">${relTime(r.ran_at)}</time></li>`)}</ul>`
            : html`<div class="panel-body"><p class="muted">Belum ada riwayat.</p></div>`}
        </section>
      </div>`);

    box.querySelectorAll('tr[data-code]').forEach((tr) => {
      const go = () => ctx.go(`/laporan/${tr.dataset.code}`);
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  $('[data-action=run]', page).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const n = data ? data.due.filter((d) => d.overdue).length : 0;
    const ok = await confirmDialog({
      title: 'Jalankan otomasi sekarang?',
      text: n ? `${n} laporan yang sudah lewat ${data.rule.days} hari akan berubah menjadi Selesai.`
        : `Belum ada laporan yang lewat ${data?.rule.days ?? 7} hari, jadi tidak ada yang berubah. Pemeriksaan tetap dicatat.`,
      ok: 'Jalankan',
    });
    if (!ok) return;
    setBusy(btn, true, 'Menjalankan…');
    try {
      const res = await api('/admin/automation/run', { method: 'POST' });
      toast(res.closed ? `${res.closed} laporan ditandai Selesai otomatis` : 'Selesai diperiksa, tidak ada laporan yang lewat tenggat');
      ctx.refreshBadges();
      await load();
    } catch (err) { toast(err.message, { error: true }); }
    setBusy(btn, false);
  });

  await load();
}
