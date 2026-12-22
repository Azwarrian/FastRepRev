// Penanda lingkungan. Situs staging (nama host mengandung "staging", mis. fastrep-staging.vercel.app)
// dan server lokal diberi pita peringatan, judul tab berawalan, dan meta noindex supaya
// tidak tertukar dengan situs production dan tidak diindeks mesin pencari.
const host = location.hostname;

export const APP_ENV = /staging/i.test(host) || /^deploy-preview-\d+--/i.test(host)
  ? 'staging'
  : (host === 'localhost' || host === '127.0.0.1' ? 'lokal' : 'production');

const PREFIX = APP_ENV === 'production' ? '' : `[${APP_ENV.toUpperCase()}] `;

export function pageTitle(text) {
  return `${PREFIX}${text} — FastRep`;
}

export function markEnvironment() {
  if (APP_ENV === 'production') return;
  document.documentElement.dataset.env = APP_ENV;

  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex, nofollow';
  document.head.append(robots);

  const bar = document.createElement('div');
  bar.className = 'env-bar';
  bar.setAttribute('role', 'note');
  bar.innerHTML = APP_ENV === 'staging'
    ? '<strong>Situs uji coba (staging).</strong> Data di sini hanya untuk pengujian dan bisa dihapus kapan saja. Situs resmi: <a href="https://fastrep-live.vercel.app">fastrep-live.vercel.app</a>'
    : '<strong>Server lokal.</strong> Mode pengembangan.';
  document.body.prepend(bar);
}
