/** What the consent page tells the person about the app that asks, decided apart from the page so it can be tested. */

export interface AskingApp {
  /** Whatever the app called itself. Anyone can choose any name, so it is never shown without the address. */
  name: string;
  /** Where the sign-in would be sent. */
  address: string;
  /** 'known': a Claude address. 'computer': a program on this computer. 'unknown': anything else. */
  kind: 'known' | 'computer' | 'unknown';
}

const KNOWN_HOSTS = new Set(['claude.ai', 'claude.com']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The address a sign-in may be sent to: https, or plain http to a program on this same computer. Null for anything else. */
export function returnAddress(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username !== '' || url.password !== '') return null;
  if (url.protocol === 'https:') return url;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname) ? url : null;
}

export function describeApp(clientName: string, redirectUri: string): AskingApp | null {
  const url = returnAddress(redirectUri);
  if (url === null) return null;
  const name = clientName.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60) || 'An app without a name';
  const kind = LOOPBACK_HOSTS.has(url.hostname) ? 'computer' : KNOWN_HOSTS.has(url.hostname) ? 'known' : 'unknown';
  return { name, address: url.host, kind };
}

/** The address to go back to, only if it is the one the person was shown. */
export function checkedReturn(redirectUrl: string, redirectUri: string | null): string | null {
  const url = returnAddress(redirectUrl);
  if (url === null) return null;
  if (redirectUri !== null && returnAddress(redirectUri)?.origin !== url.origin) return null;
  return url.href;
}

export function authorizationIdOf(search: string): string | null {
  const id = new URLSearchParams(search).get('authorization_id');
  return id !== null && /^[\w-]{1,200}$/.test(id) ? id : null;
}
