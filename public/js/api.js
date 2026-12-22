// Klien REST API FastRep + unggah file langsung ke Supabase Storage (signed upload URL).
const TOKEN_KEY = 'fastrep.token';
const USER_KEY = 'fastrep.user';

function storageGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function storageSet(key, value) { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* mode privat */ } }

export const session = {
  get token() { return storageGet(TOKEN_KEY); },
  get user() { try { return JSON.parse(storageGet(USER_KEY) || 'null'); } catch { return null; } },
  save(token, user) { storageSet(TOKEN_KEY, token); storageSet(USER_KEY, JSON.stringify(user)); },
  clear() { storageSet(TOKEN_KEY, null); storageSet(USER_KEY, null); },
};

export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

// Prefetch GET ringan (mis. detail laporan saat kursor/ jari menyentuh kartu) supaya drawer terbuka
// tanpa menunggu. Setiap permintaan yang mengubah data mengosongkan cache ini.
const prefetched = new Map();
const PREFETCH_TTL = 20000;
export function prefetch(path) {
  const hit = prefetched.get(path);
  if (hit && Date.now() - hit.at < PREFETCH_TTL) return;
  prefetched.set(path, { at: Date.now(), p: api(path).catch(() => null) });
}
export function takePrefetched(path) {
  const hit = prefetched.get(path);
  prefetched.delete(path);
  return hit && Date.now() - hit.at < PREFETCH_TTL ? hit.p : null;
}

export async function api(path, { method = 'GET', body, query } = {}) {
  if (method !== 'GET') prefetched.clear();
  const url = new URL(`/api${path}`, location.origin);
  if (query) Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;

  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* respons kosong */ }
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') onUnauthorized();
    throw new ApiError(res.status, data?.error || `Permintaan gagal (${res.status})`, data?.details);
  }
  return data;
}

// Unduh berkas dari API (Excel/PDF) dengan token login, lalu simpan lewat tautan sementara
export async function download(path, fallbackName = 'unduhan') {
  const res = await fetch(new URL(`/api${path}`, location.origin), {
    headers: session.token ? { Authorization: `Bearer ${session.token}` } : {},
  }).catch(() => { throw new ApiError(0, 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.'); });
  if (!res.ok) {
    let msg = `Unduhan gagal (${res.status})`;
    try { msg = (await res.json()).error || msg; } catch { /* bukan JSON */ }
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, msg);
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return name;
}

// Unggah daftar File: minta slot -> PUT ke signed URL dengan progres -> kembalikan [{path}]
export async function uploadFiles(purpose, files, onProgress = () => {}) {
  if (!files.length) return [];
  const { uploads } = await api('/uploads', {
    method: 'POST',
    body: { purpose, files: files.map((f) => ({ name: f.name, type: f.type, size: f.size })) },
  });
  await Promise.all(uploads.map((slot, i) => putFile(slot.signed_url, files[i], (p) => onProgress(i, p))));
  return uploads.map((u) => ({ path: u.path }));
}

function putFile(signedUrl, file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', file);
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(1); resolve(); }
      else {
        let msg = `Unggahan ${file.name} gagal (${xhr.status})`;
        try { const j = JSON.parse(xhr.responseText); if (j.message) msg = `${file.name}: ${j.message}`; } catch { /* abaikan */ }
        reject(new ApiError(xhr.status, msg, { field: 'media' }));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, `Unggahan ${file.name} terputus. Coba lagi.`, { field: 'media' }));
    xhr.send(form);
  });
}
