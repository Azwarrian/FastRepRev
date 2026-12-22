// Admin · Info renovasi: buat/ubah/aktifkan pengumuman yang tampil sebagai banner di Beranda.
import { api } from '../api.js';
import { downloadRenovationLetter, renovationBanners } from '../components.js';
import {
  $, confirmDialog, emptyState, errorState, fmtDate, html, icon, mount, setBusy, showFieldError, toast, todayISO,
} from '../ui.js';

export async function render(page, ctx, _p, alive) {
  const meta = await ctx.meta();
  if (!alive()) return;
  let items = [];
  let editing = null;

  mount(page, html`
    <div class="crumbs"><a href="#/admin/statistik">Statistik</a><span>›</span><span>Info renovasi</span></div>
    <div class="page-head">
      <div><h1>Info Renovasi</h1><p>Pengumuman aktif tampil sebagai banner di Beranda, di atas daftar laporan pengguna.</p></div>
    </div>
    <div class="form-layout" style="grid-template-columns:minmax(0,1fr) minmax(0,1.1fr)">
      <section class="panel"><div class="panel-head"><h2 id="form-title">Tambah info renovasi</h2></div>
        <form class="panel-body" novalidate style="display:grid;gap:12px" id="reno-form">
          <div class="field"><label for="r-title">Judul</label><input class="input" id="r-title" name="title" maxlength="120" placeholder="mis. Renovasi Lift Gedung A" required>
            <span class="error-text" data-error-for="title"></span></div>
          <div class="grid-2">
            <div class="field"><label for="r-b">Gedung/area <span class="opt">(opsional)</span></label><select class="select" id="r-b" name="building_id"><option value="">—</option>
              ${meta.buildings.filter((b) => b.is_active).map((b) => html`<option value="${b.id}">${b.name}</option>`)}</select></div>
            <div class="field"><label for="r-loc">Lokasi detail <span class="opt">(opsional)</span></label><input class="input" id="r-loc" name="location_note" maxlength="120" placeholder="mis. Lobi Utama, Lantai 1"></div>
          </div>
          <div class="field"><label for="r-body">Keterangan untuk pengguna</label><textarea class="textarea" id="r-body" name="body" maxlength="500" placeholder="Dampak bagi pengguna dan jalur alternatif"></textarea></div>
          <div class="grid-2">
            <div class="field"><label for="r-s">Mulai</label><input class="input" type="date" id="r-s" name="starts_on" value="${todayISO()}"></div>
            <div class="field"><label for="r-e">Selesai <span class="opt">(kosong = belum ditentukan)</span></label><input class="input" type="date" id="r-e" name="ends_on">
              <span class="error-text" data-error-for="ends_on"></span></div>
          </div>
          <div class="field"><span class="label">Tingkat</span>
            <div class="seg"><label><input type="radio" name="level" value="info" checked>Info</label><label><input type="radio" name="level" value="penting">Penting (aksen oranye)</label></div></div>
          <label class="switch"><input type="checkbox" name="is_active" checked><span class="track"></span>Tampilkan di Beranda</label>
          <div class="label" style="margin-top:4px">Pratinjau banner</div>
          <div id="preview"></div>
          <div class="error-text" data-error-for="_form"></div>
          <div style="display:flex;gap:8px"><button class="btn btn-pri" type="submit">Simpan</button><button class="btn btn-ghost" type="button" data-action="cancel" hidden>Batal ubah</button></div>
        </form></section>
      <section class="panel"><div class="panel-head"><h2>Semua info renovasi</h2></div><div id="list"></div></section>
    </div>`);

  const form = $('#reno-form', page);
  const preview = () => {
    const fd = new FormData(form);
    const b = meta.buildings.find((x) => String(x.id) === fd.get('building_id'));
    mount($('#preview', page), fd.get('title').trim()
      ? renovationBanners([{ title: fd.get('title'), body: fd.get('body'), level: fd.get('level'), location_note: fd.get('location_note'), buildings: b ? { name: b.name } : null, starts_on: fd.get('starts_on') || todayISO(), ends_on: fd.get('ends_on') }])
      : html`<p class="hint">Isi judul untuk melihat pratinjau.</p>`);
  };
  form.addEventListener('input', preview);
  form.addEventListener('change', preview);
  preview();

  const resetForm = () => {
    editing = null;
    form.reset();
    form.starts_on.value = todayISO();
    $('#form-title', page).textContent = 'Tambah info renovasi';
    $('[data-action=cancel]', form).hidden = true;
    preview();
  };

  async function load() {
    try {
      ({ items } = await api('/admin/renovations'));
      if (!alive()) return;
      const today = todayISO();
      mount($('#list', page), items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Judul</th><th>Periode</th><th>Tampil</th><th></th></tr></thead><tbody>
        ${items.map((x) => {
          const expired = x.ends_on && x.ends_on < today;
          return html`<tr>
            <td class="item"><b>${x.title}</b><small>${[x.buildings?.name, x.location_note].filter(Boolean).join(' · ') || '—'}</small>
              ${x.level === 'penting' ? html`<span class="chip chip-acc" style="margin-top:4px">penting</span>` : ''}</td>
            <td class="mono nowrap" style="font-size:12px">${fmtDate(x.starts_on)}<br>– ${x.ends_on ? fmtDate(x.ends_on) : 'belum ditentukan'}${expired ? html`<br><span class="muted" style="font-family:var(--font)">sudah lewat</span>` : ''}</td>
            <td><label class="switch" title="${expired ? 'Periode sudah lewat, tidak tampil' : ''}"><input type="checkbox" data-toggle="${x.id}" ${x.is_active ? html`checked` : ''}><span class="track"></span><span class="sr-only">Tampilkan</span></label></td>
            <td class="nowrap"><button class="btn btn-ghost btn-sm" data-reno-letter="${x.id}" title="Unduh surat himbauan (PDF)" aria-label="Unduh surat himbauan ${x.title}">${icon('file', 'i-sm')} Surat</button>
              <button class="btn btn-ghost btn-sm" data-edit="${x.id}" aria-label="Ubah">${icon('edit', 'i-sm')}</button>
              <button class="btn btn-ghost btn-sm btn-danger" data-del="${x.id}" aria-label="Hapus">${icon('trash', 'i-sm')}</button></td></tr>`;
        })}</tbody></table></div>` : emptyState('Belum ada info renovasi', 'Info yang Anda buat akan tampil di Beranda selama aktif.'));
    } catch (err) {
      mount($('#list', page), errorState(err));
      $('[data-action=retry]', page)?.addEventListener('click', load);
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    fd.is_active = form.is_active.checked;
    if (!fd.building_id) fd.building_id = null;
    if (!fd.ends_on) fd.ends_on = null;
    if (fd.title.trim().length < 3) { showFieldError(form, { message: 'Judul minimal 3 karakter', details: { field: 'title' } }); return; }
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Menyimpan…');
    try {
      if (editing) await api(`/admin/renovations/${editing}`, { method: 'PATCH', body: fd });
      else await api('/admin/renovations', { method: 'POST', body: fd });
      toast(fd.is_active ? 'Info renovasi disimpan dan tampil di Beranda' : 'Info renovasi disimpan (tidak ditampilkan)');
      setBusy(btn, false);
      resetForm();
      load();
    } catch (err) {
      setBusy(btn, false);
      if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message;
    }
  });

  page.addEventListener('change', async (e) => {
    const t = e.target.closest('[data-toggle]');
    if (!t) return;
    try {
      await api(`/admin/renovations/${t.dataset.toggle}`, { method: 'PATCH', body: { is_active: t.checked } });
      toast(t.checked ? 'Ditampilkan di Beranda' : 'Disembunyikan dari Beranda');
    } catch (err) { t.checked = !t.checked; toast(err.message, { error: true }); }
  });
  page.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action=cancel]')) { resetForm(); return; }
    const lt = e.target.closest('[data-reno-letter]');
    if (lt) { downloadRenovationLetter(lt.dataset.renoLetter, lt, items.find((r) => String(r.id) === lt.dataset.renoLetter)?.title); return; }
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const x = items.find((i) => String(i.id) === ed.dataset.edit);
      editing = x.id;
      form.title.value = x.title; form.body.value = x.body || ''; form.building_id.value = x.building_id || '';
      form.location_note.value = x.location_note || ''; form.starts_on.value = x.starts_on; form.ends_on.value = x.ends_on || '';
      form.querySelector(`[name=level][value=${x.level}]`).checked = true; form.is_active.checked = x.is_active;
      $('#form-title', page).textContent = `Ubah: ${x.title}`;
      $('[data-action=cancel]', form).hidden = false;
      preview();
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const ok = await confirmDialog({ title: 'Hapus info renovasi?', text: 'Banner akan hilang dari Beranda dan data dihapus permanen.', ok: 'Hapus', danger: true });
      if (!ok) return;
      try { await api(`/admin/renovations/${del.dataset.del}`, { method: 'DELETE' }); toast('Info renovasi dihapus'); if (editing === Number(del.dataset.del)) resetForm(); load(); } catch (err) { toast(err.message, { error: true }); }
    }
  });
  await load();
}
