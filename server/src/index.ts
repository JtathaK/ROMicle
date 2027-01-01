import Fastify, { LogController } from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { registerRoutes } from './routes.js';
import { registerSystemRoutes } from './systemRoutes.js';
import { registerCollectionRoutes } from './collectionRoutes.js';
import { startTasks } from './tasks.js';
import { startMonitor, version } from './monitor.js';
import { log, serverLogStream } from './log.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = Fastify({
  logger: { level: 'info', stream: serverLogStream },
  // the UI polls, which would drown out everything else
  logController: new LogController({ disableRequestLogging: true }),
});

registerRoutes(app);
registerSystemRoutes(app);
registerCollectionRoutes(app);

// serve the built frontend when present (production / docker)
const webDist = path.resolve(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(webDist)) {
  app.register(fastifyStatic, { root: webDist });
  app.setNotFoundHandler((req, reply) => {
    if (req.raw.url?.startsWith('/api/')) {
      reply.code(404).send({ error: 'Not found' });
    } else {
      reply.type('text/html').send(fs.readFileSync(path.join(webDist, 'index.html')));
    }
  });
}

try {
  await app.listen({ port: config.port, host: config.host });
  log.info('Server', `ROMicle ${version} started`);
  log.info('Server', `ROM folder: ${config.romsDir}, config folder: ${config.configDir}`);
  startMonitor();
  startTasks();
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
