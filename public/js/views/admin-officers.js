// Admin · Petugas: siapa memegang lantai mana di tiap gedung, nomor HP-nya (WhatsApp/telepon),
// dan berapa penanganan yang sedang ia kerjakan. Tambah / ubah / nonaktifkan / hapus petugas.
import { api } from '../api.js';
import {
  $, confirmDialog, emptyState, errorState, fmtPhone, html, icon, mount, setBusy, showFieldError, telLink, toast, waLink,
} from '../ui.js';

export async function render(page, ctx, _p, alive) {
  let items = [];
  let meta = null;

  mount(page, html`
    <div class="page-head">
      <div><h1>Petugas</h1><p>Petugas sarpras yang memegang tiap lantai. Nomornya muncul di detail laporan supaya admin bisa langsung menghubungi lewat WhatsApp.</p></div>
      <button class="btn btn-pri" data-action="add">${icon('plus', 'i-sm')} Tambah petugas</button>
    </div>
    <div id="officers"><div class="panel"><div class="state"><span class="btn btn-ghost"><span class="spin"></span></span>Memuat petugas…</div></div></div>`);
  const box = $('#officers', page);

  async function load() {
    try {
      const [res, m] = await Promise.all([api('/admin/officers'), meta ? meta : ctx.meta()]);
      if (!alive()) return;
      items = res.items;
      meta = m;
      draw();
    } catch (err) {
      mount(box, html`<div class="panel">${errorState(err)}</div>`);
      $('[data-action=retry]', box)?.addEventListener('click', load);
    }
  }

  const officerLine = (o) => html`<li class="off-item ${o.is_active ? '' : 'is-off'}">
    <div class="off-main">
      <b>${o.full_name}</b>${o.is_active ? '' : html` <span class="badge st-menunggu">Nonaktif</span>`}
      <small>${o.floors.map((f) => f.name).join(', ')}${o.note ? ` · ${o.note}` : ''}</small>
      <span class="off-phone num">${fmtPhone(o.phone)}</span>
      ${o.open_handlings ? html`<small class="off-busy">${icon('wrench', 'i-sm')} sedang mengerjakan <span class="num">${o.open_handlings}</span> penanganan</small>` : ''}
    </div>
    <div class="off-actions">
      <a class="btn btn-sm btn-wa" href="${waLink(o.phone)}" target="_blank" rel="noopener" aria-label="WhatsApp ${o.full_name}">${icon('wa', 'i-sm')} WhatsApp</a>
      <a class="btn btn-sm btn-ghost" href="${telLink(o.phone)}" aria-label="Telepon ${o.full_name}">${icon('phone', 'i-sm')}</a>
      <button class="btn btn-sm btn-ghost" data-edit="${o.id}" aria-label="Ubah ${o.full_name}">${icon('edit', 'i-sm')}</button>
    </div>
  </li>`;

  function draw() {
    const buildings = meta.buildings.filter((b) => b.is_active !== false && b.code !== 'LAMA');
    // Urut sesuai lantai terendah yang dipegang (lantai 1 di atas), lalu nama
    const lowest = (o) => Math.min(...o.floors.map((f) => f.level), 999);
    const byBuilding = (id) => items.filter((o) => o.building_id === id).sort((a, b) => lowest(a) - lowest(b) || a.full_name.localeCompare(b.full_name));
    const staffed = buildings.filter((b) => byBuilding(b.id).length);
    const empty = buildings.filter((b) => !byBuilding(b.id).length);
    if (!items.length) {
      mount(box, html`<div class="panel">${emptyState('Belum ada petugas', 'Tambahkan petugas beserta lantai yang dipegangnya. Kontaknya akan muncul di detail laporan untuk admin.',
        html`<button class="btn btn-pri btn-sm" data-action="add">${icon('plus', 'i-sm')} Tambah petugas</button>`)}</div>`);
      return;
    }
    mount(box, html`${staffed.map((b) => {
      const list = byBuilding(b.id);
      const floors = b.floors.filter((f) => f.is_active !== false);
      const gaps = floors.filter((f) => !list.some((o) => o.is_active && o.floors.some((x) => x.id === f.id)));
      return html`<section class="panel off-building">
        <div class="panel-head"><h2>${b.name}</h2>
          <span class="sub"><span class="num">${list.length}</span> petugas${gaps.length ? html` · <b class="due-over"><span class="num">${gaps.length}</span> lantai belum ada petugas</b>` : ' · semua lantai terisi'}</span></div>
        <div class="off-grid">
          <div class="off-map">
            <div class="box-title">Tanggung jawab per lantai</div>
            <ul>${floors.map((f) => {
              const who = list.filter((o) => o.is_active && o.floors.some((x) => x.id === f.id));
              return html`<li class="${who.length ? '' : 'gap'}"><span class="off-floor">${f.name}</span>
                <span>${who.length ? who.map((o) => o.full_name).join(', ') : 'Belum ada petugas'}</span></li>`;
            })}</ul>
          </div>
          <ul class="off-list">${list.map(officerLine)}</ul>
        </div>
      </section>`;
    })}
    ${empty.length ? html`<section class="panel"><div class="panel-body off-empty">
      ${icon('alert', 'i-sm')}<span>Belum ada petugas di: <b>${empty.map((b) => b.name).join(', ')}</b>.</span>
      <button class="btn btn-sm" data-action="add">${icon('plus', 'i-sm')} Tambah petugas</button></div></section>` : ''}`);
  }

  function officerDialog(o = null) {
    const buildings = meta.buildings.filter((b) => b.is_active !== false || b.id === o?.building_id);
    const d = document.createElement('dialog');
    d.className = 'modal modal-form';
    d.setAttribute('aria-labelledby', 'off-title');
    mount(d, html`<form novalidate>
      <div class="mhead"><span class="mhead-ic">${icon('hardhat', 'i-sm')}</span>
        <div><h3 id="off-title">${o ? `Ubah ${o.full_name}` : 'Tambah petugas'}</h3><p>Nomor HP dipakai untuk tombol WhatsApp dan telepon di detail laporan. Hanya admin yang bisa melihatnya.</p></div>
        <button type="button" class="btn btn-ghost btn-sm mclose" data-close aria-label="Tutup">${icon('x', 'i-sm')}</button></div>
      <div class="mbody form-stack">
        <div class="grid-2">
          <div class="field"><label for="of-name">Nama petugas</label><input class="input" id="of-name" name="full_name" maxlength="100" placeholder="mis. Pak Eko" value="${o?.full_name || ''}">
            <span class="error-text" data-error-for="full_name"></span></div>
          <div class="field"><label for="of-phone">Nomor HP / WhatsApp</label><input class="input num" id="of-phone" name="phone" inputmode="tel" placeholder="0857 7729 3710" value="${o ? fmtPhone(o.phone) : ''}">
            <span class="error-text" data-error-for="phone"></span></div>
        </div>
        <div class="field"><label for="of-building">Gedung</label>
          <select class="select" id="of-building" name="building_id"><option value="">Pilih gedung…</option>
            ${buildings.map((b) => html`<option value="${b.id}" ${b.id === o?.building_id ? html`selected` : ''}>${b.name}</option>`)}</select>
          <span class="error-text" data-error-for="building_id"></span></div>
        <fieldset class="efs"><legend>Lantai yang dipegang</legend>
          <div class="floor-picks" id="of-floors"></div>
          <span class="error-text" data-error-for="floor_ids"></span></fieldset>
        <div class="field"><label for="of-note">Catatan <span class="opt">(opsional)</span></label><input class="input" id="of-note" name="note" maxlength="200" placeholder="mis. Shift pagi, juga menangani listrik" value="${o?.note || ''}"></div>
        <label class="switch"><input type="checkbox" name="is_active" ${!o || o.is_active ? html`checked` : ''}><span class="track"></span>Aktif (muncul di detail laporan)</label>
        <div class="error-text" data-error-for="_form" role="alert"></div>
      </div>
      <div class="mfoot">
        ${o ? html`<button type="button" class="btn btn-ghost btn-danger" data-delete style="margin-right:auto">${icon('trash', 'i-sm')} Hapus</button>` : ''}
        <button type="button" class="btn" data-close>Batal</button>
        <button type="submit" class="btn btn-pri">${icon('check', 'i-sm')} Simpan</button></div>
    </form>`);
    document.body.appendChild(d);
    const form = $('form', d);
    const drawFloors = (keep = []) => {
      const b = buildings.find((x) => String(x.id) === form.building_id.value);
      const floors = b ? b.floors.filter((f) => f.is_active !== false || keep.includes(f.id)) : [];
      mount($('#of-floors', d), floors.length
        ? html`${floors.map((f) => html`<label class="chip-check"><input type="checkbox" name="floor_ids" value="${f.id}" ${keep.includes(f.id) ? html`checked` : ''}>${f.name}</label>`)}`
        : html`<p class="hint">Pilih gedung dulu.</p>`);
    };
    drawFloors(o ? o.floors.map((f) => f.id) : []);
    form.building_id.addEventListener('change', () => drawFloors([]));
    d.addEventListener('click', async (e) => {
      if (e.target.closest('[data-close]') || e.target === d) { d.close(); return; }
      if (e.target.closest('[data-delete]')) {
        const ok = await confirmDialog({ title: `Hapus ${o.full_name}?`, text: 'Data petugas dihapus permanen. Riwayat penanganan lama tetap ada tanpa nama petugas. Kalau hanya sementara tidak bertugas, matikan saja tombol Aktif.', ok: 'Hapus', danger: true });
        if (!ok) return;
        try { await api(`/admin/officers/${o.id}`, { method: 'DELETE' }); toast(`${o.full_name} dihapus`); d.close(); load(); } catch (err) { toast(err.message, { error: true }); }
      }
    });
    d.addEventListener('close', () => d.remove());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        full_name: form.full_name.value, phone: form.phone.value, building_id: Number(form.building_id.value) || null,
        floor_ids: [...form.querySelectorAll('[name=floor_ids]:checked')].map((x) => Number(x.value)),
        note: form.note.value, is_active: form.is_active.checked,
      };
      if (!body.building_id) { showFieldError(form, { message: 'Pilih gedung', details: { field: 'building_id' } }); return; }
      if (!body.floor_ids.length) { showFieldError(form, { message: 'Pilih minimal satu lantai', details: { field: 'floor_ids' } }); return; }
      const btn = $('button[type=submit]', form);
      setBusy(btn, true, 'Menyimpan…');
      try {
        await api(o ? `/admin/officers/${o.id}` : '/admin/officers', { method: o ? 'PATCH' : 'POST', body });
        toast(o ? 'Data petugas diperbarui' : `${body.full_name} ditambahkan`);
        d.close();
        load();
      } catch (err) {
        setBusy(btn, false);
        if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message;
      }
    });
    d.showModal();
    form.full_name.focus();
  }

  page.addEventListener('click', (e) => {
    if (e.target.closest('[data-action=add]')) { if (meta) officerDialog(); return; }
    const ed = e.target.closest('[data-edit]');
    if (ed) officerDialog(items.find((o) => String(o.id) === ed.dataset.edit));
  });

  await load();
}
