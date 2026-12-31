import { createRequestHandler } from './server';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): unknown;
};

/**
 * Supabase gives every function its project's address and keys. Only the publishable key is read here, never the secret
 * ones that are in the environment too: everything this server does goes through row level security as the person signed in.
 */
function publishableKey(): string {
  const named = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (named !== undefined) {
    const keys = JSON.parse(named) as Record<string, string>;
    const key = keys['default'] ?? Object.values(keys)[0];
    if (key?.startsWith('sb_publishable_')) return key;
  }
  const legacy = Deno.env.get('SUPABASE_ANON_KEY');
  if (legacy === undefined) throw new Error('The project has no publishable key.');
  return legacy;
}

const supabaseUrl = Deno.env.get('SUPABASE_URL');
if (supabaseUrl === undefined) throw new Error('SUPABASE_URL is not set.');

Deno.serve(createRequestHandler({ supabaseUrl, publishableKey: publishableKey(), resourceUrl: Deno.env.get('MCP_RESOURCE_URL') }));
