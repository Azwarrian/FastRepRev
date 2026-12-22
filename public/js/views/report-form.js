// Lapor Fasilitas: lokasi bertingkat -> detail kerusakan -> bukti foto/video -> identitas publik.
import { api } from '../api.js';
import { MediaPicker } from '../media-picker.js';
import {
  $, STATUS, URGENCY, fmtDate, html, icon, mount, relTime, setBusy, showFieldError, statusBadge, toHTML, toast, todayISO,
} from '../ui.js';

const OTHER = '__other';

export async function render(page, ctx, _params, alive) {
  const meta = await ctx.meta();
  if (!alive()) return;
  // Hanya lokasi & barang aktif yang bisa dipilih (admin menerima data lengkap untuk Master Lokasi)
  const on = (x) => x.is_active !== false;
  const buildings = meta.buildings.filter(on).map((b) => ({
    ...b,
    floors: b.floors.filter(on).map((f) => ({ ...f, rooms: f.rooms.filter(on).map((r) => ({ ...r, assets: r.assets.filter(on) })) })),
  }));
  const u = ctx.user;

  mount(page, html`
    <div class="page-head">
      <div><h1>Lapor Fasilitas</h1><p>Isi empat bagian di bawah. Laporan langsung tampil di Beranda dan masuk antrian sarpras.</p></div>
      <a class="btn btn-ghost" href="#/laporan-saya">${icon('list', 'i-sm')} Lihat laporan saya</a>
    </div>
    <form class="form-layout" novalidate>
      <div>
        <section class="fsec">
          <div class="fsec-head"><span class="step">01</span><div><h2>Lokasi & barang</h2><p>Pilih berurutan dari gedung sampai barang yang rusak.</p></div></div>
          <div class="fsec-body">
            <div class="grid-4">
              <div class="field"><label for="f-building">Gedung / area</label>
                <select class="select" id="f-building" name="building_id" required>
                  <option value="">Pilih gedung…</option>
                  ${buildings.map((b) => html`<option value="${b.id}">${b.name}</option>`)}
                </select></div>
              <div class="field"><label for="f-floor">Lantai</label><select class="select" id="f-floor" name="floor_id" disabled><option value="">—</option></select></div>
              <div class="field"><label for="f-room">Ruangan / titik</label><select class="select" id="f-room" name="room_id" disabled><option value="">—</option></select>
                <span class="error-text" data-error-for="room_id"></span></div>
              <div class="field"><label for="f-asset">Barang / fasilitas</label><select class="select" id="f-asset" name="asset_id" disabled><option value="">—</option></select>
                <span class="error-text" data-error-for="asset_id"></span></div>
            </div>
            <div class="grid-2" id="other-item" hidden>
              <div class="field"><label for="f-item">Nama barang/fasilitas</label>
                <input class="input" id="f-item" name="item_name" maxlength="80" placeholder="mis. Tirai jendela sisi utara">
                <span class="error-text" data-error-for="item_name"></span></div>
              <div class="field"><label for="f-cat">Kategori</label>
                <select class="select" id="f-cat" name="category_id"><option value="">Pilih kategori…</option>
                  ${meta.categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select>
                <span class="error-text" data-error-for="category_id"></span></div>
            </div>
            <div class="loc-preview" id="loc-preview">${icon('map', 'i-sm')}<span>Lokasi belum lengkap</span></div>
            <div id="dupe" aria-live="polite"></div>
          </div>
        </section>

        <section class="fsec">
          <div class="fsec-head"><span class="step">02</span><div><h2>Kerusakan</h2><p>Kapan terjadi, seberapa mendesak, dan apa gejalanya.</p></div></div>
          <div class="fsec-body">
            <div class="grid-2">
              <div class="field"><label for="f-date">Tanggal kerusakan</label>
                <input class="input" type="date" id="f-date" name="damaged_on" value="${todayISO()}" max="${todayISO()}" required>
                <span class="error-text" data-error-for="damaged_on"></span></div>
              <div class="field"><span class="label">Tingkat urgensi</span>
                <div class="seg" role="radiogroup" aria-label="Tingkat urgensi">
                  ${['rendah', 'sedang', 'tinggi'].map((v) => html`<label><input type="radio" name="urgency" value="${v}" ${v === 'sedang' ? html`checked` : ''}>${URGENCY[v]}</label>`)}
                </div>
                <span class="hint">Tinggi: membahayakan atau menghentikan kegiatan.</span></div>
            </div>
            <div class="field"><label for="f-desc">Deskripsi kerusakan <span class="opt">(wajib bila tanpa foto/video)</span></label>
              <textarea class="textarea" id="f-desc" name="description" maxlength="600" placeholder="Contoh: proyektor menyala lalu mati setelah ±2 menit, lampu indikator berkedip merah."></textarea>
              <div class="counter"><span id="desc-count">0</span>/600</div>
              <span class="error-text" data-error-for="description"></span></div>
          </div>
        </section>

        <section class="fsec">
          <div class="fsec-head"><span class="step">03</span><div><h2>Bukti foto & video</h2><p>Foto memperlihatkan kondisi; video membantu untuk bunyi, kedipan, atau kebocoran.</p></div></div>
          <div class="fsec-body"><div id="picker"></div></div>
        </section>

        <section class="fsec">
          <div class="fsec-head"><span class="step">04</span><div><h2>Tampil di Beranda sebagai</h2><p>Admin tetap dapat melihat pelapor untuk tindak lanjut.</p></div></div>
          <div class="fsec-body">
            <div class="choice" role="radiogroup">
              <label><input type="radio" name="identity" value="named" checked><b>${u.full_name}</b><small>Nama Anda tampil di laporan dan riwayat.</small></label>
              <label><input type="radio" name="identity" value="anon"><b>Anonim</b><small>Pengguna lain hanya melihat “Anonim”.</small></label>
            </div>
          </div>
        </section>
      </div>

      <aside class="aside-sticky">
        <div class="panel summary">
          <div class="panel-head"><h3>Ringkasan laporan</h3></div>
          <div class="panel-body"><dl id="summary"></dl></div>
          <div class="panel-body" style="border-top:1px solid var(--line-soft);display:grid;gap:8px">
            <div class="error-text" data-error-for="_form" role="alert"></div>
            <button class="btn btn-pri btn-lg btn-block" type="submit">${icon('upload', 'i-sm')} Kirim laporan</button>
            <span class="hint">Dengan mengirim, laporan tampil di Beranda untuk semua pengguna.</span>
          </div>
        </div>
      </aside>
    </form>`);

  const form = $('form', page);
  const picker = new MediaPicker($('#picker', page), { purpose: 'laporan' });
  const sel = {
    building: $('#f-building', form), floor: $('#f-floor', form), room: $('#f-room', form), asset: $('#f-asset', form),
  };
  const fill = (select, list, placeholder, extra = '') => {
    select.innerHTML = toHTML(html`<option value="">${placeholder}</option>${list.map((x) => html`<option value="${x.id}">${x.label}</option>`)}${extra}`);
    select.disabled = !list.length && !extra;
  };
  const cur = () => {
    const b = buildings.find((x) => String(x.id) === sel.building.value);
    const f = b?.floors.find((x) => String(x.id) === sel.floor.value);
    const r = f?.rooms.find((x) => String(x.id) === sel.room.value);
    const a = r?.assets.find((x) => String(x.id) === sel.asset.value);
    return { b, f, r, a, other: sel.asset.value === OTHER };
  };

  sel.building.addEventListener('change', () => {
    const { b } = cur();
    fill(sel.floor, (b?.floors || []).map((f) => ({ id: f.id, label: f.name })), b ? 'Pilih lantai…' : '—');
    fill(sel.room, [], '—'); fill(sel.asset, [], '—');
    if (b?.floors.length === 1) { sel.floor.value = b.floors[0].id; sel.floor.dispatchEvent(new Event('change')); }
    update();
  });
  sel.floor.addEventListener('change', () => {
    const { f } = cur();
    fill(sel.room, (f?.rooms || []).map((r) => ({ id: r.id, label: r.code && r.code !== r.name ? `${r.name} (${r.code})` : r.name })), f ? 'Pilih ruangan…' : '—');
    fill(sel.asset, [], '—');
    update();
  });
  sel.room.addEventListener('change', () => {
    const { r } = cur();
    if (r) fill(sel.asset, r.assets.map((a) => ({ id: a.id, label: a.name })), r.assets.length ? 'Pilih barang…' : 'Ketik barang di bawah', html`<option value="${OTHER}">Barang lain (ketik manual)…</option>`);
    else fill(sel.asset, [], '—');
    if (r && !r.assets.length) sel.asset.value = OTHER;
    update();
  });
  sel.asset.addEventListener('change', update);
  form.addEventListener('input', update);
  form.addEventListener('change', (e) => { if (e.target.name === 'identity' || e.target.name === 'urgency') update(); });
  picker.el.addEventListener('click', () => setTimeout(update, 50));
  picker.input.addEventListener('change', () => setTimeout(update, 300));

  // ---- Laporan ganda: cek laporan aktif untuk barang yang sama begitu barangnya jelas ----
  let dupeKey = '';
  let dupeTimer = 0;
  let dupe = { mine: [], others: [] };
  function checkDupes() {
    const { r, a, other } = cur();
    const name = other ? $('#f-item', form).value.trim() : '';
    const key = r && (a || name.length >= 3) ? `${r.id}:${a ? `a${a.id}` : name.toLowerCase()}` : '';
    if (key === dupeKey) return;
    dupeKey = key;
    clearTimeout(dupeTimer);
    if (!key) { dupe = { mine: [], others: [] }; drawDupes(); return; }
    dupeTimer = setTimeout(async () => {
      try {
        const res = await api('/reports-similar', { query: { room_id: r.id, asset_id: a?.id, item_name: a ? undefined : name } });
        if (key !== dupeKey) return;
        dupe = res;
        drawDupes();
      } catch { /* pengecekan opsional; formulir tetap bisa dipakai */ }
    }, a ? 0 : 500);
  }
  function drawDupes() {
    const box = $('#dupe', form);
    const { a, other } = cur();
    const item = a?.name || (other ? $('#f-item', form).value.trim() : '');
    if (dupe.mine.length) {
      const m = dupe.mine[0];
      mount(box, html`<div class="dupe dupe-mine">
        <div class="dupe-head">${icon('alert', 'i-sm')}<div><b>Anda sudah melaporkan ${item} di ruangan ini</b>
          <p>Laporan <a href="#/laporan/${m.code}" class="num">${m.code}</a> masih ${STATUS[m.status]?.toLowerCase() || m.status}. Tambahkan foto atau info terbaru lewat komentar di laporan itu, tidak perlu laporan baru.</p></div></div>
        <div class="dupe-actions"><a class="btn btn-pri btn-sm" href="#/laporan/${m.code}">${icon('message', 'i-sm')} Buka laporan ${m.code}</a></div>
      </div>`);
      return;
    }
    if (!dupe.others.length) { mount(box, ''); return; }
    mount(box, html`<div class="dupe">
      <div class="dupe-head">${icon('layers', 'i-sm')}<div><b>${item} di ruangan ini sudah dilaporkan</b>
        <p>Dukung laporan yang ada supaya sarpras tahu banyak yang terdampak. Kerusakannya berbeda? Lanjutkan mengisi formulir.</p></div></div>
      <ul class="dupe-list">${dupe.others.map((x) => html`<li>
        <div class="dupe-info">
          <span class="dupe-line"><a href="#/laporan/${x.code}" class="num rcode">${x.code}</a>${statusBadge(x.status)}</span>
          <small>${x.reporter_display} · ${relTime(x.created_at)} · <span class="num">${x.vote_segera}</span> dukungan${x.also_reported ? html` · juga dilaporkan <span class="num">${x.also_reported}</span> orang` : ''}</small>
        </div>
        ${x.following && x.my_vote === 'segera'
          ? html`<span class="dupe-done">${icon('check', 'i-sm')} Anda mendukung</span>`
          : html`<button type="button" class="btn btn-sm btn-acc" data-support="${x.code}">${icon('zap', 'i-sm')} Dukung laporan ini</button>`}
      </li>`)}</ul>
    </div>`);
  }
  form.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-support]');
    if (!b) return;
    setBusy(b, true, 'Mengirim…');
    try {
      await api(`/reports/${b.dataset.support}/support`, { method: 'POST' });
      const x = dupe.others.find((o) => o.code === b.dataset.support);
      if (x) { x.following = true; x.my_vote = 'segera'; x.vote_segera += 1; }
      drawDupes();
      toast(`Dukungan terkirim. ${b.dataset.support} kini ada di tab Diikuti pada Laporan Saya.`);
    } catch (err) { setBusy(b, false); toast(err.message, { error: true }); }
  });

  function update() {
    checkDupes();
    const { b, f, r, a, other } = cur();
    $('#other-item', form).hidden = !other;
    const preview = $('#loc-preview', form);
    const itemName = a?.name || (other ? $('#f-item', form).value.trim() : '');
    const complete = b && f && r && itemName;
    preview.classList.toggle('ok', Boolean(complete));
    mount(preview, html`${icon(complete ? 'check' : 'map', 'i-sm')}<span>${b ? [b.name, f?.name, r?.name, itemName].filter(Boolean).join('  ›  ') : 'Lokasi belum lengkap'}</span>`);
    $('#desc-count', form).textContent = $('#f-desc', form).value.length;

    const cat = a ? meta.categories.find((c) => c.id === a.category_id)?.name : (other ? $('#f-cat', form).selectedOptions[0]?.textContent : '');
    const fd = new FormData(form);
    mount($('#summary', page), html`
      <dt>Barang</dt><dd>${itemName || '—'}</dd>
      <dt>Kategori</dt><dd>${cat && !cat.startsWith('Pilih') ? cat : '—'}</dd>
      <dt>Lokasi</dt><dd>${r ? `${b.code === 'LAMA' ? b.name : `Gedung ${b.code}`} › ${f.name} › ${r.name}` : '—'}</dd>
      <dt>Tanggal</dt><dd>${fd.get('damaged_on') ? fmtDate(fd.get('damaged_on')) : '—'}</dd>
      <dt>Urgensi</dt><dd>${URGENCY[fd.get('urgency')]}</dd>
      <dt>Bukti</dt><dd>${picker.count ? `${picker.items.filter((i) => i.kind === 'image').length} foto · ${picker.items.filter((i) => i.kind === 'video').length} video` : 'Belum ada'}</dd>
      <dt>Tampil sebagai</dt><dd>${fd.get('identity') === 'anon' ? 'Anonim' : u.full_name}</dd>`);
  }
  update();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formErr = $('[data-error-for=_form]', form);
    formErr.textContent = '';
    const { r, a, other } = cur();
    const fd = new FormData(form);
    const fieldErr = (field, message) => { showFieldError(form, { message, details: { field } }); formErr.textContent = message; };
    if (!r) return fieldErr('room_id', 'Pilih gedung, lantai, dan ruangan terlebih dahulu');
    if (!a && !other) return fieldErr('asset_id', 'Pilih barang/fasilitas yang rusak');
    if (other && fd.get('item_name').trim().length < 2) return fieldErr('item_name', 'Tulis nama barang/fasilitas');
    if (other && !fd.get('category_id')) return fieldErr('category_id', 'Pilih kategori barang');
    if (!picker.count && !fd.get('description').trim()) return fieldErr('description', 'Lampirkan foto/video atau tulis deskripsi kerusakan');
    if (picker.error) { formErr.textContent = picker.error; return; }

    const btn = $('button[type=submit]', form);
    setBusy(btn, true, picker.count ? 'Mengunggah bukti…' : 'Mengirim…');
    try {
      const media = await picker.upload();
      setBusy(btn, false); setBusy(btn, true, 'Menyimpan laporan…');
      const body = {
        room_id: r.id,
        asset_id: a ? a.id : null,
        item_name: other ? fd.get('item_name') : undefined,
        category_id: other ? Number(fd.get('category_id')) : undefined,
        damaged_on: fd.get('damaged_on'),
        urgency: fd.get('urgency'),
        description: fd.get('description'),
        is_anonymous: fd.get('identity') === 'anon',
        media,
      };
      const { code } = await api('/reports', { method: 'POST', body });
      toast(`Laporan ${code} terkirim. Pantau statusnya di Laporan Saya.`);
      ctx.refreshBadges();
      ctx.go(`/laporan/${code}`);
    } catch (err) {
      setBusy(btn, false);
      if (err.details?.code) { dupeKey = ''; checkDupes(); }
      if (err.details?.field === 'media') picker.setError(err.message);
      if (!showFieldError(form, err) || err.details?.field === 'media') formErr.textContent = err.message;
    }
  });
}
