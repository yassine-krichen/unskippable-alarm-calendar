import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface ServerConfig {
  /** https://<project>.supabase.co */
  supabaseUrl: string;
  /** The publishable (or legacy anon) key: it grants nothing that row level security does not. Never a secret key. */
  publishableKey: string;
  /** The address people paste into their chat app. Default: <supabaseUrl>/functions/v1/mcp. */
  resourceUrl?: string | undefined;
  /** Tests only. */
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export interface Caller {
  userId: string;
  /** Every request it makes carries the person's own token, so row level security decides what it can reach. */
  client: SupabaseClient;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Tokens are about 1 KB. */
const MAX_TOKEN_LENGTH = 8192;

export function resourceUrlOf(config: ServerConfig): string {
  return config.resourceUrl ?? `${config.supabaseUrl}/functions/v1/mcp`;
}

/** RFC 9728: tells a chat app which server signs people in. */
export function protectedResourceMetadata(config: ServerConfig): Record<string, unknown> {
  return {
    resource: resourceUrlOf(config),
    authorization_servers: [`${config.supabaseUrl}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Alarm calendar',
  };
}

/** The 401 that makes a chat app start signing in. */
export function unauthorized(config: ServerConfig, problem?: string): Response {
  const metadata = `${resourceUrlOf(config)}/.well-known/oauth-protected-resource`;
  const error = problem === undefined ? '' : `error="invalid_token", error_description="${problem}", `;
  return Response.json(
    { error: problem === undefined ? 'unauthorized' : 'invalid_token', error_description: problem ?? 'Sign in to use the alarm calendar.' },
    { status: 401, headers: { 'WWW-Authenticate': `Bearer ${error}resource_metadata="${metadata}"`, 'Cache-Control': 'no-store' } }
  );
}

function bearerToken(request: Request): string | null {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]+)$/i.exec(request.headers.get('authorization') ?? '');
  const token = match?.[1];
  return token === undefined || token.length > MAX_TOKEN_LENGTH ? null : token;
}

function clientFor(config: ServerConfig, token?: string): SupabaseClient {
  return createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      ...(token === undefined ? {} : { headers: { Authorization: `Bearer ${token}` } }),
      ...(config.fetchImpl === undefined ? {} : { fetch: config.fetchImpl }),
    },
  });
}

/**
 * The signed-in person behind a request, or the 401 to answer with. The token's signature is checked against the project's
 * own keys, and the database checks it again on every query.
 */
export async function authenticate(request: Request, config: ServerConfig): Promise<Caller | Response> {
  const token = bearerToken(request);
  if (token === null) return unauthorized(config);
  const { data, error } = await clientFor(config).auth.getClaims(token);
  if (error !== null || data === null) return unauthorized(config, 'The sign-in has expired or is not valid.');
  const { claims } = data;
  const valid =
    claims.role === 'authenticated' &&
    claims.is_anonymous !== true &&
    claims.iss === `${config.supabaseUrl}/auth/v1` &&
    typeof claims.sub === 'string' &&
    UUID.test(claims.sub);
  if (!valid) return unauthorized(config, 'This is not a sign-in to the alarm calendar.');
  return { userId: claims.sub, client: clientFor(config, token) };
}
