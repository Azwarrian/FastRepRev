// Satu fungsi serverless untuk seluruh REST API FastRep (Vercel; di Netlify dibungkus netlify/functions/api.mjs).
// vercel.json me-rewrite /api/* ke fungsi ini; router di bawah memetakan method + path.
import { HttpError, readJson, send } from '../lib/http.js';
import * as auth from '../lib/routes/auth.js';
import * as reports from '../lib/routes/reports.js';
import * as inter from '../lib/routes/interactions.js';
import * as admin from '../lib/routes/admin.js';
import * as resets from '../lib/routes/resets.js';
import { meta, publicSummary } from '../lib/routes/meta.js';

const routes = [
  // Cek konfigurasi tanpa membocorkan nilai: true = variabel terbaca oleh server
  ['GET', '/health', async () => {
    const config = {
      SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
      SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      APP_JWT_SECRET: (process.env.APP_JWT_SECRET || '').length >= 32,
    };
    return {
      ok: Object.values(config).every(Boolean),
      service: 'fastrep-api',
      environment: process.env.VERCEL_ENV || (process.env.NETLIFY ? 'netlify' : 'local'),
      // APP_ENV diisi 'production' atau 'staging' di pengaturan situs; database = ref project Supabase
      // (bukan rahasia) supaya mudah memastikan situs staging tidak terhubung ke database production.
      app_env: process.env.APP_ENV || null,
      database: (/^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(process.env.SUPABASE_URL || '') || [])[1] || null,
      config,
      time: new Date().toISOString(),
    };
  }],

  ['POST', '/auth/register', auth.register],
  ['POST', '/auth/login', auth.login],
  ['GET', '/auth/me', auth.me],
  ['POST', '/auth/password', auth.changePassword],
  ['POST', '/auth/forgot', resets.requestReset],
  ['POST', '/auth/reset', resets.resetPassword],
  ['PUT', '/auth/avatar', auth.setAvatar],
  ['DELETE', '/auth/avatar', auth.deleteAvatar],
  ['GET', '/home', reports.homeSummary],
  ['GET', '/me/badges', reports.badges],

  ['GET', '/meta', meta],
  ['GET', '/public/summary', publicSummary],
  ['GET', '/renovations', admin.activeRenovations],
  ['POST', '/uploads', inter.signUploads],

  ['GET', '/reports', reports.listReports],
  ['POST', '/reports', reports.createReport],
  ['GET', '/reports/:code', reports.getReport],
  ['DELETE', '/reports/:code', reports.deleteReport],
  ['POST', '/reports/:code/comments', inter.addComment],
  ['DELETE', '/comments/:id', inter.deleteComment],
  ['PUT', '/reports/:code/vote', inter.setVote],
  ['POST', '/reports/:code/followup', inter.followup],

  ['PUT', '/reports/:code/handling', admin.saveHandling],
  ['POST', '/reports/:code/complete', admin.completeReport],
  ['POST', '/reports/:code/reject', admin.rejectReport],
  ['POST', '/reports/:code/unreject', admin.unrejectReport],
  ['GET', '/admin/password-resets', resets.listResets],
  ['POST', '/admin/password-resets', resets.createReset],
  ['POST', '/admin/password-resets/:id/code', resets.issueReset],
  ['POST', '/admin/password-resets/:id/reject', resets.rejectReset],
  ['GET', '/admin/stats', admin.stats],
  ['GET', '/admin/renovations', admin.listRenovations],
  ['POST', '/admin/renovations', admin.createRenovation],
  ['PATCH', '/admin/renovations/:id', admin.updateRenovation],
  ['DELETE', '/admin/renovations/:id', admin.deleteRenovation],
  ['POST', '/admin/locations', admin.addLocation],
  ['DELETE', '/admin/locations/:type/:id', admin.deleteLocation],
  ['PATCH', '/admin/locations/:type/:id', admin.setLocationActive],
].map(([method, pattern, handler]) => {
  const keys = [];
  const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}/?$`);
  return { method, regex, keys, handler };
});

function resolvePath(req) {
  const url = new URL(req.url, 'http://localhost');
  let path = url.pathname.replace(/^\/api/, '') || '/';
  // Rewrite Vercel mengirim path asli lewat ?route=...
  const routed = url.searchParams.get('route');
  if ((path === '/' || path === '/index') && routed) path = `/${routed.replace(/^\/+/, '')}`;
  url.searchParams.delete('route');
  return { path, query: Object.fromEntries(url.searchParams) };
}

export default async function handler(req, res) {
  const { path, query } = resolvePath(req);
  try {
    const candidates = routes.filter((r) => r.regex.test(path));
    if (!candidates.length) throw new HttpError(404, 'Endpoint tidak ditemukan');
    const route = candidates.find((r) => r.method === req.method);
    if (!route) {
      res.setHeader('Allow', candidates.map((r) => r.method).join(', '));
      throw new HttpError(405, 'Metode tidak diizinkan');
    }
    const match = route.regex.exec(path);
    const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readJson(req) : {};
    const result = await route.handler({ req, res, params, query, body });
    if (result && typeof result.status === 'number' && 'body' in result) send(res, result.status, result.body);
    else send(res, 200, result ?? { ok: true });
  } catch (err) {
    if (err instanceof HttpError) {
      send(res, err.status, { error: err.message, ...(err.details ? { details: err.details } : {}) });
    } else {
      console.error('[api]', req.method, path, err);
      send(res, 500, { error: 'Terjadi kesalahan di server. Coba lagi beberapa saat.' });
    }
  }
}
