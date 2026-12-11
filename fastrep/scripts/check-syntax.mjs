// Cek sintaks semua file JS (tanpa menjalankan) — npm run check
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const files = [];
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p); }
  else if (/\.(m?js)$/.test(e.name)) files.push(p);
});
['api', 'lib', 'public/js', 'scripts'].forEach(walk);
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
console.log(`OK — ${files.length} file JS lolos cek sintaks`);
