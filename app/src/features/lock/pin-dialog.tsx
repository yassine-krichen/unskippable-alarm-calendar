import { useState } from 'react';
import { toast } from 'sonner';

import { ResponsiveDialog } from '@/components/responsive-dialog';
import { useNow } from '@/hooks/use-now';
import { hapticSuccess } from '@/lib/haptics';

import { removeLock, setPin, tryPin, useLockStore, waitLeftMs } from './lock-store';
import { PinPad } from './pin-pad';

/** 'set' asks for a new PIN twice, 'change' for the old one first, 'remove' for the old one only. */
export type PinTask = 'set' | 'change' | 'remove';
type Step = 'current' | 'new' | 'repeat';

const TITLES: Record<PinTask, string> = { set: 'Set a PIN', change: 'Change your PIN', remove: 'Turn the lock off' };
const PROMPTS: Record<Step, string> = { current: 'Enter the PIN you have now.', new: 'Choose four digits.', repeat: 'Once more, to be sure.' };

export function PinDialog({ task, onClose }: { task: PinTask | null; onClose: () => void }) {
  return (
    <ResponsiveDialog
      open={task !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={task === null ? '' : TITLES[task]}
      description="Four digits, kept on this device only."
    >
      {task === null ? null : <PinSteps task={task} onClose={onClose} />}
    </ResponsiveDialog>
  );
}

function PinSteps({ task, onClose }: { task: PinTask; onClose: () => void }) {
  const [step, setStep] = useState<Step>(task === 'set' ? 'new' : 'current');
  const [first, setFirst] = useState('');
  const [value, setValue] = useState('');
  const [wrong, setWrong] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = waitLeftMs(useLockStore((state) => state.record), useNow(1000).getTime()) > 0;

  function refuse(text: string, back: Step): void {
    setProblem(text);
    setWrong((count) => count + 1);
    setStep(back);
  }

  async function complete(pin: string): Promise<void> {
    setBusy(true);
    setProblem(null);
    if (step === 'current') {
      const result = await tryPin(pin);
      if (result !== 'ok') refuse('That is not it.', 'current');
      else if (task === 'remove') {
        removeLock();
        toast.success('The lock is off');
        onClose();
      } else setStep('new');
    } else if (step === 'new') {
      setFirst(pin);
      setStep('repeat');
    } else if (pin !== first) {
      refuse('Those two were not the same. Start over.', 'new');
    } else if (await setPin(pin)) {
      hapticSuccess();
      toast.success(task === 'set' ? 'The app is locked with your PIN from now on' : 'PIN changed');
      onClose();
    } else {
      toast.error("This device refused to keep the PIN, so there is no lock.");
      onClose();
    }
    setValue('');
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-center gap-6 py-2">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {waiting ? 'Too many wrong tries. Wait a little.' : (problem ?? PROMPTS[step])}
      </p>
      <PinPad key={step} value={value} onChange={setValue} onComplete={(pin) => void complete(pin)} disabled={busy || (waiting && step === 'current')} wrong={wrong} />
    </div>
  );
}
