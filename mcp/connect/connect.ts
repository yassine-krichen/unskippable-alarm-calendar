import { createClient } from '@supabase/supabase-js';

import { authorizationIdOf, checkedReturn, describeApp } from './request';

// Filled in by build-connect.mjs. Both are public: the app ships them too, and row level security does the guarding.
declare const SUPABASE_URL: string;
declare const SUPABASE_PUBLISHABLE_KEY: string;

// The sign-in lives in this tab's memory only, so nothing stays behind on a borrowed computer.
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

function element<Type extends HTMLElement>(id: string, type: new () => Type): Type {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing`);
  return found;
}

const steps = ['email', 'code', 'consent', 'message'] as const;
type Step = (typeof steps)[number];
const problem = element('problem', HTMLParagraphElement);

function show(step: Step): void {
  for (const name of steps) element(`step-${name}`, HTMLElement).hidden = name !== step;
  problem.textContent = '';
  element(`step-${step}`, HTMLElement).querySelector<HTMLElement>('input, button')?.focus();
}

function stop(title: string, text: string): void {
  element('message-title', HTMLHeadingElement).textContent = title;
  element('message-text', HTMLParagraphElement).textContent = text;
  show('message');
}

/** Runs one step with its buttons off, so a second press cannot send it twice. */
async function busy(step: Step, work: () => Promise<void>): Promise<void> {
  const buttons = element(`step-${step}`, HTMLElement).querySelectorAll('button');
  for (const button of buttons) button.disabled = true;
  problem.textContent = '';
  try {
    await work();
  } catch {
    problem.textContent = 'That did not go through. Check the connection and try again.';
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

function goBack(redirectUrl: string, redirectUri: string | null): void {
  const target = checkedReturn(redirectUrl, redirectUri);
  if (target === null) stop('Not a safe address', 'The app asked to be answered at an address that does not fit. Nothing was sent.');
  else window.location.replace(target);
}

async function askForConsent(authorizationId: string): Promise<void> {
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error !== null) {
    stop('This request has run out', 'Go back to the app and connect again. A request is good for ten minutes.');
    return;
  }
  // Agreed before: Supabase answers with the way back straight away.
  if ('redirect_url' in data) {
    goBack(data.redirect_url, null);
    return;
  }
  const app = describeApp(data.client.name, data.redirect_uri);
  if (app === null) {
    stop('Not a safe address', 'The app asked to be answered at an address that does not fit. Nothing was sent.');
    return;
  }
  element('app-name', HTMLElement).textContent = app.name;
  element('app-address', HTMLElement).textContent = app.address;
  element('account', HTMLElement).textContent = data.user.email;
  const caution = element('caution', HTMLParagraphElement);
  caution.hidden = app.kind === 'known';
  caution.textContent =
    app.kind === 'computer'
      ? 'This is a program on this computer. Allow it only if you started it yourself just now.'
      : 'This is not an address of Claude. Any app can call itself anything, so go by the address, and allow it only if you know it.';
  show('consent');

  const answer = (allow: boolean) => () =>
    busy('consent', async () => {
      const { data: result, error: failure } = await (allow
        ? supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
        : supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true }));
      if (failure !== null) problem.textContent = 'That did not go through. Go back to the app and connect again.';
      else goBack(result.redirect_url, data.redirect_uri);
    });
  element('allow', HTMLButtonElement).onclick = answer(true);
  element('deny', HTMLButtonElement).onclick = answer(false);
}

function start(): void {
  // In a frame, another site could put its own words around the Allow button.
  if (window.top !== window.self) {
    stop('Open this page on its own', 'It does not work inside another page.');
    return;
  }
  const authorizationId = authorizationIdOf(window.location.search);
  if (authorizationId === null) {
    stop('Start in your chat app', 'This page connects a chat app to your alarm calendar. Add the calendar there, and the app brings you back here.');
    return;
  }
  const email = element('email', HTMLInputElement);
  const code = element('code', HTMLInputElement);
  element('form-email', HTMLFormElement).onsubmit = (event) => {
    event.preventDefault();
    void busy('email', async () => {
      // Never makes an account: an address the calendar does not know gets the same answer and no email.
      const { error } = await supabase.auth.signInWithOtp({ email: email.value.trim(), options: { shouldCreateUser: false } });
      if (error !== null && error.status === 429) {
        problem.textContent = 'A code was sent a moment ago. Wait a minute before asking for another.';
        return;
      }
      if (error !== null && error.code !== 'otp_disabled' && error.code !== 'user_not_found') throw error;
      element('sent-to', HTMLElement).textContent = email.value.trim();
      show('code');
    });
  };
  element('form-code', HTMLFormElement).onsubmit = (event) => {
    event.preventDefault();
    void busy('code', async () => {
      const { error } = await supabase.auth.verifyOtp({ email: email.value.trim(), token: code.value.replace(/\s/g, ''), type: 'email' });
      if (error !== null) {
        problem.textContent = 'That code is wrong or has run out.';
        return;
      }
      await askForConsent(authorizationId);
    });
  };
  element('other-email', HTMLButtonElement).onclick = () => show('email');
  show('email');
}

start();
