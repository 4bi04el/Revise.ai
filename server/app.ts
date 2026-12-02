import type { RadarStore } from './radar/store.js';
import { radarRouter } from './radar/routes.js';
import express from 'express';
import path from 'node:path';
import { HttpError, type WorkService } from './works.js';
import { QueueError } from './batch-queue.js';
import { ExportError } from './export-zip.js';
export function createApp(production = false, service?: WorkService, radar?: { store: RadarStore; worksPath: string }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    next();
  });
  app.use('/api', (req, res, next) => {
    const origin = req.get('origin');
    if (!['127.0.0.1:3001', '127.0.0.1:5173'].includes(req.get('host') ?? '') || (origin && !['http://127.0.0.1:3001', 'http://127.0.0.1:5173'].includes(origin)) || req.get('sec-fetch-site') === 'cross-site') {
      res.status(403).json({ error: 'Acesso permitido somente pela aplicação local.' }); return;
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const batchJson = express.json({
    limit: '850kb',
    strict: true,
    verify: (_req, _res, buffer, encoding) => {
      try {
        if (encoding !== 'utf-8') throw new Error();
        new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      } catch {
        throw new HttpError(400, 'Envie o arquivo CSV em UTF-8.');
      }
    },
  });
  app.post('/api/batches/preview', batchJson, async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (!req.body || Object.keys(req.body).length !== 1) throw new HttpError(400, 'Envie o conteúdo do arquivo CSV.');
    res.json(await service.previewBatch(req.body.csv));
  });
  app.post('/api/batches', batchJson, async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    res.status(201).json(await service.importBatch(req.body));
  });
  app.post('/api/radar/regional/import/:sourceId', express.raw({type:['application/rss+xml','application/xml','text/xml','application/gzip'],limit:'2mb'}));
  app.use('/api', express.json({ limit: '55kb', strict: true }));
  if (radar) { const controller = radarRouter(radar.store, radar.worksPath, fetch, service); app.use('/api/radar', controller.router); app.locals.radarIdle = controller.idle; }
  app.get('/api/batches', (_req, res) => res.json(service?.batchQueue.list() ?? []));
  app.post('/api/batches/:id/export/preview', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    res.json(await service.previewExport(req.params.id, req.body));
  });
  app.post('/api/batches/:id/export', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    const { buffer, filename } = await service.exportBatch(req.params.id, req.body);
    res.type('application/zip').setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  });
  app.post('/api/batches/:id/plan', (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json') || !req.body || Object.keys(req.body).length !== 1) throw new HttpError(400, 'Informe o nível de processamento.');
    res.json(service.batchQueue.plan(req.params.id, req.body.level));
  });
  for (const action of ['start', 'resume', 'pause', 'cancel'] as const) {
    app.post(`/api/batches/:id/${action}`, async (req, res) => {
      if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
      if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
      if (req.get('x-revise-executor') !== service.executor.mode) throw new HttpError(409, 'O modo do servidor mudou. Confira novamente o lote.');
      const queue = service.batchQueue;
      if (action === 'start' || action === 'resume') res.json(await queue.start(req.params.id, req.body, action === 'resume'));
      else if (action === 'cancel') res.json(await queue.cancel(req.params.id, req.body));
      else {
        if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length) throw new HttpError(400, 'Envie um objeto vazio para pausar.');
        res.json(await queue.pause(req.params.id));
      }
    });
  }
  app.get('/api/health', (_req, res) => res.json({ status: 'ok', mode: service?.executor.mode ?? 'simulated', aiEnabled: service?.executor.mode === 'codex' }));
  app.post('/api/works/:id/start',async(req,res)=>{if(!service)throw new HttpError(503,'Serviço indisponível.');if(req.body?.confirm!==true||req.body.mode!==service.executor.mode||Object.keys(req.body).some(k=>!['confirm','mode','preset'].includes(k)))throw new HttpError(400,'Confirme o início e o modo atual.');res.json(await service.startRadarDraft(req.params.id,req.body.preset));});
  app.get('/api/works', (_req, res) => res.json(service?.list() ?? []));
  app.get('/api/works/:id', (req, res) => { if (!service) throw new HttpError(503, 'Armazenamento indisponível.'); res.json(service.get(req.params.id)); });
  app.put('/api/works/:id/editorial-summary', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    res.json(await service.saveEditorialSummary(req.params.id, req.body));
  });
  app.delete('/api/works/:id', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (req.body !== undefined) throw new HttpError(400, 'A exclusão recebe apenas o identificador do trabalho na URL.');
    res.json(await service.deleteWork(req.params.id));
  });
  app.post('/api/works', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (req.get('x-revise-executor') !== service.executor.mode) throw new HttpError(409, 'O modo do servidor mudou. Recarregue a página antes de solicitar uma geração.');
    res.status(201).json(await service.create(req.body));
  });
  app.post('/api/works/:id/cancel', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    res.json(await service.cancel(req.params.id));
  });
  app.post('/api/works/:id/comparison', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (req.get('x-revise-executor') !== service.executor.mode) throw new HttpError(409, 'O modo do servidor mudou. Recarregue a página antes de comparar.');
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length) throw new HttpError(400, 'A comparação usa apenas o briefing e as versões salvas.');
    res.json(await service.compare(req.params.id));
  });
  app.post('/api/works/:id/comparison/cancel', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    res.json(await service.cancelComparison(req.params.id));
  });
  app.post('/api/works/:id/revision', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (req.get('x-revise-executor') !== service.executor.mode) throw new HttpError(409, 'O modo do servidor mudou. Recarregue a página antes de revisar.');
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length) throw new HttpError(400, 'A revisão usa somente o briefing, A/B e a análise salvos.');
    res.json(await service.revise(req.params.id));
  });
  app.post('/api/works/:id/revision/cancel', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    res.json(await service.cancelRevision(req.params.id));
  });
  app.post('/api/works/:id/instagram', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (req.get('x-revise-executor') !== service.executor.mode) throw new HttpError(409, 'O modo do servidor mudou. Recarregue a página antes de gerar a legenda.');
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length) throw new HttpError(400, 'A legenda usa somente o briefing e a Versão C salvos.');
    res.json(await service.generateInstagram(req.params.id));
  });
  app.post('/api/works/:id/instagram/cancel', async (req, res) => {
    if (!service) throw new HttpError(503, 'Armazenamento indisponível.');
    if (!req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length) throw new HttpError(400, 'Envie um objeto JSON vazio.');
    res.json(await service.cancelInstagram(req.params.id));
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Operação indisponível.' }));
  if (production) {
    const publicPath = path.resolve(import.meta.dirname, '../../dist');
    app.use(express.static(publicPath, { index: 'index.html' }));
  }
  app.use((_req, res) => res.status(404).json({ error: 'Recurso não encontrado.' }));
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = error instanceof HttpError || error instanceof QueueError || error instanceof ExportError ? error.status : (error as { type?: string })?.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 500;
    res.status(status).json({ error: error instanceof HttpError || error instanceof QueueError || error instanceof ExportError ? error.message : status === 500 ? 'Falha local de armazenamento ou processamento.' : 'Corpo da solicitação inválido ou muito grande.' });
  });
  return app;
}
