import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { BrandMark } from '@/components/brand-mark';
import { Button } from '@/components/ui/button';
import { requestSignInCode } from '@/features/auth/auth-api';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { CodeStep } from '@/features/auth/auth-screen';
import { useAuthStore } from '@/features/auth/auth-store';
import { useNow } from '@/hooks/use-now';

import { askBiometric, isBiometricReady } from './app-lock-plugin';
import { removeLock, tryPin, unlock, useLockStore, waitLeftMs } from './lock-store';
import { PinPad } from './pin-pad';
import { useAutoLock } from './use-auto-lock';

const OPENING_MS = 450;

/**
 * The curtain over the signed-in app. The app stays mounted behind it, so the alarms keep being scheduled, answers keep
 * being saved and a half-written form is still there after unlocking; index.css hides everything but this screen while
 * the body carries `data-locked`. Alarms ring in a window of their own and never see it.
 */
export function LockGate() {
  const locked = useLockStore((state) => state.locked);
  useAutoLock();
  useLayoutEffect(() => {
    document.body.toggleAttribute('data-locked', locked);
    return () => document.body.removeAttribute('data-locked');
  }, [locked]);
  return locked ? createPortal(<LockScreen />, document.body) : null;
}

function LockScreen() {
  const email = useAuthStore((state) => state.session?.user.email ?? null);
  const [forgot, setForgot] = useState(false);
  useEffect(() => {
    // Escape would close a form that is still open behind the curtain.
    const swallow = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', swallow, { capture: true });
    return () => window.removeEventListener('keydown', swallow, { capture: true });
  }, []);
  return (
    <div data-lock-screen role="dialog" aria-modal="true" aria-label="Alarm Calendar is locked" className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-y-auto bg-background px-6 py-8 text-foreground">
      {forgot && email !== null ? <Recover email={email} onBack={() => setForgot(false)} /> : <EnterPin onForgot={() => setForgot(true)} />}
    </div>
  );
}

/** 's...@example.com': enough to know which mailbox to open, not enough to read off a locked screen. */
function maskEmail(email: string): string {
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 1)}...@${domain}`;
}

function waitText(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : 'an hour';
}

function EnterPin({ onForgot }: { onForgot: () => void }) {
  const record = useLockStore((state) => state.record);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(0);
  const [opening, setOpening] = useState(false);
  const [checking, setChecking] = useState(false);
  const now = useNow(1000);
  const left = waitLeftMs(record, now.getTime());
  const biometric = record?.biometric === true;
  const asked = useRef(false);

  const open = useCallback(() => {
    setOpening(true);
    window.setTimeout(unlock, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : OPENING_MS);
  }, []);
  const ask = useCallback(async () => {
    if ((await isBiometricReady()) && (await askBiometric())) open();
  }, [open]);

  // The system prompt comes up by itself, once, when there is somebody in front of the screen.
  useEffect(() => {
    if (!biometric) return;
    const show = (): void => {
      if (asked.current || document.visibilityState !== 'visible') return;
      asked.current = true;
      void ask();
    };
    show();
    document.addEventListener('visibilitychange', show);
    return () => document.removeEventListener('visibilitychange', show);
  }, [biometric, ask]);

  async function check(value: string): Promise<void> {
    setChecking(true);
    const result = await tryPin(value);
    setChecking(false);
    if (result === 'ok') {
      open();
      return;
    }
    setPin('');
    if (result === 'wrong') setWrong((count) => count + 1);
  }

  return (
    <div className="flex w-full flex-col items-center gap-8">
      <div className="flex flex-col items-center gap-4 text-center">
        <BrandMark full settled={opening} className="size-24" />
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight">Enter your PIN</h1>
          <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
            {left > 0 ? `Too many wrong tries. Try again in ${waitText(left)}.` : wrong > 0 ? 'That is not it.' : 'Alarms still ring while this is locked.'}
          </p>
        </div>
      </div>
      <PinPad value={pin} onChange={setPin} onComplete={(value) => void check(value)} disabled={left > 0 || checking || opening} wrong={wrong} onBiometric={biometric ? () => void ask() : undefined} />
      <Button variant="ghost" size="sm" onClick={onForgot}>
        I forgot my PIN
      </Button>
    </div>
  );
}

/** Signing in again with a code by email proves it is them: the lock comes off. Nothing is signed out, so alarms keep ringing. */
function Recover({ email, onBack }: { email: string; onBack: () => void }) {
  const shownEmail = maskEmail(email);
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(): Promise<void> {
    setSending(true);
    setError(null);
    const result = await requestSignInCode(email);
    setSending(false);
    if (result.error === null) setSent(true);
    else setError(authErrorMessage(result.error));
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      {sent ? (
        <CodeStep email={email} shownEmail={shownEmail} onChangeEmail={onBack} backLabel="Back" onVerified={removeLock} />
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Forgot your PIN?</h1>
            <p className="text-sm text-muted-foreground">
              Sign in again with a code sent to {shownEmail}. That takes the lock off, and you can set a new PIN in Settings. Your alarms and history stay as
              they are.
            </p>
          </div>
          {error === null ? null : (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button size="lg" disabled={sending} onClick={() => void send()}>
            Send code
          </Button>
          <Button variant="ghost" onClick={onBack}>
            Back
          </Button>
        </>
      )}
    </div>
  );
}
