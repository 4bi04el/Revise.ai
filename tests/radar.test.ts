import { configureRadar, configuredRadarSnapshot } from './helpers/radar-fixtures';
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectRadar } from '../server/radar/collector.js';
import { collectSource, parseRssXml, RadarFetchError } from '../server/radar/connectors.js';
import { RadarStore } from '../server/radar/store.js';
import { makeRadarRun, parseRadarSource, radarSourceCatalog, type EditorialSpace } from '../shared/radar.js';

const activeRoots: string[] = [];
const date = '2026-11-12T12:00:00.000Z';
const feed = (title = 'IA e pesquisa', url = 'https://example.org/story', summary = '<p>Resumo <b>original</b>.</p>') => `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><item><title>${title}</title><link>${url}</link><guid>story-1</guid><pubDate>Wed, 12 Nov 2026 10:00:00 GMT</pubDate><description><![CDATA[${summary}]]></description></item></channel></rss>`;
const response = (body: string, contentType = 'application/rss+xml', status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { 'content-type': contentType, ...headers } });
async function tempStore() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'reviseai-radar-'));
  activeRoots.push(root);
  const store=await RadarStore.open(path.join(root,'radar'),date);
  await configureRadar(store);
  return {root,store};
}
afterEach(async () => { await Promise.all(activeRoots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
function fetchMap(entries: Record<string, Response | (() => Response)>, calls: string[] = []) {
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    const result = entries[url];
    if (!result) return new Response('not found', { status: 404 });
    return typeof result === 'function' ? result() : result;
  };
  return { fetcher, calls };
}

describe('Radar multiprojetos — contratos e conectores', () => {
  it('cria somente o espaço inicial e persiste em arquivo separado dos trabalhos', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'reviseai-radar-isolation-'));
    activeRoots.push(root);
    await mkdir(path.join(root, 'assuntos'), { recursive: true });
    await writeFile(path.join(root, 'works.json'), '{"marker":"preservar"}');
    await writeFile(path.join(root, 'assuntos', 'existente.md'), 'conteúdo editorial preservado');
    const radar = await RadarStore.open(path.join(root, 'data-radar'), date);
    expect(radar.listSpaces().map(space => space.name)).toEqual(['Meu espaço editorial', 'Minha região']);
    expect(radar.listSpaces()[0].interests).toEqual([]);
    expect(radar.read().sources).toEqual([]);
    await radar.close();
    expect(await readFile(path.join(root, 'works.json'), 'utf8')).toBe('{"marker":"preservar"}');
    expect(await readFile(path.join(root, 'assuntos', 'existente.md'), 'utf8')).toBe('conteúdo editorial preservado');
    const reopened = await RadarStore.open(path.join(root, 'data-radar'), date);
    expect(reopened.listSpaces()).toHaveLength(2);
    await reopened.close();
  });

  it('valida o catálogo fixo e rejeita URLs de fonte alteradas', () => {
    expect(() => parseRadarSource({ ...radarSourceCatalog[0], url: 'http://127.0.0.1/private', enabled: true, createdAt: date })).toThrow(/URL fora da lista fixa/);
  });

  it('lê RSS, normaliza entidades, datas e links relativos sem executar conteúdo', () => {
    const parsed = parseRssXml(feed('IA &amp; ciência', '/artigo', '<p>Texto <script>não executar</script><strong>útil</strong></p>'), 'google-developers-blog');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({ title: 'IA & ciência', summary: 'Texto útil', url: 'https://developers.googleblog.com/artigo', publishedAt: '2026-11-12T10:00:00.000Z' });
    expect(parsed.items[0].id).toMatch(/^[a-f0-9]{64}$/);
  });

  it('aceita feed vazio e rejeita XML malformado ou com DTD', () => {
    expect(parseRssXml('<rss version="2.0"><channel/></rss>', 'google-developers-blog').items).toEqual([]);
    expect(() => parseRssXml('<rss><channel><item></channel></rss>', 'google-developers-blog')).toThrow();
    expect(() => parseRssXml('<!DOCTYPE rss [<!ENTITY x "bad">]><rss><channel/></rss>', 'google-developers-blog')).toThrow();
  });

  it('limita RSS a 20 registros por fonte', () => {
    const items = Array.from({ length: 25 }, (_, i) => `<item><title>Item ${i}</title><link>https://example.org/${i}</link><guid>${i}</guid></item>`).join('');
    expect(parseRssXml(`<rss><channel>${items}</channel></rss>`, 'google-developers-blog').items).toHaveLength(20);
  });

  it('consulta Hacker News pelos endpoints JSON oficiais e limita os detalhes a 20', async () => {
    const source = { ...radarSourceCatalog[2], enabled: true, createdAt: date };
    const ids = Array.from({ length: 30 }, (_, index) => index + 1);
    const entries: Record<string, Response> = { [source.url]: response(JSON.stringify(ids), 'application/json') };
    for (const id of ids) entries[`https://hacker-news.firebaseio.com/v0/item/${id}.json`] = response(JSON.stringify({ id, type: 'story', title: `História ${id}`, url: `https://example.org/${id}`, time: 1794480000 }), 'application/json');
    const { fetcher, calls } = fetchMap(entries);
    const result = await collectSource(source, undefined, fetcher);
    expect(result.items).toHaveLength(20);
    expect(result.requests).toBe(21);
    expect(calls).toHaveLength(21);
    expect(result.items[0]).toMatchObject({ title: 'História 1', externalId: '1' });
  });

  it('não consulta URLs de notícia e bloqueia redirects para hosts não permitidos', async () => {
    const source = { ...radarSourceCatalog[0], enabled: true, createdAt: date };
    const calls: string[] = [];
    const fetcher: typeof fetch = async input => { calls.push(String(input)); return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } }); };
    await expect(collectSource(source, undefined, fetcher)).rejects.toMatchObject({ code: 'redirect' });
    expect(calls).toEqual([source.url]);
  });

  it('usa ETag e trata HTTP 304 sem substituir os itens armazenados', async () => {
    const source = { ...radarSourceCatalog[0], enabled: true, createdAt: date };
    const first = await collectSource(source, undefined, async () => response(feed(), 'application/rss+xml', 200, { etag: '"v1"' }));
    expect(first.etag).toBe('"v1"');
    const second = await collectSource(source, { sourceId: source.id, etag: '"v1"', checkedAt: date }, async (_input, init) => {
      expect(new Headers(init?.headers).get('if-none-match')).toBe('"v1"');
      return new Response(null, { status: 304 });
    });
    expect(second).toMatchObject({ notModified: true, items: [], requests: 1 });
  });
});

describe('Radar — coleta, associações e recuperação', () => {
  it('compartilha uma fonte entre espaços e associa uma notícia sem duplicar o registro', async () => {
    const { store } = await tempStore();
    const first = store.listSpaces()[0];
    await store.saveSpace({ ...first, sourceIds: ['google-developers-blog'] });
    const second: EditorialSpace = { id: 'ciencia', name: 'Ciência', interests: ['pesquisa'], sourceIds: ['google-developers-blog'], createdAt: date, active: true };
    await store.saveSpace(second);
    const { fetcher, calls } = fetchMap({ [radarSourceCatalog[0].url]: response(feed()) });
    const result = await collectRadar(store, fetcher, () => date);
    expect(calls).toEqual([radarSourceCatalog[0].url]);
    expect(result.run.sourceIds).toEqual(['google-developers-blog']);
    expect(result.totals).toMatchObject({ spaces: 2, fetched: 1, newStories: 1, newAssociations: 2 });
    expect(store.read().stories).toHaveLength(1);
    expect(store.listStories(first.id)).toHaveLength(1);
    expect(store.listStories(second.id)).toHaveLength(1);
    expect(store.listRuns(first.id)).toHaveLength(1);
    expect(store.listRuns(second.id)).toHaveLength(1);
  });

  it('deduplica em execuções repetidas mantendo uma associação e os dados originais', async () => {
    const { store } = await tempStore();
    await store.saveSpace({ ...store.listSpaces()[0], sourceIds: ['google-developers-blog'] });
    const { fetcher } = fetchMap({ [radarSourceCatalog[0].url]: () => response(feed('Título original')) });
    const first = await collectRadar(store, fetcher, () => date);
    const second = await collectRadar(store, fetcher, () => '2026-11-13T12:00:00.000Z');
    expect(first.totals.newStories).toBe(1);
    expect(second.totals).toMatchObject({ fetched: 1, newStories: 0, duplicateStories: 1, newAssociations: 0 });
    expect(store.read().stories).toHaveLength(1);
    expect(store.read().stories[0].title).toBe('Título original');
    expect(store.listStories(store.listSpaces()[0].id)).toHaveLength(1);
    expect(store.listRuns()).toHaveLength(2);
  });

  it('deduplica URL entre fontes diferentes e mantém as referências e espaços', async () => {
    const { store } = await tempStore();
    const initial = store.listSpaces()[0];
    await store.saveSpace({ ...initial, sourceIds: ['google-developers-blog', 'hacker-news'] });
    await store.saveSpace({ id: 'literatura', name: 'Literatura', interests: ['livros'], sourceIds: ['hacker-news'], createdAt: date, active: true });
    const ids = [41];
    const sharedUrl = 'https://example.org/shared';
    const { fetcher } = fetchMap({
      [radarSourceCatalog[0].url]: response(feed('Notícia por RSS', sharedUrl)),
      [radarSourceCatalog[2].url]: response(JSON.stringify(ids), 'application/json'),
      'https://hacker-news.firebaseio.com/v0/item/41.json': response(JSON.stringify({ id: 41, type: 'story', title: 'Notícia via HN', url: sharedUrl, time: 1794480000 }), 'application/json'),
    });
    const result = await collectRadar(store, fetcher, () => date);
    const stored = store.read().stories;
    expect(result.totals).toMatchObject({ fetched: 2, newStories: 1, duplicateStories: 1, newAssociations: 2 });
    expect(stored).toHaveLength(1);
    expect(stored[0].sourceReferences).toHaveLength(2);
    expect(stored[0].title).toBe('Notícia por RSS');
    expect(store.listStories(initial.id)).toHaveLength(1);
    expect(store.listStories('literatura')).toHaveLength(1);
  });

  it('registra a falha CISA e continua Google e Hacker News', async () => {
    const { store } = await tempStore();
    const { fetcher, calls } = fetchMap({
      [radarSourceCatalog[0].url]: response(feed()),
      [radarSourceCatalog[1].url]: response('negado', 'text/plain', 403),
      [radarSourceCatalog[2].url]: response('[9]', 'application/json'),
      'https://hacker-news.firebaseio.com/v0/item/9.json': response(JSON.stringify({ id: 9, type: 'story', title: 'HN', url: 'https://example.org/hn', time: 1794480000 }), 'application/json'),
    });
    const result = await collectRadar(store, fetcher, () => date);
    expect(result.run.state).toBe('partial');
    expect(result.run.sources.map(source => source.state)).toEqual(['success', 'failed', 'success']);
    expect(result.run.sources[1]).toMatchObject({ errorCode: 'http', httpStatus: 403 });
    expect(calls).toHaveLength(4);
    expect(store.read().stories).toHaveLength(2);
  });

  it('registra coleta interrompida no reinício sem repetir requisições', async () => {
    const { root, store } = await tempStore();
    const space = store.listSpaces()[0];
    const run = makeRadarRun([space.id], ['google-developers-blog'], date);
    await store.startRun(run);
    await store.recordSourceResult(run.id, { sourceId: 'google-developers-blog', state: 'success', requests: 1, received: 1, skipped: 0 });
    await store.close();
    const reopened = await RadarStore.open(path.join(root, 'radar'), '2026-11-13T12:00:00.000Z');
    expect(reopened.listRuns(space.id)[0]).toMatchObject({ state: 'interrupted', sources: [{ state: 'success' }] });
    let calls = 0;
    const fetcher: typeof fetch = async () => { calls++; return response(feed()); };
    expect(calls).toBe(0);
    expect(reopened.listStories(space.id)).toHaveLength(0);
    await reopened.close();
  });

  it('não consulta fontes de espaços inativos', async () => {
    const { store } = await tempStore();
    await store.saveSpace({ ...store.listSpaces()[0], active: false });
    let calls = 0;
    const result = await collectRadar(store, async () => { calls++; return response(feed()); }, () => date);
    expect(calls).toBe(0);
    expect(result.run.state).toBe('failed');
    expect(result.run.spaceIds).toEqual([]);
  });

  it('não persiste dados parciais quando a gravação atômica falha', async () => {
    const { root, store } = await tempStore();
    const space = store.listSpaces()[0];
    const file = path.join(root, 'radar', 'radar.json');
    const backup = path.join(root, 'radar', 'radar.backup-test');
    const before = await readFile(file, 'utf8');
    await rename(file, backup);
    await mkdir(file);
    await expect(store.saveSpace({ ...space, name: 'Nome não salvo' })).rejects.toThrow();
    expect(store.listSpaces()[0].name).toBe('Tecnologia e IA');
    await rm(file, { recursive: true });
    await rename(backup, file);
    expect(await readFile(file, 'utf8')).toBe(before);
    expect((await readdir(path.join(root, 'radar'))).filter(name => name.startsWith('.radar-') && name.endsWith('.tmp'))).toEqual([]);
  });
});
