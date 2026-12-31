import { LockIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

import { askBiometric, isBiometricReady } from './app-lock-plugin';
import { LOCK_AFTER_MINUTES, getHideDetails, lock, setHideDetails, updateLock, useLockStore } from './lock-store';
import { PinDialog, type PinTask } from './pin-dialog';

function afterLabel(minutes: number): string {
  if (minutes === 0) return 'As soon as I leave';
  if (minutes === 60) return 'After an hour';
  return minutes === 1 ? 'After a minute' : `After ${minutes} minutes`;
}

/** The app lock of this device, and what its alarms show. Saved at once, not with the form around it. */
export function LockSettings() {
  const record = useLockStore((state) => state.record);
  const [task, setTask] = useState<PinTask | null>(null);
  const [biometricReady, setBiometricReady] = useState(false);
  const [hidden, setHidden] = useState(getHideDetails);

  useEffect(() => {
    void isBiometricReady().then(setBiometricReady);
  }, []);

  async function changeBiometric(on: boolean): Promise<void> {
    // Asked once now, so a sensor that does not work is found out here and not at the lock screen.
    if (on && !(await askBiometric())) return;
    updateLock({ biometric: on });
  }

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <div className="flex flex-1 flex-col gap-1">
          <FieldLabel htmlFor="settings-lock">Lock the app with a PIN</FieldLabel>
          <FieldDescription>Keeps curious eyes out of your calendar. Alarms still ring and can be answered while it is locked.</FieldDescription>
        </div>
        <Switch id="settings-lock" checked={record !== null} onCheckedChange={(on) => setTask(on ? 'set' : 'remove')} />
      </Field>
      {record === null ? null : (
        <>
          {biometricReady ? (
            <Field orientation="horizontal">
              <div className="flex flex-1 flex-col gap-1">
                <FieldLabel htmlFor="settings-biometric">Fingerprint or face</FieldLabel>
                <FieldDescription>The PIN always works too.</FieldDescription>
              </div>
              <Switch id="settings-biometric" checked={record.biometric} onCheckedChange={(on) => void changeBiometric(on)} />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="settings-lock-after">Lock when not used</FieldLabel>
            <Select
              value={record.lockAfterMin}
              items={LOCK_AFTER_MINUTES.map((minutes) => ({ value: minutes, label: afterLabel(minutes) }))}
              onValueChange={(next) => {
                if (typeof next === 'number') updateLock({ lockAfterMin: next });
              }}
            >
              <SelectTrigger id="settings-lock-after" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOCK_AFTER_MINUTES.map((minutes) => (
                  <SelectItem key={minutes} value={minutes}>
                    {afterLabel(minutes)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>It also locks every time the app starts.</FieldDescription>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setTask('change')}>
              Change PIN
            </Button>
            <Button type="button" variant="outline" onClick={lock}>
              <LockIcon data-icon="inline-start" />
              Lock now
            </Button>
          </div>
        </>
      )}
      <Field orientation="horizontal">
        <div className="flex flex-1 flex-col gap-1">
          <FieldLabel htmlFor="settings-hide-details">Hide titles and notes on alarms</FieldLabel>
          <FieldDescription>The alarm screen and its notifications say "Alarm" instead, on this device. A prayer still says that it is one.</FieldDescription>
        </div>
        <Switch
          id="settings-hide-details"
          checked={hidden}
          onCheckedChange={(on) => {
            setHidden(on);
            if (!setHideDetails(on)) toast.error("Couldn't remember this on this device. It holds until the app restarts.");
          }}
        />
      </Field>
      <PinDialog task={task} onClose={() => setTask(null)} />
    </FieldGroup>
  );
}
