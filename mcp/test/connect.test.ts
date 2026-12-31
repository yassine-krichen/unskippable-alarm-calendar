import { describe, expect, it } from 'vitest';

import { authorizationIdOf, checkedReturn, describeApp, returnAddress } from '../connect/request';

describe('the consent page', () => {
  it('sends a sign-in only to https, or to a program on this computer', () => {
    expect(returnAddress('https://claude.ai/api/mcp/auth_callback')?.host).toBe('claude.ai');
    expect(returnAddress('http://localhost:3118/callback')?.host).toBe('localhost:3118');
    for (const bad of ['http://claude.ai/callback', 'javascript:alert(1)', 'data:text/html,x', 'claude://callback', 'https://claude.ai@evil.example/', 'nonsense', '']) {
      expect(returnAddress(bad)).toBeNull();
    }
  });

  it('goes by the address, not by the name an app gives itself', () => {
    expect(describeApp('Claude', 'https://claude.ai/api/mcp/auth_callback')).toEqual({ name: 'Claude', address: 'claude.ai', kind: 'known' });
    expect(describeApp('Claude', 'https://claude.ai.evil.example/callback')).toMatchObject({ address: 'claude.ai.evil.example', kind: 'unknown' });
    expect(describeApp('Claude Code', 'http://127.0.0.1:5000/callback')).toMatchObject({ kind: 'computer' });
    expect(describeApp(`Good\u202Eapp\n${'x'.repeat(200)}`, 'https://example.com/')?.name).toMatch(/^Good app x{51}$/);
    expect(describeApp('  ', 'https://example.com/')?.name).toBe('An app without a name');
  });

  it('goes back only to the address that was shown', () => {
    const shown = 'https://claude.ai/api/mcp/auth_callback';
    expect(checkedReturn(`${shown}?code=abc&state=1`, shown)).toBe(`${shown}?code=abc&state=1`);
    expect(checkedReturn('https://evil.example/?code=abc', shown)).toBeNull();
    expect(checkedReturn('javascript:alert(1)', null)).toBeNull();
  });

  it('takes only a plain request id from the address', () => {
    expect(authorizationIdOf('?authorization_id=ab_C-1')).toBe('ab_C-1');
    expect(authorizationIdOf('?authorization_id=../x')).toBeNull();
    expect(authorizationIdOf('')).toBeNull();
  });
});
