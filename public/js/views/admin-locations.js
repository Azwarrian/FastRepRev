// Admin · Master lokasi: Gedung/Area -> Lantai -> Ruangan/Titik -> Barang/Fasilitas
import { api } from '../api.js';
import {
  $, confirmDialog, html, icon, mount, setBusy, showFieldError, toast, toHTML,
} from '../ui.js';

const TYPES = {
  building: { label: 'Gedung / area', parent: null },
  floor: { label: 'Lantai', parent: 'Gedung' },
  room: { label: 'Ruangan / titik', parent: 'Lantai' },
  asset: { label: 'Barang / fasilitas', parent: 'Ruangan' },
};

export async function render(page, ctx, _p, alive) {
  let meta = await ctx.meta(true);
  if (!alive()) return;
  let type = 'asset';

  mount(page, html`
    <div class="page-head"><div><h1>Master Lokasi</h1><p>Data yang dipakai pada alur lokasi bertingkat saat pengguna melapor. Tambah, nonaktifkan, atau hapus gedung, lantai, ruangan, dan barang.</p></div></div>
    <div class="form-layout" style="grid-template-columns:360px minmax(0,1fr)">
      <section class="panel aside-sticky"><div class="panel-head"><h2>Tambah data</h2></div>
        <form class="panel-body" id="loc-form" novalidate style="display:grid;gap:12px">
          <div class="field"><label for="l-type">Jenis</label><select class="select" id="l-type" name="type">
            ${Object.entries(TYPES).map(([v, t]) => html`<option value="${v}" ${v === type ? html`selected` : ''}>${t.label}</option>`)}</select></div>
          <div id="parents" style="display:grid;gap:12px"></div>
          <div class="field"><label for="l-name">Nama</label><input class="input" id="l-name" name="name" maxlength="80" required>
            <span class="error-text" data-error-for="name"></span></div>
          <div id="extra" style="display:grid;gap:12px"></div>
          <div class="error-text" data-error-for="_form"></div>
          <button class="btn btn-pri" type="submit">${icon('plus', 'i-sm')} Tambah</button>
        </form></section>
      <section class="panel"><div class="panel-head"><h2>Struktur lokasi</h2><span class="sub" id="counts"></span></div><div class="panel-body" id="tree"></div></section>
    </div>`);

  const form = $('#loc-form', page);
  // Kembalikan nilai raw (bukan string) agar aman dipakai di dalam template html`…`;
  // untuk template string biasa, bungkus dengan toHTML().
  const opt = (list, label, sel) => html`<option value="">${label}</option>${(list || []).map((x) => html`<option value="${x.id}" ${String(x.id) === sel ? html`selected` : ''}>${x.name}</option>`)}`;

  function drawForm() {
    const keep = { b: form.p_building?.value || '', f: form.p_floor?.value || '', r: form.p_room?.value || '' };
    const b = meta.buildings.find((x) => String(x.id) === keep.b);
    const f = b?.floors.find((x) => String(x.id) === keep.f);
    const need = { floor: ['b'], room: ['b', 'f'], asset: ['b', 'f', 'r'] }[type] || [];
    $('#parents', form).innerHTML = [
      need.includes('b') ? `<div class="field"><label for="p-b">Gedung</label><select class="select" id="p-b" name="p_building">${toHTML(opt(meta.buildings, 'Pilih gedung…', keep.b))}</select></div>` : '',
      need.includes('f') ? `<div class="field"><label for="p-f">Lantai</label><select class="select" id="p-f" name="p_floor" ${b ? '' : 'disabled'}>${toHTML(opt(b?.floors || [], 'Pilih lantai…', keep.f))}</select></div>` : '',
      need.includes('r') ? `<div class="field"><label for="p-r">Ruangan</label><select class="select" id="p-r" name="p_room" ${f ? '' : 'disabled'}>${toHTML(opt(f?.rooms || [], 'Pilih ruangan…', keep.r))}</select></div>` : '',
    ].join('') + '<span class="error-text" data-error-for="parent_id"></span>';
    $('#extra', form).innerHTML = toHTML({
      building: html`<div class="field"><label for="x-code">Kode gedung</label><input class="input mono" id="x-code" name="code" maxlength="12" placeholder="mis. D"><span class="error-text" data-error-for="code"></span></div>`,
      floor: html`<div class="field"><label for="x-level">Nomor lantai (untuk urutan)</label><input class="input" id="x-level" name="level" type="number" value="1" min="-5" max="100"></div>`,
      room: html`<div class="field"><label for="x-code">Kode ruangan <span class="opt">(opsional)</span></label><input class="input mono" id="x-code" name="code" maxlength="20" placeholder="mis. A103"></div>`,
      asset: html`<div class="field"><label for="x-cat">Kategori</label><select class="select" id="x-cat" name="category_id">${opt(meta.categories, 'Pilih kategori…', '')}</select><span class="error-text" data-error-for="category_id"></span></div>
        <div class="field"><label for="x-tag">No. inventaris <span class="opt">(opsional)</span></label><input class="input mono" id="x-tag" name="tag" maxlength="40"></div>`,
    }[type]);
  }

  // Tombol aksi per baris: nonaktifkan/aktifkan dan hapus
  const actions = (t, x, label) => html`<span class="tree-act">
    <button type="button" class="btn btn-ghost btn-xs" data-act="toggle" data-type="${t}" data-id="${x.id}" data-name="${label}" data-active="${String(x.is_active !== false)}"
      title="${x.is_active === false ? 'Aktifkan kembali' : 'Nonaktifkan (tidak muncul saat melapor)'}">${x.is_active === false ? 'Aktifkan' : 'Nonaktifkan'}</button>
    <button type="button" class="btn btn-ghost btn-xs btn-danger" data-act="delete" data-type="${t}" data-id="${x.id}" data-name="${label}" aria-label="Hapus ${label}" title="Hapus">${icon('trash', 'i-sm')}</button>
  </span>`;
  const off = (x) => (x.is_active === false ? html`<span class="chip">nonaktif</span>` : '');

  function drawTree() {
    // Pertahankan cabang yang sedang terbuka setelah data dimuat ulang
    const open = new Set([...page.querySelectorAll('#tree details[open]')].map((d) => d.dataset.key));
    const isOpen = (k, dflt) => (open.size ? open.has(k) : dflt);
    let nF = 0; let nR = 0; let nA = 0;
    mount($('#tree', page), html`<ul class="tree">${meta.buildings.map((b) => html`<li><details data-key="b${b.id}" ${isOpen(`b${b.id}`, meta.buildings.length < 3) ? html`open` : ''}>
      <summary class="${b.is_active === false ? 'is-off' : ''}"><span class="lv">Gedung</span><b>${b.name}</b><span class="chip mono">${b.code}</span>${off(b)}${actions('building', b, b.name)}</summary>
      <ul>${b.floors.map((f) => { nF += 1; return html`<li><details data-key="f${f.id}" ${isOpen(`f${f.id}`, false) ? html`open` : ''}><summary class="${f.is_active === false ? 'is-off' : ''}"><span class="lv">Lantai</span>${f.name}${off(f)}${actions('floor', f, `${f.name} ${b.name}`)}</summary>
        <ul>${f.rooms.map((r) => { nR += 1; nA += r.assets.length; return html`<li><details data-key="r${r.id}" ${isOpen(`r${r.id}`, false) ? html`open` : ''}><summary class="${r.is_active === false ? 'is-off' : ''}"><span class="lv">Ruang</span>${r.name}${r.code && r.code !== r.name ? html` <span class="muted mono">${r.code}</span>` : ''}<span class="muted">${r.assets.length} barang</span>${off(r)}${actions('room', r, r.name)}</summary>
          <ul>${r.assets.length ? r.assets.map((a) => html`<li class="asset ${a.is_active === false ? 'is-off' : ''}">${icon('wrench', 'i-sm')}${a.name}${a.tag ? html`<span class="muted mono" style="font-size:12px">${a.tag}</span>` : ''}${off(a)}${actions('asset', a, a.name)}</li>`) : html`<li class="muted">Belum ada barang</li>`}</ul></details></li>`; })}</ul></details></li>`; })}</ul></details></li>`)}</ul>`);
    $('#counts', page).textContent = `${meta.buildings.length} gedung, ${nF} lantai, ${nR} ruangan, ${nA} barang`;
  }

  // Ringkasan isi yang ikut terhapus, untuk dialog konfirmasi
  function contents(type, id) {
    const n = { floors: 0, rooms: 0, assets: 0 };
    const addRoom = (r) => { n.rooms += 1; n.assets += r.assets.length; };
    const addFloor = (f) => { n.floors += 1; f.rooms.forEach(addRoom); };
    for (const b of meta.buildings) {
      if (type === 'building' && b.id === id) b.floors.forEach(addFloor);
      for (const f of b.floors) {
        if (type === 'floor' && f.id === id) f.rooms.forEach(addRoom);
        for (const r of f.rooms) if (type === 'room' && r.id === id) n.assets += r.assets.length;
      }
    }
    const parts = [n.floors && `${n.floors} lantai`, n.rooms && `${n.rooms} ruangan`, n.assets && `${n.assets} barang`].filter(Boolean);
    return parts.length ? ` Isinya (${parts.join(', ')}) ikut terhapus.` : '';
  }

  async function reload() { meta = await ctx.meta(true); drawForm(); drawTree(); }

  async function setActive(type, id, name, active) {
    await api(`/admin/locations/${type}/${id}`, { method: 'PATCH', body: { is_active: active } });
    toast(active ? `“${name}” diaktifkan kembali` : `“${name}” dinonaktifkan dan tidak muncul lagi saat melapor`);
    await reload();
  }

  $('#tree', page).addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    e.preventDefault(); // jangan buka/tutup cabang saat tombol di dalam <summary> diklik
    const { act, type, name } = btn.dataset;
    const id = Number(btn.dataset.id);
    const label = TYPES[type].label.split(' / ')[0];
    btn.disabled = true;
    try {
      if (act === 'toggle') {
        const active = btn.dataset.active !== 'true';
        if (!active && type !== 'asset' && !(await confirmDialog({
          title: `Nonaktifkan ${label.toLowerCase()}?`,
          text: `“${name}” beserta isinya tidak akan muncul lagi saat pengguna melapor. Laporan lama tetap tersimpan. Bisa diaktifkan kembali kapan saja.`,
          ok: 'Nonaktifkan',
        }))) return;
        await setActive(type, id, name, active);
        return;
      }
      const ok = await confirmDialog({
        title: `Hapus ${label.toLowerCase()}?`,
        text: `“${name}” akan dihapus permanen dari Master Lokasi.${contents(type, id)}${type === 'asset' ? ' Laporan lama tentang barang ini tetap tersimpan.' : ''}`,
        ok: 'Hapus', danger: true,
      });
      if (!ok) return;
      try {
        await api(`/admin/locations/${type}/${id}`, { method: 'DELETE' });
        toast(`${label} “${name}” dihapus`);
        await reload();
      } catch (err) {
        if (err.status !== 409 || err.details?.reason !== 'in_use') throw err;
        // Masih dipakai laporan: tawarkan nonaktifkan sebagai gantinya
        if (await confirmDialog({ title: 'Tidak bisa dihapus', text: err.message, ok: 'Nonaktifkan saja' })) {
          await setActive(type, id, name, false);
        }
      }
    } catch (err) {
      toast(err.message, { error: true });
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  form.addEventListener('change', (e) => {
    if (e.target.name === 'type') { type = e.target.value; drawForm(); }
    if (e.target.name === 'p_building') { if (form.p_floor) form.p_floor.value = ''; if (form.p_room) form.p_room.value = ''; drawForm(); }
    if (e.target.name === 'p_floor') { if (form.p_room) form.p_room.value = ''; drawForm(); }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const parent = { floor: fd.p_building, room: fd.p_floor, asset: fd.p_room }[type];
    if (type !== 'building' && !parent) { showFieldError(form, { message: `Pilih ${TYPES[type].parent.toLowerCase()} induk`, details: { field: 'parent_id' } }); return; }
    const body = { type, name: fd.name, parent_id: parent ? Number(parent) : undefined, code: fd.code, level: fd.level, category_id: fd.category_id, tag: fd.tag };
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Menyimpan…');
    try {
      await api('/admin/locations', { method: 'POST', body });
      toast(`${TYPES[type].label} “${fd.name}” ditambahkan`);
      form.name.value = '';
      await reload();
    } catch (err) {
      if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message;
    } finally { setBusy(btn, false); }
  });

  drawForm();
  drawTree();
}
