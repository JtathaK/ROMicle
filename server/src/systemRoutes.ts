import { FastifyInstance } from 'fastify';
import { about, disks, health, resources } from './monitor.js';
import { listTasks, runTask } from './tasks.js';
import { biosOverview } from './bios.js';
import { logEntries, LogLevel } from './log.js';

/** Routes behind the System pages (status, tasks, logs). */
export function registerSystemRoutes(app: FastifyInstance) {
  app.get('/api/system/status', async () => ({ about: about(), disks: await disks() }));
  app.get('/api/system/resources', async () => resources());
  app.get('/api/system/health', async () => health());

  app.get('/api/bios', async () => ({
    ...biosOverview(),
    checking: listTasks().some((t) => t.id === 'bios' && t.running),
  }));

  app.get('/api/system/tasks', async () => listTasks());
  app.post<{ Params: { id: string } }>('/api/system/tasks/:id/run', async (req, reply) => {
    if (!runTask(req.params.id)) return reply.code(404).send({ error: 'Unknown task' });
    return { started: true };
  });

  app.get<{ Querystring: { level?: string } }>('/api/system/logs', async (req) => {
    const level = req.query.level;
    return logEntries(level === 'warn' || level === 'error' ? (level as LogLevel) : 'info');
  });
}
