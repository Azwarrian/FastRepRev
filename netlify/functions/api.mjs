// Adapter Netlify Functions (v2: Request -> Response) untuk REST API FastRep.
// Logika router & endpoint tetap satu sumber di api/index.js (bentuk Node: (req, res));
// file ini hanya menerjemahkan Request Netlify menjadi req/res bergaya Node.
import handler from '../../api/index.js';

export const config = { path: ['/api', '/api/*'] };

const MAX_BODY = 256 * 1024; // sama dengan lib/http.js; file diunggah langsung ke Supabase Storage

export default async function netlifyApi(request) {
  process.env.NETLIFY ||= 'true'; // variabel build ini tidak tersedia saat fungsi berjalan
  const url = new URL(request.url);
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const body = hasBody ? await request.text() : undefined;

  if (body !== undefined && Buffer.byteLength(body) > MAX_BODY) {
    return Response.json({ error: 'Data yang dikirim terlalu besar' }, { status: 413, headers: { 'Cache-Control': 'no-store' } });
  }

  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers: Object.fromEntries(request.headers), // nama header sudah huruf kecil
    body, // string; readJson() mem-parsing-nya
  };

  return new Promise((resolve, reject) => {
    const headers = new Headers();
    const res = {
      statusCode: 200,
      setHeader: (name, value) => headers.set(name, Array.isArray(value) ? value.join(', ') : String(value)),
      end: (data) => resolve(new Response(data ? data : null, { status: res.statusCode, headers })),
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}
