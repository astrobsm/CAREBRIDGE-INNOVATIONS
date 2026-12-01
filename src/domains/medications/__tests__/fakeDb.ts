/**
 * An in-memory stand-in for the Dexie database, enough for the medication
 * chart paths: get / put / toArray / where(field).equals|anyOf, and rw
 * transactions that run one at a time (as IndexedDB runs overlapping
 * read-write transactions on one store). Records are cloned in and out, as
 * IndexedDB does. Every operation yields, so concurrent callers interleave.
 */
type Row = Record<string, unknown> & { id: string };

const clone = <T>(v: T): T => structuredClone(v);
const tick = () => new Promise<void>(r => setTimeout(r, 0));

export interface FakeTable {
  rows: Map<string, Row>;
  get(id: string): Promise<Row | undefined>;
  put(r: Row): Promise<string>;
  toArray(): Promise<Row[]>;
  where(field: string): { equals(v: unknown): { toArray(): Promise<Row[]> }; anyOf(vs: unknown[]): { toArray(): Promise<Row[]> }; above(): never };
  /** Replaces toArray once with a promise the test resolves (to hold a reader mid-way). */
  holdNextToArray?: Promise<void>;
}

export function fakeTable(): FakeTable {
  const rows = new Map<string, Row>();
  const t: FakeTable = {
    rows,
    async get(id) { await tick(); const r = rows.get(id); return r ? clone(r) : undefined; },
    async put(r) { await tick(); rows.set(r.id, clone(r)); return r.id; },
    async toArray() {
      const hold = t.holdNextToArray;
      if (hold) { t.holdNextToArray = undefined; await hold; }
      await tick();
      return [...rows.values()].map(clone);
    },
    where(field) {
      const pick = (f: (v: unknown) => boolean) => ({ toArray: async () => { await tick(); return [...rows.values()].filter(r => f(r[field])).map(clone); } });
      return {
        equals: (v: unknown) => pick(x => x === v),
        anyOf: (vs: unknown[]) => pick(x => vs.includes(x)),
        above: () => { throw new Error('not indexed'); },
      };
    },
  };
  return t;
}

export function fakeDb(names: string[]) {
  const tables: Record<string, FakeTable> = {};
  for (const n of names) tables[n] = fakeTable();
  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    ...tables,
    /** rw transactions one at a time. */
    transaction<T>(_mode: string, _tables: unknown, fn: () => Promise<T>): Promise<T> {
      const run = queue.then(() => fn());
      queue = run.catch(() => undefined);
      return run;
    },
  };
  return db as typeof db & Record<string, FakeTable>;
}

export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}
