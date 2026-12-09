// ABOUTME: The dedicated worker that runs Relate's WebAssembly engine over an OPFS store of the myth graph.
// ABOUTME: Loads the snapshot once per version, then answers Cypher from the page, one handle, as Relate requires.
import type { RelateDb } from '@relate/relate-wasm';
import { FULLTEXT, LABELS, constraints, loadNodes, loadRels } from './schema.ts';

interface RelateModule {
  default: (init: { module_or_path: string }) => Promise<unknown>;
  RelateDb: typeof RelateDb;
}
interface RawEnvelope {
  columns?: string[];
  rows?: Record<string, unknown>[];
  error?: string;
}

interface Snapshot {
  version: string;
  nodes: Record<string, Record<string, unknown>[]>;
  rels: Record<string, Record<string, unknown>[]>;
}
type Msg =
  | { id: number; kind: 'open'; base: string }
  | { id: number; kind: 'query'; statement: string; params?: Record<string, unknown> };

const BATCH = 1000;
let db: RelateDb | null = null;

function run(statement: string, params?: Record<string, unknown>) {
  const t0 = performance.now();
  if (!db) throw new Error('the store is not open');
  const env = JSON.parse(db.execute(statement, params ? JSON.stringify(params) : null)) as RawEnvelope;
  if (env.error) throw new Error(`${env.error}\n  in: ${statement.slice(0, 160)}`);
  return { ...env, ms: performance.now() - t0 };
}

async function open(id: number, base: string) {
  const engine = (f: string) => new URL(`${base}relate/${f}`, self.location.origin).href;
  const relate = (await import(/* @vite-ignore */ engine('relate.js'))) as RelateModule;
  await relate.default({ module_or_path: engine('relate_bg.wasm') });
  const progress = (done: number, total: number, stage: string) =>
    self.postMessage({ id, kind: 'progress', done, total, stage });

  progress(0, 1, 'Fetching the myths');
  const snap: Snapshot = await (await fetch(`${base}data/myths-snapshot.json`)).json();
  db = await relate.RelateDb.open(`opfs://myths-${snap.version}`);
  const have = run('MATCH (m:Meta {key: "version"}) RETURN m.value AS v');
  if (have.rows?.[0]?.v === snap.version) {
    return { version: snap.version, cached: true };
  }
  db.reset();
  const jobs: [string, string, Record<string, unknown>[]][] = [];
  for (const label of LABELS) {
    for (let i = 0; i < (snap.nodes[label]?.length ?? 0); i += BATCH) {
      jobs.push(['node', label, snap.nodes[label].slice(i, i + BATCH)]);
    }
  }
  for (const [type, rows] of Object.entries(snap.rels)) {
    for (let i = 0; i < rows.length; i += BATCH) jobs.push(['rel', type, rows.slice(i, i + BATCH)]);
  }
  for (const c of constraints()) run(c);
  db.begin();
  try {
    jobs.forEach(([kind, name, rows], i) => {
      run(kind === 'node' ? loadNodes(name) : loadRels(name), { rows });
      progress(i + 1, jobs.length, kind === 'node' ? `Raising the ${name.toLowerCase()}s` : `Binding ${name}`);
    });
    run('CREATE (:Meta {key: "version", value: $v})', { v: snap.version });
    db.commit();
  } catch (e) {
    db.rollback();
    throw e;
  }
  run(FULLTEXT);
  return { version: snap.version, cached: false };
}

self.onmessage = async (event: MessageEvent<Msg>) => {
  const m = event.data;
  try {
    if (m.kind === 'open') {
      self.postMessage({ id: m.id, kind: 'done', result: await open(m.id, m.base) });
    } else {
      if (!db) throw new Error('the store is not open yet');
      self.postMessage({ id: m.id, kind: 'done', result: run(m.statement, m.params) });
    }
  } catch (e) {
    self.postMessage({ id: m.id, kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
