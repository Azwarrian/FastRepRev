// Admin · Master lokasi: Gedung/Area -> Lantai -> Ruangan/Titik -> Barang/Fasilitas
import { api } from '../api.js';
import {
  $, html, icon, mount, setBusy, showFieldError, toast, toHTML,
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
    <div class="page-head"><div><h1>Master Lokasi</h1><p>Data yang dipakai pada alur lokasi bertingkat saat pengguna melapor.</p></div></div>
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
  const opt = (list, label, sel) => toHTML(html`<option value="">${label}</option>${list.map((x) => html`<option value="${x.id}" ${String(x.id) === sel ? html`selected` : ''}>${x.name}</option>`)}`);

  function drawForm() {
    const keep = { b: form.p_building?.value || '', f: form.p_floor?.value || '', r: form.p_room?.value || '' };
    const b = meta.buildings.find((x) => String(x.id) === keep.b);
    const f = b?.floors.find((x) => String(x.id) === keep.f);
    const need = { floor: ['b'], room: ['b', 'f'], asset: ['b', 'f', 'r'] }[type] || [];
    $('#parents', form).innerHTML = [
      need.includes('b') ? `<div class="field"><label for="p-b">Gedung</label><select class="select" id="p-b" name="p_building">${opt(meta.buildings, 'Pilih gedung…', keep.b)}</select></div>` : '',
      need.includes('f') ? `<div class="field"><label for="p-f">Lantai</label><select class="select" id="p-f" name="p_floor" ${b ? '' : 'disabled'}>${opt(b?.floors || [], 'Pilih lantai…', keep.f)}</select></div>` : '',
      need.includes('r') ? `<div class="field"><label for="p-r">Ruangan</label><select class="select" id="p-r" name="p_room" ${f ? '' : 'disabled'}>${opt(f?.rooms || [], 'Pilih ruangan…', keep.r)}</select></div>` : '',
    ].join('') + '<span class="error-text" data-error-for="parent_id"></span>';
    $('#extra', form).innerHTML = toHTML({
      building: html`<div class="field"><label for="x-code">Kode gedung</label><input class="input mono" id="x-code" name="code" maxlength="12" placeholder="mis. D"><span class="error-text" data-error-for="code"></span></div>`,
      floor: html`<div class="field"><label for="x-level">Nomor lantai (untuk urutan)</label><input class="input" id="x-level" name="level" type="number" value="1" min="-5" max="100"></div>`,
      room: html`<div class="field"><label for="x-code">Kode ruangan <span class="opt">(opsional)</span></label><input class="input mono" id="x-code" name="code" maxlength="20" placeholder="mis. A103"></div>`,
      asset: html`<div class="field"><label for="x-cat">Kategori</label><select class="select" id="x-cat" name="category_id">${opt(meta.categories, 'Pilih kategori…', '')}</select><span class="error-text" data-error-for="category_id"></span></div>
        <div class="field"><label for="x-tag">No. inventaris <span class="opt">(opsional)</span></label><input class="input mono" id="x-tag" name="tag" maxlength="40"></div>`,
    }[type]);
  }

  function drawTree() {
    let nF = 0; let nR = 0; let nA = 0;
    mount($('#tree', page), html`<ul class="tree">${meta.buildings.map((b) => html`<li><details ${meta.buildings.length < 3 ? html`open` : ''}>
      <summary><span class="lv">Gedung</span><b>${b.name}</b><span class="chip mono">${b.code}</span>${b.is_active ? '' : html`<span class="chip">nonaktif</span>`}</summary>
      <ul>${b.floors.map((f) => { nF += 1; return html`<li><details><summary><span class="lv">Lantai</span>${f.name}</summary>
        <ul>${f.rooms.map((r) => { nR += 1; nA += r.assets.length; return html`<li><details><summary><span class="lv">Ruang</span>${r.name}${r.code && r.code !== r.name ? html` <span class="muted mono">${r.code}</span>` : ''}<span class="muted">· ${r.assets.length} barang</span></summary>
          <ul>${r.assets.map((a) => html`<li class="asset">${icon('wrench', 'i-sm')}${a.name}${a.tag ? html`<span class="muted mono" style="font-size:12px">${a.tag}</span>` : ''}</li>`)}</ul></details></li>`; })}</ul></details></li>`; })}</ul></details></li>`)}</ul>`);
    $('#counts', page).textContent = `${meta.buildings.length} gedung · ${nF} lantai · ${nR} ruangan · ${nA} barang`;
  }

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
      meta = await ctx.meta(true);
      form.name.value = '';
      drawForm(); drawTree();
    } catch (err) {
      if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message;
    } finally { setBusy(btn, false); }
  });

  drawForm();
  drawTree();
}
