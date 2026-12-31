import { useEffect } from 'react';

import { openQuickAdd, type QuickAddKind } from './quick-add-store';

/** Single keys, desktop layout only. Shown next to the button that does the same. */
export const QUICK_ADD_KEYS: Readonly<Record<string, QuickAddKind>> = { t: 'todo', b: 'buy', e: 'event' };

const TYPING = 'input, textarea, select, [contenteditable=true]';
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]';

/** The kind a key press asks for, or null when it is typing, a real shortcut, or meant for an open dialog. */
export function quickAddKindOf(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>, overlayOpen: boolean): QuickAddKind | null {
  if (event.ctrlKey || event.metaKey || event.altKey || overlayOpen) return null;
  if (typeof Element !== 'undefined' && event.target instanceof Element && event.target.closest(TYPING) !== null) return null;
  return QUICK_ADD_KEYS[event.key.toLowerCase()] ?? null;
}

export function useQuickAddShortcuts(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat) return;
      const kind = quickAddKindOf(event, document.querySelector(OVERLAY) !== null);
      if (kind === null) return;
      event.preventDefault();
      openQuickAdd(kind);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
