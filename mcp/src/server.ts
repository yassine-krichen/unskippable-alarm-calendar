import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';

import pkg from '../package.json';

import { authenticate, protectedResourceMetadata, type ServerConfig } from './auth';
import { Host } from './host';
import { INSTRUCTIONS, registerTools } from './tools';

/** A plan of 200 alarms is well under this. */
const MAX_BODY_BYTES = 1_048_576;

async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES || request.body === null) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks).text();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/**
 * One request in, one answer out: the server keeps nothing between requests, so any instance can answer any of them. It
 * runs on anything with web Request and Response (Supabase Edge Functions, tests in Node).
 */
export function createRequestHandler(config: ServerConfig): (request: Request) => Promise<Response> {
  const now = config.now ?? (() => new Date());
  return async (request) => {
    if (request.method === 'GET' && new URL(request.url).pathname.endsWith('/oauth-protected-resource')) {
      return Response.json(protectedResourceMetadata(config), { headers: { 'Cache-Control': 'public, max-age=300' } });
    }
    const caller = await authenticate(request, config);
    if (caller instanceof Response) return caller;
    // No server-sent stream and no session to end: a stateless server answers each POST on its own.
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const body = await readBody(request);
    if (body === null) return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'The request is empty or too large.' } }, { status: 413 });

    const server = new McpServer({ name: 'alarm-calendar', title: 'Alarm calendar', version: pkg.version }, { instructions: INSTRUCTIONS });
    registerTools(server, new Host(caller, now));
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await transport.handleRequest(new Request(request.url, { method: 'POST', headers: request.headers, body }));
    } finally {
      await server.close();
    }
  };
}
