// Dialog "Edit laporan" (ikon pensil): koreksi lokasi/barang, tanggal, urgensi, deskripsi, dan (khusus pelapor)
// tampilan identitas. Pelapor bisa mengedit selama status Menunggu; admin kapan saja.
// Resolve true bila tersimpan.
import { api } from './api.js';
import {
  $, URGENCY, html, icon, mount, setBusy, showFieldError, toHTML, toast, todayISO,
} from './ui.js';

const OTHER = '__other';

export async function openEditDialog(ctx, report, { canAnonymity = false } = {}) {
  const meta = await ctx.meta();
  // Hanya lokasi & barang aktif, kecuali yang sedang dipakai laporan ini (supaya data lama tetap terpilih)
  const keep = (x, id) => x.is_active !== false || x.id === id;
  const buildings = meta.buildings.filter((b) => keep(b, report.building_id)).map((b) => ({
    ...b,
    floors: b.floors.filter((f) => keep(f, report.floor_id)).map((f) => ({
      ...f,
      rooms: f.rooms.filter((r) => keep(r, report.room_id)).map((r) => ({ ...r, assets: r.assets.filter((a) => keep(a, report.asset_id)) })),
    })),
  }));
  const isAdmin = ctx.isAdmin;

  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal modal-wide modal-form';
    d.setAttribute('aria-labelledby', 'ed-title');
    mount(d, html`<form novalidate>
      <div class="mhead">
        <span class="mhead-ic">${icon('edit', 'i-sm')}</span>
        <div><h3 id="ed-title">Edit laporan <span class="num">${report.code}</span></h3>
          <p>${isAdmin && !report.is_mine ? 'Koreksi sebagai admin. Perubahan tercatat di riwayat laporan dan terlihat oleh pelapor.'
            : 'Perbaiki data yang keliru. Perubahan tercatat di riwayat laporan.'}</p></div>
        <button type="button" class="btn btn-ghost btn-sm mclose" data-close aria-label="Tutup">${icon('x', 'i-sm')}</button>
      </div>
      <div class="mbody form-stack">
        <fieldset class="efs"><legend>Lokasi & barang</legend>
          <div class="grid-2">
            <div class="field"><label for="ed-building">Gedung / area</label><select class="select" id="ed-building"></select></div>
            <div class="field"><label for="ed-floor">Lantai</label><select class="select" id="ed-floor"></select></div>
            <div class="field"><label for="ed-room">Ruangan / titik</label><select class="select" id="ed-room" name="room_id"></select>
              <span class="error-text" data-error-for="room_id"></span></div>
            <div class="field"><label for="ed-asset">Barang / fasilitas</label><select class="select" id="ed-asset" name="asset_id"></select>
              <span class="error-text" data-error-for="asset_id"></span></div>
          </div>
          <div class="grid-2" data-other hidden>
            <div class="field"><label for="ed-item">Nama barang/fasilitas</label>
              <input class="input" id="ed-item" name="item_name" maxlength="80" value="${report.asset_id ? '' : report.item_name}">
              <span class="error-text" data-error-for="item_name"></span></div>
            <div class="field"><label for="ed-cat">Kategori</label>
              <select class="select" id="ed-cat" name="category_id"><option value="">Pilih kategori…</option>
                ${meta.categories.map((c) => html`<option value="${c.id}" ${!report.asset_id && c.id === report.category_id ? html`selected` : ''}>${c.name}</option>`)}</select>
              <span class="error-text" data-error-for="category_id"></span></div>
          </div>
        </fieldset>
        <fieldset class="efs"><legend>Kerusakan</legend>
          <div class="grid-2">
            <div class="field"><label for="ed-date">Tanggal kerusakan</label>
              <input class="input" type="date" id="ed-date" name="damaged_on" value="${report.damaged_on}" max="${todayISO()}" required>
              <span class="error-text" data-error-for="damaged_on"></span></div>
            <div class="field"><span class="label">Tingkat urgensi</span>
              <div class="seg" role="radiogroup" aria-label="Tingkat urgensi">
                ${['rendah', 'sedang', 'tinggi'].map((v) => html`<label><input type="radio" name="urgency" value="${v}" ${v === report.urgency ? html`checked` : ''}>${URGENCY[v]}</label>`)}
              </div></div>
          </div>
          <div class="field"><label for="ed-desc">Deskripsi kerusakan ${report.media_count ? html`<span class="opt">(opsional)</span>` : ''}</label>
            <textarea class="textarea" id="ed-desc" name="description" maxlength="600">${report.description || ''}</textarea>
            <span class="error-text" data-error-for="description"></span></div>
        </fieldset>
        ${canAnonymity ? html`<fieldset class="efs"><legend>Tampil di Beranda sebagai</legend>
          <div class="choice" role="radiogroup">
            <label><input type="radio" name="identity" value="named" ${report.is_anonymous ? '' : html`checked`}><b>${ctx.user.full_name}</b><small>Nama Anda tampil.</small></label>
            <label><input type="radio" name="identity" value="anon" ${report.is_anonymous ? html`checked` : ''}><b>Anonim</b><small>Pengguna lain melihat “Anonim”.</small></label>
          </div></fieldset>` : ''}
        ${isAdmin ? html`<div class="field"><label for="ed-reason">Alasan koreksi <span class="opt">(opsional, tampil di riwayat)</span></label>
          <input class="input" id="ed-reason" name="reason" maxlength="200" placeholder="mis. Ruangan salah pilih, seharusnya Lab Komputer 2"></div>` : ''}
        <p class="hint">Foto/video bukti tidak bisa diganti. Tambahkan bukti terbaru lewat komentar bila perlu.</p>
        <div class="error-text" data-error-for="_form" role="alert"></div>
      </div>
      <div class="mfoot"><button type="button" class="btn" data-close>Batal</button>
        <button type="submit" class="btn btn-pri">${icon('check', 'i-sm')} Simpan perubahan</button></div>
    </form>`);
    document.body.appendChild(d);

    const form = $('form', d);
    const sel = { building: $('#ed-building', d), floor: $('#ed-floor', d), room: $('#ed-room', d), asset: $('#ed-asset', d) };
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
    const fillFloors = () => { const { b } = cur(); fill(sel.floor, (b?.floors || []).map((f) => ({ id: f.id, label: f.name })), b ? 'Pilih lantai…' : '—'); };
    const fillRooms = () => {
      const { f } = cur();
      fill(sel.room, (f?.rooms || []).map((r) => ({ id: r.id, label: r.code && r.code !== r.name ? `${r.name} (${r.code})` : r.name })), f ? 'Pilih ruangan…' : '—');
    };
    const fillAssets = () => {
      const { r } = cur();
      if (r) fill(sel.asset, r.assets.map((a) => ({ id: a.id, label: a.name })), r.assets.length ? 'Pilih barang…' : 'Ketik barang di bawah', html`<option value="${OTHER}">Barang lain (ketik manual)…</option>`);
      else fill(sel.asset, [], '—');
      if (r && !r.assets.length) sel.asset.value = OTHER;
    };
    const syncOther = () => { $('[data-other]', d).hidden = !cur().other; };

    fill(sel.building, buildings.map((b) => ({ id: b.id, label: b.name })), 'Pilih gedung…');
    sel.building.value = report.building_id; fillFloors();
    sel.floor.value = report.floor_id; fillRooms();
    sel.room.value = report.room_id; fillAssets();
    sel.asset.value = report.asset_id || OTHER;
    syncOther();

    sel.building.addEventListener('change', () => {
      fillFloors(); fill(sel.room, [], '—'); fill(sel.asset, [], '—');
      const { b } = cur();
      if (b?.floors.length === 1) { sel.floor.value = b.floors[0].id; fillRooms(); }
      syncOther();
    });
    sel.floor.addEventListener('change', () => { fillRooms(); fill(sel.asset, [], '—'); syncOther(); });
    sel.room.addEventListener('change', () => { fillAssets(); syncOther(); });
    sel.asset.addEventListener('change', syncOther);

    let saved = false;
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); resolve(saved); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const formErr = $('[data-error-for=_form]', form);
      formErr.textContent = '';
      const { r, a, other } = cur();
      const fd = new FormData(form);
      const fieldErr = (field, message) => { showFieldError(form, { message, details: { field } }); formErr.textContent = message; };
      if (!r) return fieldErr('room_id', 'Pilih gedung, lantai, dan ruangan');
      if (!a && !other) return fieldErr('asset_id', 'Pilih barang/fasilitas yang rusak');
      if (other && String(fd.get('item_name')).trim().length < 2) return fieldErr('item_name', 'Tulis nama barang/fasilitas');
      if (other && !fd.get('category_id')) return fieldErr('category_id', 'Pilih kategori barang');
      if (!report.media_count && !String(fd.get('description')).trim()) return fieldErr('description', 'Deskripsi wajib diisi karena laporan ini tanpa foto/video');

      const body = {
        room_id: r.id,
        asset_id: a ? a.id : null,
        item_name: other ? fd.get('item_name') : undefined,
        category_id: other ? Number(fd.get('category_id')) : undefined,
        damaged_on: fd.get('damaged_on'),
        urgency: fd.get('urgency'),
        description: fd.get('description'),
      };
      if (canAnonymity) body.is_anonymous = fd.get('identity') === 'anon';
      if (isAdmin && fd.get('reason')) body.reason = fd.get('reason');

      const btn = $('button[type=submit]', form);
      setBusy(btn, true, 'Menyimpan…');
      try {
        const res = await api(`/reports/${report.code}`, { method: 'PATCH', body });
        saved = res.changed.length > 0;
        toast(saved ? `Laporan ${report.code} diperbarui: ${res.changed.join(', ')}` : 'Tidak ada data yang berubah');
        d.close();
      } catch (err) {
        setBusy(btn, false);
        if (!showFieldError(form, err)) formErr.textContent = err.message;
        else formErr.textContent = err.message;
      }
    });

    d.showModal();
  });
}
