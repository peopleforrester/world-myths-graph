// ABOUTME: The page's handle on the Relate worker: open the store, run Cypher, and report every statement.
// ABOUTME: Each query resolves to Relate's envelope plus its time in milliseconds.

export interface Envelope {
  columns: string[];
  rows: Record<string, unknown>[];
  ms: number;
}
export type Progress = (done: number, total: number, stage: string) => void;
export type Listener = (statement: string, params: Record<string, unknown> | undefined, env: Envelope) => void;

export class Engine {
  private worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  private next = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: Progress }>();
  private listeners: Listener[] = [];

  constructor() {
    this.worker.onmessage = (e) => {
      const m = e.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.kind === 'progress') return p.progress?.(m.done, m.total, m.stage);
      this.pending.delete(m.id);
      if (m.kind === 'error') p.reject(new Error(m.message));
      else p.resolve(m.result);
    };
  }

  private call<T>(msg: Record<string, unknown>, progress?: Progress): Promise<T> {
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject, progress });
      this.worker.postMessage({ id, ...msg });
    });
  }

  open(progress: Progress): Promise<{ version: string; cached: boolean }> {
    return this.call<{ version: string; cached: boolean }>({ kind: 'open', base: import.meta.env.BASE_URL }, progress);
  }

  async query(statement: string, params?: Record<string, unknown>): Promise<Envelope> {
    const env = await this.call<Envelope>({ kind: 'query', statement, params });
    for (const l of this.listeners) l(statement, params, env);
    return env;
  }

  onQuery(l: Listener) {
    this.listeners.push(l);
  }
}
