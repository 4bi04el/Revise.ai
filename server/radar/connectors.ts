import { createHash } from 'node:crypto';
import { SaxesParser } from 'saxes';
import {
  radarMaxRecordsPerSource, radarSourceCatalog, type RadarErrorCode, type RadarSource, type RadarSourceCache,
  radarMaxResponseBytes, type RadarSourceId, type RadarStoryInput,
} from '../../shared/radar.js';

const timeoutMs = 8_000;
const maxRedirects = 3;
const redirectCodes = new Set([301, 302, 303, 307, 308]);
const trackingParams = /^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i;

export class RadarFetchError extends Error {
  constructor(public readonly code: RadarErrorCode, public readonly requests: number, public readonly status?: number) {
    super('Falha ao consultar fonte do Radar.');
  }
}
export interface ConnectorResult {
  items: NormalizedRadarStory[];
  requests: number;
  notModified: boolean;
  etag?: string;
  lastModified?: string;
  skipped: number;
}
export interface NormalizedRadarStory extends RadarStoryInput { id: string }
type Fetcher = typeof fetch;

function allowedUrl(value: string, host: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('URL inválida.'); }
  if (url.protocol !== 'https:' || url.hostname !== host || url.port || url.username || url.password) throw new Error('Redirecionamento fora da origem fixa.');
  return url;
}

async function readLimited(response: Response) {
  const length = response.headers.get('content-length');
  if (length && Number(length) > radarMaxResponseBytes) throw new RadarFetchError('limit', 1, response.status);
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > radarMaxResponseBytes) {
        await reader.cancel();
        throw new RadarFetchError('limit', 1, response.status);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function request(urlValue: string, host: string, fetcher: Fetcher, headers: HeadersInit = {}) {
  let url = allowedUrl(urlValue, host);
  let requests = 0;
  for (let redirects = 0; ; redirects++) {
    let response: Response;
    requests++;
    try {
      response = await fetcher(url, { method: 'GET', headers: { 'User-Agent': 'ReviseAI Radar/1.0 (local metadata collector)', ...headers as Record<string, string> }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const name = (error as Error)?.name;
      throw new RadarFetchError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network', requests);
    }
    if (redirectCodes.has(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location || redirects >= maxRedirects) throw new RadarFetchError('redirect', requests, response.status);
      try { url = allowedUrl(new URL(location, url).toString(), host); }
      catch { throw new RadarFetchError('redirect', requests, response.status); }
      continue;
    }
    if (response.status === 304) return { response, bytes: new Uint8Array(), requests, notModified: true };
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new RadarFetchError('http', requests, response.status);
    }
    let bytes: Uint8Array;
    try { bytes = await readLimited(response); }
    catch (error) {
      if (error instanceof RadarFetchError) throw new RadarFetchError(error.code, requests, response.status);
      throw new RadarFetchError('network', requests, response.status);
    }
    return { response, bytes, requests, notModified: false };
  }
}

function decodeHtml(value: string) {
  return value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]{0,1000}>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, name: string) => {
      const key = name.toLowerCase();
      if (key === 'amp') return '&';
      if (key === 'lt') return '<';
      if (key === 'gt') return '>';
      if (key === 'quot') return '"';
      if (key === 'apos') return "'";
      if (key === 'nbsp') return ' ';
      const code = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : entity;
    })
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

function canonicalUrl(value: string) {
  const url = new URL(value);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (trackingParams.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.toString();
}

export function normalizeStory(input: RadarStoryInput): RadarStoryInput & { id: string } {
  const title = decodeHtml(input.title);
  const summary = input.summary === undefined ? undefined : decodeHtml(input.summary);
  const category = input.category === undefined ? undefined : decodeHtml(input.category);
  const url = input.url.trim();
  const parsed = new URL(url);
  if (!title || title.length > 500 || !['https:','http:'].includes(parsed.protocol) || parsed.username || parsed.password || url.length > 2048
      || (summary !== undefined && summary.length > 4000) || (category !== undefined && category.length > 100) || !input.externalId.trim() || input.externalId.length > 2048) throw new Error('Registro externo inválido.');
  const publishedAt = input.publishedAt && Number.isFinite(Date.parse(input.publishedAt)) ? new Date(input.publishedAt).toISOString() : undefined;
  const identity = `url:${canonicalUrl(url)}`;
  return { ...input, id: createHash('sha256').update(identity).digest('hex'), title, ...(summary !== undefined && { summary }), ...(category !== undefined && { category }), url, ...(publishedAt && { publishedAt }) };
}

interface RawFeedItem { title?: string; summary?: string; category?: string; url?: string; externalId?: string; publishedAt?: string }

export function parseRssXml(xml: string, sourceId: RadarSourceId, baseUrl?: string): { items: NormalizedRadarStory[]; skipped: number } {
  const parser = new SaxesParser({ xmlns: true, fragment: false });
  let root = '';
  let depth = 0;
  let entryDepth = -1;
  let current: RawFeedItem | undefined;
  let capture: { field: keyof RawFeedItem; depth: number } | undefined;
  let value = '';
  let skipped = 0;
  const items: NormalizedRadarStory[] = [];
  const finishCapture = () => {
    if (current && capture) {
      const existing = current[capture.field];
      const text = value.trim();
      if (!existing && text) current[capture.field] = text;
    }
    capture = undefined; value = '';
  };
  const finishEntry = () => {
    if (!current) return;
    try {
      const title = current.title ?? '';
      const link = current.url?.trim() ?? '';
      const base = baseUrl ?? radarSourceCatalog.find(source => source.id === sourceId)?.url;
      const url = link ? new URL(link, base).toString() : '';
      const externalId = current.externalId?.trim() || url;
      if (!title.trim() || !url || !externalId) { skipped++; return; }
      const item = normalizeStory({ sourceId, externalId, title, ...(current.summary && { summary: current.summary }), ...(current.category && { category: current.category }), url, ...(current.publishedAt && { publishedAt: current.publishedAt }) });
      if (items.length < radarMaxRecordsPerSource) items.push(item);
      else skipped++;
    } catch { skipped++; }
  };
  parser.on('doctype', () => { throw new Error('DTD não é permitido.'); });
  parser.on('opentag', node => {
    depth++;
    const local = (node.local ?? node.name.split(':').at(-1) ?? '').toLowerCase();
    if (!root) root = local;
    if (!current && (local === 'item' || local === 'entry')) {
      current = {};
      entryDepth = depth;
    }
    if (!current) return;
    if (local === 'link') {
      const attrs = node.attributes as Record<string, { value: string }>;
      const href = attrs.href?.value;
      const rel = attrs.rel?.value;
      if (href && (!rel || rel === 'alternate') && !current.url) current.url = href;
      else if (!href && !capture) { capture = { field: 'url', depth }; value = ''; }
    } else if(local==='category'){
      const attrs=node.attributes as Record<string,{value:string}>;const term=attrs.term?.value?.trim();if(term&&!current.category)current.category=term;
      else if(!capture){capture={field:'category',depth};value='';}
    } else {
      const field: keyof RawFeedItem | undefined = local === 'title' ? 'title'
        : ['description','summary'].includes(local) ? 'summary'
        : ['guid','id'].includes(local) ? 'externalId'
        : ['pubdate','published','updated','date'].includes(local) ? 'publishedAt' : undefined;
      if (field && !capture) { capture = { field, depth }; value = ''; }
    }
  });
  parser.on('text', text => { if (capture && depth >= capture.depth) value += text; });
  parser.on('cdata', text => { if (capture && depth >= capture.depth) value += text; });
  parser.on('closetag', node => {
    if (capture && depth === capture.depth) finishCapture();
    if (current && depth === entryDepth) { finishEntry(); current = undefined; entryDepth = -1; }
    depth--;
  });
  try { parser.write(xml).close(); }
  catch { throw new RadarFetchError('invalid_xml', 0); }
  if (!['rss','feed','rdf'].includes(root)) throw new RadarFetchError('invalid_xml', 0);
  return { items, skipped };
}

function decodeJson(bytes: Uint8Array) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown; }
  catch { throw new RadarFetchError('invalid_json', 0); }
}

async function fetchRss(source: RadarSource, cache: RadarSourceCache | undefined, fetcher: Fetcher): Promise<ConnectorResult> {
  const url = new URL(source.url);
  const headers: Record<string, string> = { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9' };
  if (cache?.etag) headers['If-None-Match'] = cache.etag;
  if (cache?.lastModified) headers['If-Modified-Since'] = cache.lastModified;
  const result = await request(source.url, url.hostname, fetcher, headers);
  if (result.notModified) return { items: [], requests: result.requests, notModified: true, etag: cache?.etag, lastModified: cache?.lastModified, skipped: 0 };
  const contentType = result.response.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('xml')) throw new RadarFetchError('invalid_content', result.requests, result.response.status);
  let xml: string;
  try { xml = new TextDecoder('utf-8', { fatal: true }).decode(result.bytes).replace(/^\uFEFF/, ''); }
  catch { throw new RadarFetchError('invalid_content', result.requests, result.response.status); }
  let parsed: ReturnType<typeof parseRssXml>;
  try { parsed = parseRssXml(xml, source.id); }
  catch (error) { if (error instanceof RadarFetchError) throw new RadarFetchError(error.code, result.requests, result.response.status); throw error; }
  return { ...parsed, requests: result.requests, notModified: false, etag: result.response.headers.get('etag') ?? undefined, lastModified: result.response.headers.get('last-modified') ?? undefined };
}

async function fetchHackerNews(source: RadarSource, cache: RadarSourceCache | undefined, fetcher: Fetcher): Promise<ConnectorResult> {
  const base = new URL(source.url);
  const host = base.hostname;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cache?.etag) headers['If-None-Match'] = cache.etag;
  if (cache?.lastModified) headers['If-Modified-Since'] = cache.lastModified;
  const list = await request(source.url, host, fetcher, headers);
  if (list.notModified) return { items: [], requests: list.requests, notModified: true, etag: cache?.etag, lastModified: cache?.lastModified, skipped: 0 };
  if (!list.response.headers.get('content-type')?.toLowerCase().includes('json')) throw new RadarFetchError('invalid_content', list.requests, list.response.status);
  const ids = decodeJson(list.bytes);
  if (!Array.isArray(ids) || ids.length > 1000 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw new RadarFetchError('invalid_json', list.requests, list.response.status);
  const items: NormalizedRadarStory[] = [];
  let skipped = 0;
  let requests = list.requests;
  for (const id of ids.slice(0, radarMaxRecordsPerSource)) {
    if (items.length >= radarMaxRecordsPerSource) break;
    const url = `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
    let response;
    try { response = await request(url, host, fetcher, { Accept: 'application/json' }); }
    catch (error) {
      if (error instanceof RadarFetchError) throw new RadarFetchError(error.code, requests + error.requests, error.status);
      throw new RadarFetchError('network', requests + 1);
    }
    requests += response.requests;
    if (response.notModified || !response.response.headers.get('content-type')?.toLowerCase().includes('json')) { skipped++; continue; }
    let item: Record<string, unknown> | null;
    try { item = decodeJson(response.bytes) as Record<string, unknown> | null; }
    catch { skipped++; continue; }
    if (!item || item.id !== id || item.type !== 'story' || item.deleted || item.dead || typeof item.title !== 'string') { skipped++; continue; }
    const link = typeof item.url === 'string' && item.url ? item.url : `https://news.ycombinator.com/item?id=${id}`;
    try {
      items.push(normalizeStory({ sourceId: source.id, externalId: String(id), title: item.title, ...(typeof item.text === 'string' && { summary: item.text }), url: link, ...(typeof item.time === 'number' && { publishedAt: new Date(item.time * 1000).toISOString() }) }));
    } catch { skipped++; }
  }
  return { items, requests, notModified: false, etag: list.response.headers.get('etag') ?? undefined, lastModified: list.response.headers.get('last-modified') ?? undefined, skipped };
}

export async function collectSource(source: RadarSource, cache: RadarSourceCache | undefined, fetcher: Fetcher = fetch): Promise<ConnectorResult> {
  if (!source.enabled || !radarSourceCatalog.some(builtin => builtin.id===source.id && builtin.kind===source.kind && builtin.url===source.url)) return { items: [], requests: 0, notModified: false, skipped: 0 };
  if (source.kind === 'rss') return fetchRss(source, cache, fetcher);
  if (source.kind === 'hacker-news') return fetchHackerNews(source, cache, fetcher);
  throw new RadarFetchError('invalid_content', 0);
}
