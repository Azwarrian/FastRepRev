// Komponen pemilih bukti foto & video: validasi tipe/ukuran di klien, pratinjau, progres unggah.
import { uploadFiles } from './api.js';
import { $, fmtBytes, html, icon, mount } from './ui.js';

export const RULES = {
  image: { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 8 * 1024 * 1024 },
  video: { types: ['video/mp4', 'video/webm', 'video/quicktime'], maxBytes: 50 * 1024 * 1024 },
  maxFiles: 4,
  maxVideos: 2,
};
const kindOf = (type) => (RULES.image.types.includes(type) ? 'image' : RULES.video.types.includes(type) ? 'video' : null);

// Perkecil foto besar (> 1600 px) agar unggahan cepat; video tidak diubah
async function shrinkImage(file) {
  if (file.type === 'image/webp' || file.size < 600 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 2.5 * 1024 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export class MediaPicker {
  constructor(container, { purpose, label = 'Unggah foto atau video', hint } = {}) {
    this.el = container;
    this.purpose = purpose;
    this.items = []; // { file, kind, url, progress }
    this.error = '';
    mount(container, html`
      <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple hidden>
      <div class="drop" role="button" tabindex="0">
        ${icon('upload')}
        <b>${label}</b>
        <small>${hint || 'Foto JPG/PNG/WebP maks. 8 MB · Video MP4/WebM/MOV maks. 50 MB · hingga 4 file (maks. 2 video)'}</small>
      </div>
      <div class="error-text" data-error-for="media" role="alert"></div>
      <div class="mgrid"></div>`);
    this.input = $('input[type=file]', container);
    this.drop = $('.drop', container);
    this.grid = $('.mgrid', container);
    this.errEl = $('[data-error-for=media]', container);

    this.drop.addEventListener('click', () => this.input.click());
    this.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.input.click(); } });
    this.input.addEventListener('change', () => { this.add([...this.input.files]); this.input.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => this.drop.addEventListener(ev, (e) => { e.preventDefault(); this.drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => this.drop.addEventListener(ev, (e) => { e.preventDefault(); this.drop.classList.remove('over'); }));
    this.drop.addEventListener('drop', (e) => this.add([...(e.dataTransfer?.files || [])]));
    this.grid.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-remove]');
      if (rm && !this.busy) { this.remove(Number(rm.dataset.remove)); return; }
    });
  }

  async add(files) {
    this.setError('');
    this.uploaded = null;
    for (const original of files) {
      const kind = kindOf(original.type);
      if (!kind) { this.setError(`${original.name}: tipe file tidak didukung`); continue; }
      if (this.items.length >= RULES.maxFiles) { this.setError(`Maksimal ${RULES.maxFiles} file`); break; }
      if (kind === 'video' && this.items.filter((i) => i.kind === 'video').length >= RULES.maxVideos) {
        this.setError(`Maksimal ${RULES.maxVideos} video`); continue;
      }
      const file = kind === 'image' ? await shrinkImage(original) : original;
      if (file.size > RULES[kind].maxBytes) {
        this.setError(`${original.name}: ${kind === 'video' ? 'video maksimal 50 MB' : 'foto maksimal 8 MB'} (ukuran ${fmtBytes(file.size)})`);
        continue;
      }
      this.items.push({ file, kind, url: URL.createObjectURL(file), progress: 0 });
    }
    this.render();
  }

  remove(i) {
    this.uploaded = null;
    URL.revokeObjectURL(this.items[i].url);
    this.items.splice(i, 1);
    this.setError('');
    this.render();
  }

  setError(msg) { this.error = msg; this.errEl.textContent = msg; }

  render() {
    mount(this.grid, html`${this.items.map((it, i) => html`
      <div class="mcell">
        ${it.kind === 'video' ? html`<video src="${it.url}" muted playsinline preload="metadata"></video>` : html`<img src="${it.url}" alt="Pratinjau ${it.file.name}">`}
        <div class="meta">${icon(it.kind === 'video' ? 'video' : 'image', 'i-sm')}<span>${it.kind === 'video' ? 'Video' : 'Foto'}</span><span>${fmtBytes(it.file.size)}</span></div>
        <button type="button" class="rm" data-remove="${i}" aria-label="Hapus ${it.file.name}">${icon('x', 'i-sm')}</button>
        <div class="prog" style="width:${Math.round(it.progress * 100)}%"></div>
      </div>`)}`);
    this.drop.hidden = this.items.length >= RULES.maxFiles;
  }

  get count() { return this.items.length; }

  // Unggah ke Supabase Storage; kembalikan [{path}] untuk dikirim ke API
  async upload() {
    if (!this.items.length) return [];
    if (this.uploaded) return this.uploaded; // sudah terunggah (mis. simpan gagal lalu dicoba lagi)
    this.busy = true;
    const bars = [...this.grid.querySelectorAll('.prog')];
    try {
      this.uploaded = await uploadFiles(this.purpose, this.items.map((i) => i.file), (idx, p) => {
        this.items[idx].progress = p;
        if (bars[idx]) bars[idx].style.width = `${Math.round(p * 100)}%`;
      });
      return this.uploaded;
    } finally {
      this.busy = false;
    }
  }

  reset() {
    this.uploaded = null;
    this.items.forEach((i) => URL.revokeObjectURL(i.url));
    this.items = [];
    this.setError('');
    this.render();
  }
}
