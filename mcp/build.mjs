// Bundles the server and everything it uses (core, the command line's commands, the MCP SDK, supabase-js) into one file next
// to the Edge Function's index.ts. The deploy then uploads exactly what pnpm-lock.yaml pinned and fetches no package.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const outfile = join(root, '..', 'supabase', 'functions', 'mcp', 'server.js');

const result = await build({
  entryPoints: [join(root, 'src/edge.ts')],
  outfile,
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  sourcemap: false,
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
});
// platform "browser" already fails on a Node import; this keeps the size honest too.
console.error(`built ${outfile} (${Math.round(Object.values(result.metafile.outputs)[0].bytes / 1024)} KB)`);
