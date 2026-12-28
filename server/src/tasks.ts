import { db, getSetting } from './db.js';
import { scanStatus, startScan } from './scanner.js';
import { pollQueue } from './queue.js';
import { syncDat } from './datSync.js';
import { matchSystem } from './matcher.js';
import { systemById } from './systems.js';
import { scanBios, syncBiosList } from './bios.js';
import { errorText, log } from './log.js';

interface Task {
  name: string;
  description: string;
  /** 0 = only runs at startup or by hand */
  intervalMs: () => number;
  /** when it runs, if not on a timer */
  trigger?: string;
  run: () => Promise<void>;
  runOnStart?: boolean;
}

interface TaskState {
  running: Promise<void> | null;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  error: string | null;
}

const HOUR = 60 * 60 * 1000;

const scanHours = () => Number(getSetting('scanIntervalHours') ?? 0) || 0;

async function refreshGameLists() {
  const rows = db.prepare('SELECT id FROM systems WHERE folder IS NOT NULL').all() as {
    id: string;
  }[];
  const failed: string[] = [];
  for (const { id } of rows) {
    const def = systemById(id);
    if (!def) continue;
    const result = await syncDat(def);
    if ('error' in result) failed.push(def.name);
    else matchSystem(def.id);
  }
  await syncBiosList().catch(() => failed.push('BIOS files'));
  if (failed.length > 0) throw new Error(`Couldn't refresh: ${failed.join(', ')}`);
}

const TASKS: Record<string, Task> = {
  scan: {
    name: 'Rescan library',
    description: 'Looks for new, changed and removed ROM files',
    intervalMs: () => scanHours() * HOUR,
    run: async () => {
      await startScan();
      if (scanStatus.error) throw new Error(scanStatus.error);
      void rerunTask('bios');
    },
    runOnStart: true,
  },
  bios: {
    name: 'Check BIOS files',
    description: 'Finds BIOS files and works out what each one is',
    intervalMs: () => 0,
    trigger: 'After each library rescan',
    run: scanBios,
  },
  refreshLists: {
    name: 'Refresh game lists',
    description: 'Downloads the latest list of games for every system',
    intervalMs: () => 7 * 24 * HOUR,
    run: refreshGameLists,
  },
  queue: {
    name: 'Check downloads',
    description: 'Updates download progress and imports finished games',
    intervalMs: () => 15_000,
    run: pollQueue,
  },
};

const states = new Map<string, TaskState>(
  Object.keys(TASKS).map((id) => [
    id,
    { running: null, startedAt: null, finishedAt: null, durationMs: null, error: null },
  ]),
);

const schedulerStart = Date.now();

function nextRun(id: string): number | null {
  const interval = TASKS[id].intervalMs();
  if (interval === 0) return null;
  return (states.get(id)!.finishedAt ?? schedulerStart) + interval;
}

/** Starts a task, or joins it if it's already running. Never rejects. */
export function runTask(id: string): Promise<void> | null {
  const task = TASKS[id];
  const state = states.get(id);
  if (!task || !state) return null;
  if (state.running) return state.running;

  const started = Date.now();
  state.startedAt = started;
  state.running = task
    .run()
    .then(
      () => {
        state.error = null;
      },
      (err) => {
        state.error = errorText(err);
        log.error('Tasks', `${task.name} failed: ${state.error}`);
      },
    )
    .finally(() => {
      state.running = null;
      state.finishedAt = Date.now();
      state.durationMs = state.finishedAt - started;
    });
  return state.running;
}

/** Like runTask, but if it's already running, waits and runs it again. */
export async function rerunTask(id: string): Promise<void> {
  await states.get(id)?.running;
  await runTask(id);
}

export function listTasks() {
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
  return Object.entries(TASKS).map(([id, task]) => {
    const state = states.get(id)!;
    return {
      id,
      name: task.name,
      description: task.description,
      intervalMs: task.intervalMs(),
      trigger: task.trigger ?? null,
      running: state.running !== null,
      lastRun: iso(state.finishedAt),
      durationMs: state.durationMs,
      nextRun: iso(nextRun(id)),
      error: state.error,
    };
  });
}

export function startTasks() {
  for (const [id, task] of Object.entries(TASKS)) if (task.runOnStart) void runTask(id);
  setInterval(() => {
    for (const id of Object.keys(TASKS)) {
      const due = nextRun(id);
      if (due !== null && Date.now() >= due) void runTask(id);
    }
  }, 5000).unref();
}
