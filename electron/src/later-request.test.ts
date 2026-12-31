import { describe, expect, it } from 'vitest';

import { parseAnswerWaitingRequest, parseDecidingRequest, parseFocusMinutes } from './later-request';

const ID = '11111111-1111-4111-8111-111111111111@2026-03-01T08:00:00.000Z';

describe('focus and waiting requests from the windows', () => {
  it('reads a choice being opened or left', () => {
    expect(parseDecidingRequest({ occurrenceId: ID, open: true, extra: 1 })).toEqual({ occurrenceId: ID, open: true });
    for (const bad of [null, 'x', {}, { occurrenceId: ID }, { occurrenceId: ID, open: 'yes' }, { occurrenceId: 1, open: true }]) {
      expect(parseDecidingRequest(bad)).toBeNull();
    }
  });

  it('reads a focus length, null for until stopped', () => {
    expect(parseFocusMinutes(null)).toBeNull();
    expect(parseFocusMinutes(25)).toBe(25);
    for (const bad of [undefined, 2.5, '25', Number.NaN, {}]) expect(parseFocusMinutes(bad)).toBeUndefined();
  });

  it('reads an answer to a waiting item and nothing else', () => {
    expect(parseAnswerWaitingRequest({ occurrenceId: ID, answer: { kind: 'done', minutes: 5 } })).toEqual({ occurrenceId: ID, answer: { kind: 'done' } });
    expect(parseAnswerWaitingRequest({ occurrenceId: ID, answer: { kind: 'move', minutes: 30 } })).toEqual({
      occurrenceId: ID,
      answer: { kind: 'move', minutes: 30 },
    });
    for (const bad of [
      null,
      { occurrenceId: 'not-an-id', answer: { kind: 'done' } },
      { occurrenceId: ID },
      { occurrenceId: ID, answer: { kind: 'delete' } },
      { occurrenceId: ID, answer: { kind: 'move' } },
    ]) {
      expect(parseAnswerWaitingRequest(bad)).toBeNull();
    }
  });
});
