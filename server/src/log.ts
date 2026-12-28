/** App log: goes to the console (docker logs) and to an in-memory buffer for System → Logs. */

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  time: string;
  level: LogLevel;
  source: string;
  message: string;
}

const MAX_ENTRIES = 1000;
const entries: LogEntry[] = [];
let nextId = 1;

/** Keys and passwords can turn up in URLs inside error messages — never store them. */
function redact(text: string): string {
  return text
    .replace(/((?:api_?key|password|passkey|token|sid)["']?\s*[=:]\s*["']?)[^\s&"',;]+/gi, '$1***')
    .replace(/(\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1***@');
}

export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return redact(String(err));
  const cause = err.cause instanceof Error ? err.cause.message : '';
  return redact(cause && cause !== err.message ? `${err.message} (${cause})` : err.message);
}

function write(level: LogLevel, source: string, message: string) {
  const entry: LogEntry = {
    id: nextId++,
    time: new Date().toISOString(),
    level,
    source,
    message: redact(message),
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  const line = `${entry.time} [${level}] ${source}: ${entry.message}`;
  if (level === 'error') console.error(line);
  else console.log(line);
}

export const log = {
  info: (source: string, message: string) => write('info', source, message),
  warn: (source: string, message: string) => write('warn', source, message),
  error: (source: string, message: string) => write('error', source, message),
};

const RANK: Record<LogLevel, number> = { info: 0, warn: 1, error: 2 };

/** Newest first, at or above the given level. */
export function logEntries(minLevel: LogLevel = 'info'): LogEntry[] {
  return entries.filter((e) => RANK[e.level] >= RANK[minLevel]).reverse();
}

/** Feeds the web server's own (pino, JSON lines) messages into the same log. */
export const serverLogStream = {
  write(line: string) {
    try {
      const { level, msg, err } = JSON.parse(line) as {
        level: number;
        msg?: string;
        err?: { message?: string };
      };
      const text = msg || err?.message || line.trim();
      if (level >= 50) log.error('Server', text);
      else if (level >= 40) log.warn('Server', text);
      else log.info('Server', text);
    } catch {
      log.info('Server', line.trim());
    }
  },
};
