import { describe, it, expect } from 'vitest';
import {
  parseNavRecord,
  startNavRecord,
  recordNavigation,
  canGoBack,
  canGoForward,
  backAction,
  type NavRecord,
} from '../navHistory';

const rec = (idx: number, max: number, floor = 0): NavRecord => ({ idx, max, floor });

describe('startNavRecord', () => {
  it('a page opened directly starts with nothing behind or ahead', () => {
    const r = startNavRecord(null, 0);
    expect(r).toEqual({ idx: 0, max: 0, floor: 0 });
    expect(canGoBack(r)).toBe(false);
    expect(canGoForward(r)).toBe(false);
  });

  it('the first page after sign-in is the floor, even deep in the tab history', () => {
    const r = startNavRecord(null, 3);
    expect(r).toEqual({ idx: 3, max: 3, floor: 3 });
    expect(canGoBack(r)).toBe(false);
  });

  it('a reload keeps the stored record', () => {
    const r = startNavRecord(rec(2, 5, 0), 2);
    expect(r).toEqual({ idx: 2, max: 5, floor: 0 });
    expect(canGoBack(r)).toBe(true);
    expect(canGoForward(r)).toBe(true);
  });

  it('a fresh page load (address typed, link opened) ignores the stored record', () => {
    expect(startNavRecord(rec(2, 5, 0), 0, 'navigate')).toEqual({ idx: 0, max: 0, floor: 0 });
    expect(startNavRecord(rec(2, 5, 0), 2, 'reload')).toEqual({ idx: 2, max: 5, floor: 0 });
    expect(startNavRecord(rec(2, 5, 0), 2, 'back_forward')).toEqual({ idx: 2, max: 5, floor: 0 });
    expect(startNavRecord(rec(2, 5, 0), 2, null)).toEqual({ idx: 2, max: 5, floor: 0 });
  });

  it('an unknown index falls back to the stored one, or 0', () => {
    expect(startNavRecord(rec(4, 6, 1), null)).toEqual({ idx: 4, max: 6, floor: 1 });
    expect(startNavRecord(null, null)).toEqual({ idx: 0, max: 0, floor: 0 });
  });
});

describe('recordNavigation', () => {
  it('a push moves on and cuts off what was ahead', () => {
    let r = rec(0, 0);
    r = recordNavigation(r, 'PUSH', 1);
    r = recordNavigation(r, 'PUSH', 2);
    expect(r).toEqual(rec(2, 2));
    r = recordNavigation(r, 'POP', 1);
    expect(canGoForward(r)).toBe(true);
    r = recordNavigation(r, 'PUSH', 2);
    expect(r).toEqual(rec(2, 2));
    expect(canGoForward(r)).toBe(false);
  });

  it('browser back and forward keep the record in step', () => {
    let r = rec(3, 3);
    r = recordNavigation(r, 'POP', 1);
    expect(r).toEqual(rec(1, 3));
    expect(canGoBack(r)).toBe(true);
    expect(canGoForward(r)).toBe(true);
    r = recordNavigation(r, 'POP', 3);
    expect(r).toEqual(rec(3, 3));
    expect(canGoForward(r)).toBe(false);
  });

  it('a replace keeps what was ahead', () => {
    const r = recordNavigation(rec(1, 4), 'REPLACE', 1);
    expect(r).toEqual(rec(1, 4));
    expect(canGoForward(r)).toBe(true);
  });

  it('counts for itself when the index is unknown', () => {
    expect(recordNavigation(rec(2, 2), 'PUSH', null)).toEqual(rec(3, 3));
    expect(recordNavigation(rec(2, 5), 'REPLACE', null)).toEqual(rec(2, 5));
    expect(recordNavigation(rec(2, 5), 'POP', null)).toEqual(rec(1, 5));
    expect(recordNavigation(rec(0, 0), 'POP', null)).toEqual(rec(0, 0));
  });

  it('going back below the floor lowers the floor', () => {
    expect(recordNavigation(rec(3, 3, 3), 'POP', 2)).toEqual(rec(2, 3, 2));
  });
});

describe('backAction', () => {
  it('steps back through history when there is a page behind', () => {
    expect(backAction(rec(2, 2), false)).toEqual({ type: 'history' });
    expect(backAction(rec(2, 2), true)).toEqual({ type: 'history' });
  });

  it('goes to the dashboard from a page opened directly', () => {
    expect(backAction(rec(0, 0), false)).toEqual({ type: 'home' });
    expect(backAction(rec(4, 6, 4), false)).toEqual({ type: 'home' });
  });

  it('does nothing on the dashboard with nothing behind', () => {
    expect(backAction(rec(0, 0), true)).toEqual({ type: 'none' });
  });
});

describe('parseNavRecord', () => {
  it('reads a stored record', () => {
    expect(parseNavRecord(JSON.stringify({ idx: 1, max: 3, floor: 0 }))).toEqual(rec(1, 3, 0));
  });

  it('rejects anything else', () => {
    expect(parseNavRecord(null)).toBeNull();
    expect(parseNavRecord('')).toBeNull();
    expect(parseNavRecord('not json')).toBeNull();
    expect(parseNavRecord('null')).toBeNull();
    expect(parseNavRecord(JSON.stringify({ idx: -1, max: 3, floor: 0 }))).toBeNull();
    expect(parseNavRecord(JSON.stringify({ idx: 4, max: 3, floor: 0 }))).toBeNull();
    expect(parseNavRecord(JSON.stringify({ idx: 1, max: 3, floor: 2 }))).toBeNull();
    expect(parseNavRecord(JSON.stringify({ idx: 1.5, max: 3, floor: 0 }))).toBeNull();
  });
});
