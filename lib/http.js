// Utilitas HTTP untuk fungsi serverless Vercel (signature Node: (req, res)).
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const notFound = (msg = 'Data tidak ditemukan') => new HttpError(404, msg);
export const forbidden = (msg = 'Anda tidak punya akses untuk tindakan ini') => new HttpError(403, msg);
export const conflict = (msg) => new HttpError(409, msg);

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body === undefined ? '' : JSON.stringify(body));
}

const MAX_BODY = 256 * 1024; // body JSON saja; file diunggah langsung ke Supabase Storage

export async function readJson(req) {
  // Vercel sudah mem-parsing JSON ke req.body; server lokal belum.
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return parse(req.body);
    if (Buffer.isBuffer(req.body)) return parse(req.body.toString('utf8'));
    return req.body;
  }
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Data yang dikirim terlalu besar');
    chunks.push(chunk);
  }
  return parse(Buffer.concat(chunks).toString('utf8'));
}

function parse(text) {
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('not object');
    return v;
  } catch {
    throw badRequest('Format JSON tidak valid');
  }
}
