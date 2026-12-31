import { useEffect } from 'react';
import { useNavigate } from 'react-router';

import { AlarmEngine } from '@/features/alarm-adapter/alarm-engine-plugin';
import { subscribeAppResume } from '@/lib/app-resume';
import { detectPlatform } from '@/lib/platform';

import { useOpenChecklistStore } from './open-checklist';

/** Android only: after Done on an alarm with a checklist, the app comes up on Today with that list open. */
export function useChecklistRequest(): void {
  const navigate = useNavigate();

  useEffect(() => {
    if (detectPlatform() !== 'android') return;
    const take = (): void => {
      AlarmEngine.takeChecklistRequest()
        .then(({ eventId }) => {
          if (eventId === null) return;
          useOpenChecklistStore.getState().choose(eventId);
          navigate('/today');
        })
        .catch(() => undefined);
    };
    take();
    return subscribeAppResume(take);
  }, [navigate]);
}
