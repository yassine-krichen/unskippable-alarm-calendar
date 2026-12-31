// Builds the page where a person signs in and allows a chat app (docs/mcp.md): mcp/connect/dist, four static files.
//   VITE_SUPABASE_URL=... VITE_SUPABASE_PUBLISHABLE_KEY=... pnpm --filter @alarm-calendar/mcp build:connect
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const source = join(dirname(fileURLToPath(import.meta.url)), 'connect');
const target = join(source, 'dist');

const url = new URL(process.env.VITE_SUPABASE_URL ?? 'missing:').origin;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';
if (!url.startsWith('https://') && !url.startsWith('http://127.0.0.1')) throw new Error('VITE_SUPABASE_URL must be the https address of the project.');
// A secret key here would be published to everyone.
const legacyRole = key.split('.').length === 3 ? JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role : undefined;
if (!key.startsWith('sb_publishable_') && legacyRole !== 'anon') throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY must be the publishable (or legacy anon) key.');

mkdirSync(target, { recursive: true });
await build({
  entryPoints: [join(source, 'connect.ts')],
  outfile: join(target, 'connect.js'),
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
  logLevel: 'warning',
  define: { SUPABASE_URL: JSON.stringify(url), SUPABASE_PUBLISHABLE_KEY: JSON.stringify(key) },
});
writeFileSync(join(target, 'index.html'), readFileSync(join(source, 'index.html'), 'utf8').replace('__SUPABASE_URL__', url));
copyFileSync(join(source, 'connect.css'), join(target, 'connect.css'));
copyFileSync(join(source, '..', '..', 'app', 'public', 'favicon.svg'), join(target, 'favicon.svg'));
console.error(`built ${target}`);
