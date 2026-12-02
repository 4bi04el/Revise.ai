import {parseSocialTasks,type SocialTask} from './radar-social.js';
import { parseContentTasks, type RadarContentTask } from './radar-content.js';
export const radarSchemaVersion = 2;
export const radarMaxRecordsPerSource = 20;
export const radarMaxResponseBytes = 2 * 1024 * 1024;
export const radarMaxStorageBytes = 8 * 1024 * 1024;
export const radarMaxItems = 20_000;
export const radarMaxRuns = 100;
export const radarMaxSpaces = 100;
export const radarMaxAnalysisRuns = 100;
export const radarMaxEvaluationsPerSpace = 5_000;
export const radarMaxAssessments = 100_000;
export const radarMaxSimilarStories = 10;
export const radarMaxSubjectMatches = 5;
export const radarAlgorithmVersion = 'r2.0';
export const radarMaxAgeMs = 10_000;

export const radarSourceCatalog = [
  { id: 'google-developers-blog', name: 'Google Developers Blog', kind: 'rss', url: 'https://developers.googleblog.com/feeds/posts/default/' },
  { id: 'cisa-alerts', name: 'CISA Alerts', kind: 'rss', url: 'https://www.cisa.gov/cybersecurity-advisories/alerts.xml' },
  { id: 'hacker-news', name: 'Hacker News', kind: 'hacker-news', url: 'https://hacker-news.firebaseio.com/v0/topstories.json' },
] as const;

// Network connectors remain restricted to the existing non-regional catalog.
// Custom RSS sources support authorized file imports, never arbitrary network fetches.
export const radarMaxSources = 100;
export type RadarSourceId = string;
export const manualRadarSourceId = 'manual-entry' as const;
export type RadarSourceKind = 'rss' | 'hacker-news';
export interface RadarSource {
  id: RadarSourceId;
  name: string;
  kind: RadarSourceKind;
  url: string;
  enabled: boolean;
  createdAt: string;
}
export interface EditorialSpace {
  id: string;
  name: string;
  description?: string;
  interests: string[];
  sourceIds: RadarSourceId[];
  createdAt: string;
  active: boolean;
  regional?: boolean;
}
export interface RadarSourceReference { sourceId: RadarSourceId | typeof manualRadarSourceId; externalId: string }
export interface RadarStory {
  id: string;
  sourceReferences: RadarSourceReference[];
  title: string;
  summary?: string;
  category?: string;
  url: string;
  publishedAt?: string;
  collectedAt: string;
  updatedAt: string;
  manualEntry?: {sourceName:string;category?:string;observations?:string;municipalityId?:string;mentionedMunicipalityIds:string[];verified:false;addedAt:string};
}
export type RadarDecision = 'unreviewed' | 'saved' | 'ignored';
export interface RadarAssociation {
  decision?: RadarDecision;
  decidedAt?: string;
  storyId: string;
  spaceId: string;
  firstSeenAt: string;
  lastSeenAt: string;
}
export type RadarSourceRunState = 'success' | 'not_modified' | 'failed' | 'disabled';
export type RadarErrorCode = 'network' | 'timeout' | 'http' | 'redirect' | 'invalid_content' | 'invalid_xml' | 'invalid_json' | 'limit' | 'storage';
export interface RadarSourceRun {
  sourceId: RadarSourceId;
  state: RadarSourceRunState;
  requests: number;
  received: number;
  skipped: number;
  errorCode?: RadarErrorCode;
  httpStatus?: number;
}
export type RadarRunState = 'running' | 'success' | 'partial' | 'failed' | 'interrupted';
export interface RadarRun {
  id: string;
  startedAt: string;
  endedAt?: string;
  state: RadarRunState;
  spaceIds: string[];
  sourceIds: RadarSourceId[];
  sources: RadarSourceRun[];
  fetched: number;
  newStories: number;
  duplicateStories: number;
  newAssociations: number;
}
export interface RadarSourceCache {
  sourceId: RadarSourceId;
  etag?: string;
  lastModified?: string;
  checkedAt: string;
}
export interface RadarWorkSpaceAssociation { spaceId: string; workId: string; linkedAt: string }
export interface RadarSharedTermLink { id: string; score: number; sharedTerms: string[] }
export interface RadarSubjectMatch extends RadarSharedTermLink {
  matchedFields: ('title' | 'subtitle' | 'summary')[];
  relation: 'possible_update' | 'related';
}
export type RadarRelevanceLevel = 'high' | 'medium' | 'low';
export type RadarEditorialClassification = 'related_existing' | 'possible_new_angle' | 'library_unassigned' | 'low_relevance';
export interface RadarInterestMatch { interest: string; matchedTerms: string[]; weight: number }
export interface RadarAssessment {
  id: string;
  storyId: string;
  spaceId: string;
  runId: string;
  algorithmVersion: string;
  evaluatedAt: string;
  inputSignature: string;
  relevanceScore: number;
  relevanceLevel: RadarRelevanceLevel;
  classification: RadarEditorialClassification;
  interestMatches: RadarInterestMatch[];
  similarStories: RadarSharedTermLink[];
  subjectMatches: RadarSubjectMatch[];
}
export type RadarAnalysisRunState = 'running' | 'success' | 'failed' | 'interrupted';
export interface RadarAnalysisRun {
  id: string;
  startedAt: string;
  endedAt?: string;
  state: RadarAnalysisRunState;
  algorithmVersion: string;
  spaces: number;
  stories: number;
  evaluations: number;
  newEvaluations: number;
  updatedEvaluations: number;
  cachedEvaluations: number;
  highRelevance: number;
  mediumRelevance: number;
  lowRelevance: number;
  newsRelationships: number;
  subjectRelationships: number;
  skippedUnassociatedWorks: number;
  errorCode?: 'library_unavailable' | 'invalid_library' | 'limit' | 'storage';
}
export interface RadarSnapshot {
  version: typeof radarSchemaVersion;
  contentTasks?: RadarContentTask[];
  spaces: EditorialSpace[];
  sources: RadarSource[];
  sourceCache: RadarSourceCache[];
  stories: RadarStory[];
  associations: RadarAssociation[];
  runs: RadarRun[];
  workSpaceAssociations: RadarWorkSpaceAssociation[];
  assessments: RadarAssessment[];
  analysisRuns: RadarAnalysisRun[];
  regionalMunicipalities?: RegionalMunicipality[];
  canvaDrafts?: CanvaDraft[];
  socialTasks?:SocialTask[];
}
export type CanvaFlow='noticia_regional'|'noticia_geral'|'futebol_regional';
export interface CanvaDraft { storyId:string; flow:CanvaFlow; titulo_feed:string; subtitulo_feed?:string; titulo_story:string; subtitulo_story?:string; updatedAt:string }
export interface RegionalMunicipality { id:string; name:string; aliases:string[]; uf:string; priority:number; active:boolean }
export const regionalSpaceId = 'regional';
export const initialRegionalMunicipalities: RegionalMunicipality[] = [];
export function isRegionalSpace(space: EditorialSpace | undefined) {
  return Boolean(space && (space.regional ?? space.id === regionalSpaceId));
}
export interface RadarStoryInput {
  sourceId: RadarSourceId;
  externalId: string;
  title: string;
  summary?: string;
  category?: string;
  url: string;
  publishedAt?: string;
}

export const initialSpaceId = 'editorial';

export function initialRadarSnapshot(now = new Date().toISOString()): RadarSnapshot {
  return {
    version: radarSchemaVersion,
    spaces: [{
      id: initialSpaceId, name: 'Meu espaço editorial', interests: [],
      sourceIds: [], createdAt: now, active: true,
    }, {
      id: regionalSpaceId, name: 'Minha região', interests: [], regional: true,
      sourceIds: [], createdAt: now, active: false,
    }],
    sources: [],
    sourceCache: [], stories: [], associations: [], runs: [], workSpaceAssociations: [], assessments: [], analysisRuns: [], regionalMunicipalities:structuredClone(initialRegionalMunicipalities),
  };
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Registro do Radar inválido.');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number, field: string, optional = false) {
  if (optional && value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > max || /[\p{Cc}\p{Cs}]/u.test(value)) throw new Error(`${field} inválido.`);
  return value;
}
function date(value: unknown, field: string, optional = false) {
  if (optional && value === undefined) return undefined;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error(`${field} inválida.`);
  return value;
}
const spaceIdPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const storyIdPattern = /^[a-f0-9]{64}$/;
const workIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sourceById = new Map<string, typeof radarSourceCatalog[number]>(radarSourceCatalog.map(source => [source.id, source]));

export function parseEditorialSpace(value: unknown): EditorialSpace {
  const data = record(value);
  const allowed = ['id','name','description','interests','sourceIds','createdAt','active','regional'];
  if (Object.keys(data).some(key => !allowed.includes(key))) throw new Error('Campo de espaço não permitido.');
  const id = text(data.id, 64, 'ID do espaço')!;
  const name = text(data.name, 100, 'Nome do espaço')!;
  const description = text(data.description, 500, 'Descrição do espaço', true);
  if (!spaceIdPattern.test(id) || !name.trim() || (description !== undefined && !description.trim()) || typeof data.active !== 'boolean' || !Array.isArray(data.interests) || !Array.isArray(data.sourceIds) || data.interests.length > 30 || data.sourceIds.length > radarMaxSources) throw new Error('Espaço editorial inválido.');
  const interests = data.interests.map(item => text(item, 100, 'Interesse')!.trim());
  const sourceIds = data.sourceIds.map(item => text(item, 80, 'Fonte') as RadarSourceId);
  if (interests.some(item => !item) || new Set(interests).size !== interests.length || sourceIds.some(item => !spaceIdPattern.test(item) || item === manualRadarSourceId) || new Set(sourceIds).size !== sourceIds.length) throw new Error('Interesses ou fontes inválidos.');
  if (data.regional !== undefined && typeof data.regional !== 'boolean') throw new Error('Configuração regional inválida.');
  return { ...(data.regional !== undefined && {regional: data.regional as boolean}), id, name: name.trim(), ...(description && { description: description.trim() }), interests, sourceIds, createdAt: date(data.createdAt, 'Data de criação')!, active: data.active };
}

export function parseRadarSource(value: unknown): RadarSource {
  const data = record(value);
  const allowed = ['id','name','kind','url','enabled','createdAt'];
  if (Object.keys(data).some(key => !allowed.includes(key))) throw new Error('Campo de fonte não permitido.');
  const id = text(data.id, 64, 'ID da fonte')!;
  const name = text(data.name, 120, 'Nome da fonte')!.trim();
  const url = text(data.url, 2048, 'URL da fonte')!;
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error('URL da fonte inválida.'); }
  const builtin = sourceById.get(id);
  if (!spaceIdPattern.test(id) || id === manualRadarSourceId || !name ||
      parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.hash ||
      !['rss','hacker-news'].includes(String(data.kind)) || typeof data.enabled !== 'boolean' ||
      (builtin ? data.name !== builtin.name || data.kind !== builtin.kind || url !== builtin.url
        : data.kind !== 'rss' || data.enabled !== false)) {
    throw new Error('Fonte inválida ou URL fora da lista fixa para coleta automática.');
  }
  return { id, name, kind: data.kind as RadarSourceKind, url, enabled: data.enabled, createdAt: date(data.createdAt, 'Data da fonte')! };
}

export function parseRadarStory(value: unknown, sourceIds: Set<string>): RadarStory {
  const data = record(value);
  const allowed = ['id','sourceReferences','title','summary','category','url','publishedAt','collectedAt','updatedAt','manualEntry'];
  if (Object.keys(data).some(key => !allowed.includes(key)) || !storyIdPattern.test(String(data.id)) || !Array.isArray(data.sourceReferences) || !data.sourceReferences.length || data.sourceReferences.length > radarMaxSources + 1) throw new Error('Notícia do Radar inválida.');
  const sourceReferences = data.sourceReferences.map(value => {
    const item = record(value);
    const sourceId = text(item.sourceId, 80, 'Fonte externa') as RadarSourceId | typeof manualRadarSourceId;
    if (!sourceIds.has(sourceId) && !(sourceId === manualRadarSourceId && data.manualEntry !== undefined)) throw new Error('Referência a fonte inexistente.');
    return { sourceId, externalId: text(item.externalId, 2048, 'ID externo')! };
  });
  if (sourceReferences.some(ref => !ref.externalId.trim()) || new Set(sourceReferences.map(ref => `${ref.sourceId}:${ref.externalId}`)).size !== sourceReferences.length) throw new Error('Referências externas duplicadas ou vazias.');
  const url = text(data.url, 2048, 'URL')!;
  const parsedUrl = new URL(url);
  if (!['https:','http:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) throw new Error('URL externa inválida.');
  const summary = text(data.summary, 4000, 'Resumo', true);
  if(sourceReferences.some(ref => ref.sourceId === manualRadarSourceId)!==Boolean(data.manualEntry))throw new Error('Origem manual da notícia inconsistente.');
  return {
    id: data.id as string, sourceReferences, title: text(data.title, 500, 'Título')!,
    ...(summary !== undefined && { summary }), ...(data.category!==undefined&&{category:text(data.category,100,'Categoria')!}), url,
    ...(data.publishedAt !== undefined && { publishedAt: date(data.publishedAt, 'Data de publicação') }),
    collectedAt: date(data.collectedAt, 'Data de coleta')!, updatedAt: date(data.updatedAt, 'Data de atualização')!,
    ...(data.manualEntry!==undefined&&{manualEntry:(()=>{const m=record(data.manualEntry);if(Object.keys(m).some(k=>!['sourceName','category','observations','municipalityId','mentionedMunicipalityIds','verified','addedAt'].includes(k))||typeof m.sourceName!=='string'||!m.sourceName.trim()||typeof m.verified!=='boolean'||m.verified!==false||!Array.isArray(m.mentionedMunicipalityIds)||m.mentionedMunicipalityIds.length>20)throw new Error('Metadados de entrada manual inválidos.');return{sourceName:text(m.sourceName,120,'Fonte manual')!,...(m.category!==undefined&&{category:text(m.category,80,'Categoria')!}),...(m.observations!==undefined&&{observations:text(m.observations,1000,'Observações')!}),...(m.municipalityId!==undefined&&{municipalityId:text(m.municipalityId,64,'Município')!}),mentionedMunicipalityIds:m.mentionedMunicipalityIds.map(id=>text(id,64,'Município mencionado')!),verified:false as const,addedAt:date(m.addedAt,'Inclusão manual')!};})()}),
  };
}

export function parseRadarSnapshot(value: unknown): RadarSnapshot {
  const data = record(value);
  const legacy = data.version === 1;
  const allowed = ['version','spaces','sources','sourceCache','stories','associations','runs','workSpaceAssociations','assessments','analysisRuns','contentTasks','regionalMunicipalities','canvaDrafts','socialTasks'];
  if (Object.keys(data).some(key => !allowed.includes(key)) || (!legacy && data.version !== radarSchemaVersion)
      || !Array.isArray(data.spaces) || !Array.isArray(data.sources) || !Array.isArray(data.sourceCache) || !Array.isArray(data.stories) || !Array.isArray(data.associations) || !Array.isArray(data.runs)
      || data.spaces.length > radarMaxSpaces || data.sources.length > radarMaxSources || data.stories.length > radarMaxItems || data.runs.length > radarMaxRuns
      || data.sourceCache.length > radarMaxSources || data.associations.length > radarMaxItems * radarMaxSpaces) throw new Error('Armazenamento do Radar inválido ou acima do limite.');
  const spaces = data.spaces.map(parseEditorialSpace);
  const regionalMunicipalities=parseRegionalMunicipalities(data.regionalMunicipalities === undefined ? [] : data.regionalMunicipalities);
  const sources = data.sources.map(parseRadarSource);
  const spaceById = new Set(spaces.map(space => space.id));
  const sourceIds = new Set<string>(sources.map(source => source.id));
  if (spaces.some(space => space.sourceIds.some(id => !sourceIds.has(id)))) throw new Error('Fonte de espaço inexistente.');
  const story = data.stories.map(value => parseRadarStory(value, sourceIds));
  const storyIds = new Set(story.map(item => item.id));
  if (spaceById.size !== spaces.length || sourceIds.size !== sources.length || storyIds.size !== story.length) throw new Error('IDs duplicados no Radar.');
  const sourceCache = data.sourceCache.map(value => {
    const item = record(value);
    if (!sourceIds.has(String(item.sourceId))) throw new Error('Cache de fonte desconhecida.');
    return { sourceId: item.sourceId as RadarSourceId, ...(text(item.etag, 500, 'ETag', true) !== undefined && { etag: item.etag as string }), ...(text(item.lastModified, 200, 'Last-Modified', true) !== undefined && { lastModified: item.lastModified as string }), checkedAt: date(item.checkedAt, 'Data de consulta')! };
  });
  if (new Set(sourceCache.map(item => item.sourceId)).size !== sourceCache.length) throw new Error('Cache de fonte duplicado.');
  const pairs = new Set<string>();
  const associations = data.associations.map(value => {
    const item = record(value);
    if (typeof item.storyId !== 'string' || !storyIds.has(item.storyId) || typeof item.spaceId !== 'string' || !spaceById.has(item.spaceId)) throw new Error('Associação do Radar órfã.');
    const key = `${item.spaceId}:${item.storyId}`;
    if (pairs.has(key)) throw new Error('Associação duplicada.');
    pairs.add(key);
    if (item.decision !== undefined && !['unreviewed', 'saved', 'ignored'].includes(String(item.decision))) throw new Error('Decisão editorial inválida.');
    if ((item.decision === undefined) !== (item.decidedAt === undefined)) throw new Error('Data da decisão inválida.');
    return { ...(item.decision !== undefined && { decision: item.decision as RadarDecision, decidedAt: date(item.decidedAt, 'Data da decisão')! }), storyId: item.storyId, spaceId: item.spaceId, firstSeenAt: date(item.firstSeenAt, 'Primeira associação')!, lastSeenAt: date(item.lastSeenAt, 'Última associação')! };
  });
  const runs = data.runs.map(value => parseRadarRun(value, spaceById, sourceIds));
  if (new Set(runs.map(run => run.id)).size !== runs.length || runs.filter(run => run.state === 'running').length > 1) throw new Error('Histórico de coleta inválido.');
  const workSpaceAssociations = legacy ? [] : parseWorkSpaceAssociations(data.workSpaceAssociations, spaceById);
  const assessments = legacy ? [] : parseAssessments(data.assessments, spaceById, storyIds);
  const analysisRuns = legacy ? [] : parseAnalysisRuns(data.analysisRuns);
  const storySpacePairs = new Set(associations.map(item => `${item.spaceId}:${item.storyId}`));
  const workSpacePairs = new Set(workSpaceAssociations.map(item => `${item.spaceId}:${item.workId}`));
  if (new Set(assessments.map(item => item.id)).size !== assessments.length || new Set(assessments.map(item => `${item.spaceId}:${item.storyId}`)).size !== assessments.length
      || assessments.some(item => !storySpacePairs.has(`${item.spaceId}:${item.storyId}`)
        || item.similarStories.some(link => !storySpacePairs.has(`${item.spaceId}:${link.id}`))
        || item.subjectMatches.some(match => !workSpacePairs.has(`${item.spaceId}:${match.id}`)))
      || new Set(analysisRuns.map(run => run.id)).size !== analysisRuns.length || analysisRuns.filter(run => run.state === 'running').length > 1) throw new Error('Avaliações editoriais duplicadas ou órfãs.');
  const contentTasks = parseContentTasks(data.contentTasks);
  if (contentTasks.some(t => !spaceById.has(t.spaceId) || t.storyIds.some(id => !pairs.has(`${t.spaceId}:${id}`)))) throw new Error('Origem editorial inválida.');
  const canvaDrafts=Array.isArray(data.canvaDrafts)?data.canvaDrafts.map(v=>{const x=record(v);if(Object.keys(x).some(k=>!['storyId','flow','titulo_feed','subtitulo_feed','titulo_story','subtitulo_story','updatedAt'].includes(k))||typeof x.storyId!=='string'||!storyIds.has(x.storyId)||!['noticia_regional','noticia_geral','futebol_regional'].includes(String(x.flow))||typeof x.titulo_feed!=='string'||typeof x.titulo_story!=='string'||x.titulo_feed.length>1000||x.titulo_story.length>1000||typeof x.updatedAt!=='string')throw new Error('Rascunho Canva inválido.');return x as unknown as CanvaDraft;}):[];
  if(canvaDrafts.length>10000||new Set(canvaDrafts.map(d=>d.storyId)).size!==canvaDrafts.length)throw new Error('Rascunhos Canva duplicados ou acima do limite.');
  return { version: radarSchemaVersion, spaces, sources, sourceCache, stories: story, associations, runs, workSpaceAssociations, assessments, analysisRuns, regionalMunicipalities, canvaDrafts, socialTasks:parseSocialTasks(data.socialTasks), ...(contentTasks.length && {contentTasks}) };
}

export function parseRegionalMunicipalities(value:unknown):RegionalMunicipality[]{
  if(!Array.isArray(value)||value.length>500)throw new Error('Cadastro de municípios inválido.');
  const rows=value.map((entry)=>{const item=record(entry);if(Object.keys(item).some(k=>!['id','name','aliases','uf','priority','active'].includes(k))||typeof item.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.length>100||!Array.isArray(item.aliases)||item.aliases.length>20||typeof item.uf!=='string'||!/^[A-Z]{2}$/.test(item.uf)||!Number.isInteger(item.priority)||(item.priority as number)<1||(item.priority as number)>5||typeof item.active!=='boolean')throw new Error('Município inválido.');const aliases=item.aliases.map(a=>{if(typeof a!=='string'||!a.trim()||a.length>100)throw new Error('Variante municipal inválida.');return a.trim();});return{id:item.id,name:item.name.trim(),aliases,uf:item.uf,priority:item.priority as number,active:item.active};});
  const key=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').trim();
  const ids=new Set<string>(),names=new Set<string>();for(const row of rows){if(ids.has(row.id)||[row.name,...row.aliases].some(n=>names.has(key(n))))throw new Error('Município duplicado.');ids.add(row.id);for(const n of [row.name,...row.aliases])names.add(key(n));}return rows;
}

function parseWorkSpaceAssociations(value: unknown, spaceIds: Set<string>): RadarWorkSpaceAssociation[] {
  if (!Array.isArray(value) || value.length > 100_000) throw new Error('Vínculos editoriais inválidos ou acima do limite.');
  const links = value.map(value => {
    const item = record(value);
    if (Object.keys(item).some(key => !['spaceId','workId','linkedAt'].includes(key)) || typeof item.spaceId !== 'string' || !spaceIds.has(item.spaceId)
        || typeof item.workId !== 'string' || !workIdPattern.test(item.workId)) throw new Error('Vínculo de trabalho inválido.');
    return { spaceId: item.spaceId, workId: item.workId, linkedAt: date(item.linkedAt, 'Data do vínculo')! };
  });
  if (new Set(links.map(item => `${item.spaceId}:${item.workId}`)).size !== links.length) throw new Error('Vínculo de trabalho duplicado.');
  return links;
}

function parseScore(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 100) throw new Error('Pontuação lexical inválida.');
  return value as number;
}

function parseSharedTermLinks(value: unknown, validIds: Set<string>, max: number): RadarSharedTermLink[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('Relações lexicais inválidas.');
  return value.map(value => {
    const item = record(value);
    if (Object.keys(item).some(key => !['id','score','sharedTerms'].includes(key)) || typeof item.id !== 'string' || !validIds.has(item.id)
        || !Array.isArray(item.sharedTerms) || item.sharedTerms.length > 8) throw new Error('Relação lexical inválida.');
    const sharedTerms = item.sharedTerms.map(term => text(term, 50, 'Termo compartilhado')!);
    if (sharedTerms.some(term => !term) || new Set(sharedTerms).size !== sharedTerms.length) throw new Error('Termos compartilhados inválidos.');
    return { id: item.id, score: parseScore(item.score), sharedTerms };
  });
}

function parseAssessments(value: unknown, spaceIds: Set<string>, storyIds: Set<string>): RadarAssessment[] {
  if (!Array.isArray(value) || value.length > radarMaxAssessments) throw new Error('Avaliações inválidas ou acima do limite.');
  return value.map(value => {
    const item = record(value);
    const allowed = ['id','storyId','spaceId','runId','algorithmVersion','evaluatedAt','inputSignature','relevanceScore','relevanceLevel','classification','interestMatches','similarStories','subjectMatches'];
    if (Object.keys(item).some(key => !allowed.includes(key)) || typeof item.id !== 'string' || !storyIdPattern.test(item.id)
        || typeof item.storyId !== 'string' || !storyIds.has(item.storyId) || typeof item.spaceId !== 'string' || !spaceIds.has(item.spaceId)
        || typeof item.runId !== 'string' || !workIdPattern.test(item.runId) || typeof item.inputSignature !== 'string' || !storyIdPattern.test(item.inputSignature)
        || !['high','medium','low'].includes(String(item.relevanceLevel)) || !['related_existing','possible_new_angle','library_unassigned','low_relevance'].includes(String(item.classification))
        || !Array.isArray(item.interestMatches) || item.interestMatches.length > 30) throw new Error('Avaliação editorial inválida.');
    const interestMatches = item.interestMatches.map(value => {
      const match = record(value);
      if (Object.keys(match).some(key => !['interest','matchedTerms','weight'].includes(key)) || !Array.isArray(match.matchedTerms) || match.matchedTerms.length > 20) throw new Error('Critério de interesse inválido.');
      const matchedTerms = match.matchedTerms.map(term => text(term, 100, 'Correspondência')!);
      if (matchedTerms.some(term => !term) || !Number.isInteger(match.weight) || (match.weight as number) < 1 || (match.weight as number) > 100) throw new Error('Critério de interesse inválido.');
      return { interest: text(match.interest, 100, 'Interesse')!, matchedTerms, weight: match.weight as number };
    });
    const similarStories = parseSharedTermLinks(item.similarStories, storyIds, radarMaxSimilarStories);
    if (similarStories.some(link => link.id === item.storyId)) throw new Error('Notícia não pode se relacionar consigo mesma.');
    const rawMatches = item.subjectMatches;
    if (!Array.isArray(rawMatches) || rawMatches.length > radarMaxSubjectMatches) throw new Error('Relações com a biblioteca inválidas.');
    const subjectMatches = rawMatches.map(value => {
      const match = record(value);
      if (Object.keys(match).some(key => !['id','score','sharedTerms','matchedFields','relation'].includes(key)) || typeof match.id !== 'string' || !workIdPattern.test(match.id)
          || !Array.isArray(match.matchedFields) || match.matchedFields.length < 1 || match.matchedFields.some(field => !['title','subtitle','summary'].includes(String(field)))
          || !['possible_update','related'].includes(String(match.relation))) throw new Error('Relação com a biblioteca inválida.');
      const [parsed] = parseSharedTermLinks([{ id: match.id, score: match.score, sharedTerms: match.sharedTerms }], new Set([match.id]), 1);
      return { ...parsed, matchedFields: [...new Set(match.matchedFields)] as RadarSubjectMatch['matchedFields'], relation: match.relation as RadarSubjectMatch['relation'] };
    });
    return {
      id: item.id, storyId: item.storyId, spaceId: item.spaceId, runId: item.runId,
      algorithmVersion: text(item.algorithmVersion, 30, 'Versão do algoritmo')!, evaluatedAt: date(item.evaluatedAt, 'Data da análise')!,
      inputSignature: item.inputSignature, relevanceScore: parseScore(item.relevanceScore),
      relevanceLevel: item.relevanceLevel as RadarRelevanceLevel, classification: item.classification as RadarEditorialClassification,
      interestMatches, similarStories, subjectMatches,
    };
  });
}

function parseAnalysisRuns(value: unknown): RadarAnalysisRun[] {
  if (!Array.isArray(value) || value.length > radarMaxAnalysisRuns) throw new Error('Histórico de análises inválido.');
  return value.map(value => {
    const item = record(value);
    const allowed = ['id','startedAt','endedAt','state','algorithmVersion','spaces','stories','evaluations','newEvaluations','updatedEvaluations','cachedEvaluations','highRelevance','mediumRelevance','lowRelevance','newsRelationships','subjectRelationships','skippedUnassociatedWorks','errorCode'];
    const states: RadarAnalysisRunState[] = ['running','success','failed','interrupted'];
    if (Object.keys(item).some(key => !allowed.includes(key)) || typeof item.id !== 'string' || !workIdPattern.test(item.id) || !states.includes(item.state as RadarAnalysisRunState)
        || !Number.isInteger(item.spaces) || (item.spaces as number) < 0 || (item.spaces as number) > radarMaxSpaces) throw new Error('Execução de análise inválida.');
    for (const field of ['stories','evaluations','newEvaluations','updatedEvaluations','cachedEvaluations','highRelevance','mediumRelevance','lowRelevance','newsRelationships','subjectRelationships','skippedUnassociatedWorks'] as const) {
      if (!Number.isInteger(item[field]) || (item[field] as number) < 0 || (item[field] as number) > radarMaxItems * radarMaxSpaces) throw new Error('Contagem de análise inválida.');
    }
    const errorCodes: RadarAnalysisRun['errorCode'][] = ['library_unavailable','invalid_library','limit','storage'];
    if (item.errorCode !== undefined && !errorCodes.includes(item.errorCode as RadarAnalysisRun['errorCode'])) throw new Error('Erro de análise inválido.');
    const startedAt = date(item.startedAt, 'Início da análise')!;
    const endedAt = date(item.endedAt, 'Fim da análise', true);
    if ((item.state === 'running') === (endedAt !== undefined)) throw new Error('Estado e datas da análise inconsistentes.');
    return {
      id: item.id, startedAt, ...(endedAt && { endedAt }), state: item.state as RadarAnalysisRunState,
      algorithmVersion: text(item.algorithmVersion, 30, 'Versão do algoritmo')!,
      spaces: item.spaces as number, stories: item.stories as number, evaluations: item.evaluations as number,
      newEvaluations: item.newEvaluations as number, updatedEvaluations: item.updatedEvaluations as number, cachedEvaluations: item.cachedEvaluations as number,
      highRelevance: item.highRelevance as number, mediumRelevance: item.mediumRelevance as number, lowRelevance: item.lowRelevance as number,
      newsRelationships: item.newsRelationships as number, subjectRelationships: item.subjectRelationships as number,
      skippedUnassociatedWorks: item.skippedUnassociatedWorks as number, ...(typeof item.errorCode === 'string' && { errorCode: item.errorCode as NonNullable<RadarAnalysisRun['errorCode']> }),
    };
  });
}

export function parseRadarRun(value: unknown, spaceIds: Set<string>, sourceIds: Set<string>): RadarRun {
  const data = record(value);
  const states: RadarRunState[] = ['running','success','partial','failed','interrupted'];
  const id = text(data.id, 36, 'ID da coleta')!;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) || !states.includes(data.state as RadarRunState) || !Array.isArray(data.spaceIds) || !Array.isArray(data.sourceIds) || !Array.isArray(data.sources) || data.spaceIds.some(id => !spaceIds.has(String(id))) || data.sourceIds.some(id => !sourceIds.has(String(id)))) throw new Error('Coleta inválida.');
  const requestedSourceIds = data.sourceIds as unknown[];
  const sources = data.sources.map(value => {
    const item = record(value);
    const errorCodes: RadarErrorCode[] = ['network','timeout','http','redirect','invalid_content','invalid_xml','invalid_json','limit','storage'];
    const sourceId = text(item.sourceId, 80, 'Fonte da coleta') as RadarSourceId;
    if (!sourceIds.has(sourceId) || !['success','not_modified','failed','disabled'].includes(String(item.state)) || !Number.isInteger(item.requests) || (item.requests as number) < 0 || (item.requests as number) > 30 || !Number.isInteger(item.received) || (item.received as number) < 0 || (item.received as number) > radarMaxRecordsPerSource || !Number.isInteger(item.skipped) || (item.skipped as number) < 0 || (item.skipped as number) > 1000 || (item.errorCode !== undefined && !errorCodes.includes(item.errorCode as RadarErrorCode)) || (item.httpStatus !== undefined && (!Number.isInteger(item.httpStatus) || (item.httpStatus as number) < 100 || (item.httpStatus as number) > 599))) throw new Error('Resultado de fonte inválido.');
    return { sourceId, state: item.state as RadarSourceRunState, requests: item.requests as number, received: item.received as number, skipped: item.skipped as number, ...(typeof item.errorCode === 'string' ? { errorCode: item.errorCode as RadarErrorCode } : {}), ...(typeof item.httpStatus === 'number' ? { httpStatus: item.httpStatus } : {}) };
  });
  if (new Set(sources.map(source => source.sourceId)).size !== sources.length || new Set(requestedSourceIds).size !== requestedSourceIds.length || requestedSourceIds.some(id => !sourceIds.has(String(id))) || sources.some(source => !requestedSourceIds.includes(source.sourceId)) || (!['running','interrupted'].includes(String(data.state)) && requestedSourceIds.length !== sources.length)) throw new Error('Fontes duplicadas ou ausentes na coleta.');
  for (const field of ['fetched','newStories','duplicateStories','newAssociations'] as const) if (!Number.isInteger(data[field]) || (data[field] as number) < 0 || (data[field] as number) > 100_000) throw new Error('Estatística de coleta inválida.');
  const startedAt = date(data.startedAt, 'Início da coleta')!;
  const endedAt = date(data.endedAt, 'Fim da coleta', true);
  if ((data.state === 'running') === (endedAt !== undefined)) throw new Error('Estado e datas da coleta inconsistentes.');
  return { id, startedAt, ...(endedAt && { endedAt }), state: data.state as RadarRunState, spaceIds: [...data.spaceIds] as string[], sourceIds: [...data.sourceIds] as RadarSourceId[], sources, fetched: data.fetched as number, newStories: data.newStories as number, duplicateStories: data.duplicateStories as number, newAssociations: data.newAssociations as number };
}

export function makeRadarRun(spaceIds: string[], sourceIds: RadarSourceId[], now = new Date().toISOString()): RadarRun {
  return { id: globalThis.crypto.randomUUID(), startedAt: now, state: 'running', spaceIds, sourceIds, sources: [], fetched: 0, newStories: 0, duplicateStories: 0, newAssociations: 0 };
}
