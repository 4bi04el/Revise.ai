import {RadarSocialService} from './social.js';
import { RadarContentService } from './content.js';
import type { WorkService } from '../works.js';
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../works.js';
import { manualRadarSourceId, parseEditorialSpace, parseRadarSource, isRegionalSpace, parseRegionalMunicipalities, radarMaxResponseBytes, regionalSpaceId } from '../../shared/radar.js';
import { RadarStore } from './store.js';
import { readEditorialWorks } from './library.js';
import { collectRadar } from './collector.js';
import { analyzeRadar, normalizeRadarText } from './analyzer.js';
import { classifyRegionalStory } from './regional.js';
import { serializeCanvaCsv } from '../../shared/canva.js';
import { normalizeStory, parseRssXml, RadarFetchError } from './connectors.js';
import { gunzipSync } from 'node:zlib';
import type { CanvaFlow } from '../../shared/radar.js';

export function radarRouter(store: RadarStore, worksPath: string, fetcher: typeof fetch = fetch, works?: WorkService) {
  const router = Router();
  const social=works?new RadarSocialService(store,works):undefined;
  const content=works?new RadarContentService(store,works,worksPath):undefined;
  let operation: { id: string; kind: string; state: string; error?: string } | null = null;
  let pending: Promise<unknown> = Promise.resolve();
  const body = (value: unknown, keys: string[]) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new HttpError(400, 'Parâmetros inválidos.');
  };
  router.use((req, _res, next) => {
    const rssImport=req.method==='POST'&&req.path.startsWith('/regional/import/')&&req.is(['application/rss+xml','application/xml','text/xml','application/gzip']);
    if (req.method !== 'GET' && !rssImport && !req.is('application/json')) throw new HttpError(415, 'Envie application/json.');
    if (operation?.state === 'running' && (req.path.startsWith('/spaces') || req.path.startsWith('/sources')) && !req.path.endsWith('/decision')) throw new HttpError(409, 'Aguarde a operação atual antes de alterar a configuração.');
    next();
  });
  const requireContent=()=>{if(!content)throw new HttpError(503,'Serviço editorial indisponível.');return content;};
  const confirmed=(req: import('express').Request)=>{if(req.body.confirm!==true||req.body.mode!==works?.executor.mode)throw new HttpError(400,'Confirme o consumo e o modo atual do executor.');};
  router.post('/regional/import/:sourceId',async(req,res)=>{
    const sourceId=req.params.sourceId;
    const source=store.read().sources.find(source=>source.id===sourceId && source.kind==='rss');
    const spaceId=req.query.space === undefined ? regionalSpaceId : String(req.query.space);
    if(!source || !isRegionalSpace(store.getSpace(spaceId)))throw new HttpError(404,'Fonte RSS ou região não configurada.');
    if(req.get('x-revise-rss-authorization')!=='confirmed')throw new HttpError(403,'Confirme que tem autorização para importar este arquivo RSS.');
    if(!Buffer.isBuffer(req.body))throw new HttpError(415,'Envie um arquivo RSS XML ou GZIP.');
    let bytes=req.body as Buffer;
    try{if(req.is('application/gzip'))bytes=gunzipSync(bytes,{maxOutputLength:radarMaxResponseBytes});}
    catch{throw new HttpError(400,'Arquivo GZIP inválido ou acima do limite descompactado.');}
    if(bytes.byteLength>radarMaxResponseBytes)throw new HttpError(413,'Arquivo RSS acima do limite de 2 MB.');
    let xml:string;try{xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new HttpError(400,'Arquivo RSS não está em UTF-8 válido.');}
    let parsed;try{parsed=parseRssXml(xml,sourceId,source.url);}catch(error){if(error instanceof RadarFetchError)throw new HttpError(400,'XML RSS inválido.');throw error;}
    const validItems=parsed.items.filter(item=>{try{const url=new URL(item.url);return url.protocol==='https:'&&url.origin===new URL(source.url).origin&&!url.username&&!url.password;}catch{return false;}});
    const counts=await store.importRegionalRss(sourceId,validItems,new Date().toISOString(),spaceId);
    res.status(200).json({...counts,skipped:parsed.skipped+parsed.items.length-validItems.length,sourceId,metadataOnly:true});
  });
  router.get('/content/:space', (req,res)=>res.json({mode:works?.executor.mode??'simulated',tasks:requireContent().list(req.params.space)}));
  router.post('/content/:space/analyze',async(req,res)=>{body(req.body,['ids','confirm','mode']);confirmed(req);res.status(202).json(await requireContent().analyze(req.params.space,req.body.ids));});
  router.post('/content/:space/:id/cancel', (req,res)=>{body(req.body,[]);res.json(requireContent().cancel(req.params.space,req.params.id));});
  router.post('/content/:space/:id/:index/decision',async(req,res)=>{body(req.body,['state']);res.json(await requireContent().decide(req.params.space,req.params.id,Number(req.params.index),req.body.state));});
  router.post('/content/:space/:id/:index/blog',async(req,res)=>{body(req.body,[]);res.json(await requireContent().blog(req.params.space,req.params.id,Number(req.params.index)));});
  router.post('/content/:space/:id/:index/video',async(req,res)=>{body(req.body,['confirm','mode']);confirmed(req);res.status(202).json(await requireContent().video(req.params.space,req.params.id,Number(req.params.index)));});
  router.get('/social/:story', (req,res)=>res.json({mode:works?.executor.mode??'simulated',tasks:social?.list(req.params.story)??[]}));
  router.post('/social/:story',async(req,res)=>{body(req.body,['confirm','mode','flow','kind']);confirmed(req);if(!social)throw new HttpError(503,'Executor indisponível.');res.status(202).json(await social.start(req.params.story,req.body.flow,req.body.kind));});
  router.put('/social-task/:id',async(req,res)=>{body(req.body,['fields','warnings']);if(!social)throw new HttpError(503,'Executor indisponível.');await social.edit(req.params.id,req.body);res.json({ok:true});});
  router.post('/social-task/:id/cancel',(req,res)=>{body(req.body,[]);if(!social)throw new HttpError(503,'Executor indisponível.');social.cancel(req.params.id);res.json({ok:true});});
  router.get('/overview', async (_req, res) => {
    const snapshot = store.read();
    res.json({ spaces: snapshot.spaces, sources: snapshot.sources, regionalMunicipalities:snapshot.regionalMunicipalities??[], links: snapshot.workSpaceAssociations, works: await readEditorialWorks(worksPath), operation, runs: snapshot.runs.slice(-10), analysisRuns: snapshot.analysisRuns.slice(-10) });
  });
  router.post('/sources',async(req,res)=>{
    body(req.body,['id','name','kind','url','enabled']);
    let source;
    try { source=parseRadarSource({...req.body,createdAt:new Date().toISOString()}); }
    catch(error) { throw new HttpError(400,(error as Error).message); }
    if(store.read().sources.some(item=>item.id===source.id))throw new HttpError(409,'ID de fonte já cadastrado.');
    await store.update(snapshot=>({...snapshot,sources:[...snapshot.sources,source]}));
    res.status(201).json(source);
  });
  router.put('/regional/municipalities',async(req,res)=>{body(req.body,['municipalities']);let municipalities;try{municipalities=parseRegionalMunicipalities(req.body.municipalities);}catch(error){throw new HttpError(400,(error as Error).message);}await store.update(snapshot=>({...snapshot,regionalMunicipalities:municipalities}));res.json({municipalities});});
  router.post('/manual-stories',async(req,res)=>{
    body(req.body,['title','summary','sourceName','url','publishedAt','municipalityId','spaceId']);
    const {title,summary,sourceName,url,publishedAt,municipalityId}=req.body;
    if(typeof title!=='string'||!title.trim()||title.trim().length>500||typeof summary!=='string'||!summary.trim()||summary.trim().length>4000||typeof sourceName!=='string'||!sourceName.trim()||sourceName.trim().length>120||typeof url!=='string'||url.trim().length>2048)throw new HttpError(400,'Título, resumo, fonte e URL são obrigatórios e devem respeitar os limites.');
    let parsed:URL;try{parsed=new URL(url.trim());}catch{throw new HttpError(400,'URL inválida.');}
    if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw new HttpError(400,'Informe uma URL HTTP(S) válida, sem credenciais.');
    const snapshot=store.read();
    const spaceId=req.body.spaceId ?? regionalSpaceId;
    if(typeof spaceId!=='string'||!isRegionalSpace(store.getSpace(spaceId)))throw new HttpError(400,'Selecione uma região configurada.');
    if(municipalityId!==undefined&&(typeof municipalityId!=='string'||!snapshot.regionalMunicipalities?.some(m=>m.id===municipalityId)))throw new HttpError(400,'Município inválido.');
    let published: string|undefined;
    if(publishedAt!==undefined){if(typeof publishedAt!=='string'||!Number.isFinite(Date.parse(publishedAt)))throw new HttpError(400,'Data inválida.');published=new Date(publishedAt).toISOString();}
    const now=new Date().toISOString();let normalized;
    try{normalized=normalizeStory({sourceId:manualRadarSourceId,externalId:url.trim(),title:title.trim(),summary:summary.trim(),url:url.trim(),...(published&&{publishedAt:published})});}
    catch{throw new HttpError(400,'Dados da notícia inválidos.');}
    if(snapshot.stories.some(item=>item.id===normalized.id))throw new HttpError(409,'Já existe uma notícia cadastrada com esta URL.');
    const story={id:normalized.id,sourceReferences:[{sourceId:manualRadarSourceId,externalId:url.trim()}],title:normalized.title,summary:normalized.summary,url:normalized.url,...(normalized.publishedAt&&{publishedAt:normalized.publishedAt}),collectedAt:now,updatedAt:now,manualEntry:{sourceName:sourceName.trim(),...(municipalityId&&{municipalityId}),mentionedMunicipalityIds:[],verified:false as const,addedAt:now}};
    try{await store.addManualStory(story,spaceId);}catch(error){if((error as Error).message==='URL_DUPLICATE')throw new HttpError(409,'Já existe uma notícia cadastrada com esta URL.');throw error;}
    res.status(201).json({story,decision:'unreviewed'});
  });
  router.get('/canva',(_req,res)=>{const snapshot=store.read();const stories=new Map(snapshot.stories.map(s=>[s.id,s]));const approved=new Set(snapshot.associations.filter(a=>a.decision==='saved').map(a=>a.storyId));res.json({items:(snapshot.canvaDrafts??[]).filter(d=>approved.has(d.storyId)).map(d=>({...d,story:stories.get(d.storyId)}))});});
  router.put('/canva/:id',async(req,res)=>{body(req.body,['flow','titulo_feed','subtitulo_feed','titulo_story','subtitulo_story']);const flow=req.body.flow as CanvaFlow;if(!['noticia_regional','noticia_geral','futebol_regional'].includes(flow))throw new HttpError(400,'Fluxo editorial inválido.');const snapshot=store.read();const approved=snapshot.associations.some(a=>a.storyId===req.params.id&&a.decision==='saved');if(!approved)throw new HttpError(403,'A pauta precisa estar guardada/aprovada antes da preparação.');const story=snapshot.stories.find(s=>s.id===req.params.id);if(!story)throw new HttpError(404,'Notícia inexistente.');if(classifyRegionalStory(story,snapshot.regionalMunicipalities??[]).contentType==='sponsored')throw new HttpError(403,'Publicidade provável não pode ser preparada para exportação padrão.');const fields=['titulo_feed','titulo_story',...(flow==='noticia_geral'?[]:['subtitulo_feed','subtitulo_story'])];for(const f of fields)if(typeof req.body[f]!=='string'||!req.body[f].trim()||req.body[f].length>1000)throw new HttpError(400,`Campo ${f} inválido.`);const draft={storyId:story.id,flow,titulo_feed:req.body.titulo_feed,...(flow!=='noticia_geral'&&{subtitulo_feed:req.body.subtitulo_feed}),titulo_story:req.body.titulo_story,...(flow!=='noticia_geral'&&{subtitulo_story:req.body.subtitulo_story}),updatedAt:new Date().toISOString()};await store.update(s=>({...s,canvaDrafts:[...(s.canvaDrafts??[]).filter(d=>d.storyId!==story.id),draft]}));res.json({draft});});
  router.post('/canva/export', (req,res)=>{body(req.body,['flow','storyIds']);const flow=req.body.flow as CanvaFlow;if(!['noticia_regional','noticia_geral','futebol_regional'].includes(flow)||!Array.isArray(req.body.storyIds)||req.body.storyIds.length<1||req.body.storyIds.length>100||req.body.storyIds.some((id:unknown)=>typeof id!=='string'))throw new HttpError(400,'Seleção de exportação inválida.');const snapshot=store.read();const approved=new Set(snapshot.associations.filter(a=>a.decision==='saved').map(a=>a.storyId));const stories=new Map(snapshot.stories.map(s=>[s.id,s]));const drafts=(snapshot.canvaDrafts??[]).filter(d=>d.flow===flow&&req.body.storyIds.includes(d.storyId)&&approved.has(d.storyId)&&stories.has(d.storyId)&&classifyRegionalStory(stories.get(d.storyId)!,snapshot.regionalMunicipalities??[]).contentType!=='sponsored');if(drafts.length!==req.body.storyIds.length)throw new HttpError(403,'Todos os conteúdos precisam estar salvos, aprovados e preparados no mesmo fluxo.');const csv=serializeCanvaCsv(flow,drafts);res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="${flow==='noticia_regional'?'noticias-regionais-canva.csv':flow==='noticia_geral'?'noticias-gerais-canva.csv':'futebol-regional-canva.csv'}"`);res.send(csv);});
  router.post('/spaces', async (req, res) => {
    body(req.body, ['name','description','interests','sourceIds','active','regional']);
    let space;
    try { space = parseEditorialSpace({ ...req.body, id: randomUUID(), createdAt: new Date().toISOString() }); }
    catch { throw new HttpError(400, 'Nome, interesses ou fontes inválidos.'); }
    if(space.sourceIds.some(id=>!store.read().sources.some(source=>source.id===id)))throw new HttpError(400,'Fonte não cadastrada.');
    try { await store.saveSpace(space); } catch (error) { if ((error as Error).message.includes('nome')) throw new HttpError(409, 'Já existe um espaço com esse nome.'); throw error; }
    res.status(201).json(space);
  });
  router.put('/spaces/:id', async (req, res) => {
    const previous = store.getSpace(req.params.id);
    if (!previous) throw new HttpError(404, 'Espaço inexistente.');
    body(req.body, ['name','description','interests','sourceIds','active','regional']);
    let space;
    try { space = parseEditorialSpace({ ...req.body, regional: req.body.regional ?? previous.regional, id: previous.id, createdAt: previous.createdAt }); }
    catch { throw new HttpError(400, 'Configuração de espaço inválida.'); }
    if(space.sourceIds.some(id=>!store.read().sources.some(source=>source.id===id)))throw new HttpError(400,'Fonte não cadastrada.');
    try { await store.saveSpace(space); } catch (error) { if ((error as Error).message.includes('nome')) throw new HttpError(409, 'Já existe um espaço com esse nome.'); throw error; }
    res.json(space);
  });
  router.get('/stories', (req, res) => {
    const allowed = ['space','page','relevance','source','decision','q','sort','municipality','contentType'];
    if (Object.keys(req.query).some(key => !allowed.includes(key)) || Object.values(req.query).some(value => typeof value !== 'string')) throw new HttpError(400, 'Consulta inválida.');
    const query = req.query as Record<string,string>;
    if (!store.getSpace(query.space)) throw new HttpError(404, 'Selecione um espaço existente.');
    if ((query.municipality && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(query.municipality)) || (query.contentType && !['news','institutional','opinion','sponsored','indeterminate'].includes(query.contentType))) throw new HttpError(400,'Filtros regionais inválidos.');
    const page = Number(query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 10000 || (query.q?.length ?? 0) > 200 || !['','high','medium','low','unassessed'].includes(query.relevance ?? '') || !['','unreviewed','saved','ignored'].includes(query.decision ?? '') || !['published','collected','relevance'].includes(query.sort ?? 'collected') || (query.source && !store.read().sources.some(s => s.id === query.source))) throw new HttpError(400, 'Filtros inválidos.');
    const snapshot = store.read();
    const assessments = new Map(store.listAssessments(query.space).map(a => [a.storyId,a]));
    const stories = new Map(snapshot.stories.map(s => [s.id,s]));
    const municipalities=snapshot.regionalMunicipalities??[];
    let items = store.listStories(query.space).map(({story,association}) => ({ story, association, assessment: assessments.get(story.id), ...(isRegionalSpace(store.getSpace(query.space))&&{geography:(()=>{const result=classifyRegionalStory(story,municipalities);const selected=story.manualEntry?.municipalityId;return selected?{...result,primaryMunicipality:selected,mentionedMunicipalities:[...new Set([selected,...result.mentionedMunicipalities])],confidence:'high' as const,evidence:[...result.evidence,'Município informado no cadastro manual']}:result;})()}) }));
    const summary = {total:items.length,high:items.filter(i=>i.assessment?.relevanceLevel==='high').length,medium:items.filter(i=>i.assessment?.relevanceLevel==='medium').length,low:items.filter(i=>i.assessment?.relevanceLevel==='low').length};
    items = items.filter(item => (!query.relevance || (item.assessment?.relevanceLevel ?? 'unassessed') === query.relevance) && (!query.source || item.story.sourceReferences.some(s => s.sourceId === query.source)) && (!query.decision || (item.association.decision ?? 'unreviewed') === query.decision) && (!query.q || normalizeRadarText(item.story.title).includes(normalizeRadarText(query.q))) && (!query.municipality || item.geography?.mentionedMunicipalities.includes(query.municipality)) && (!query.contentType || item.geography?.contentType===query.contentType) && (query.contentType || item.geography?.contentType!=='sponsored'));
    const sort = query.sort ?? 'collected';
    items.sort((a,b) => (sort === 'relevance' ? (b.assessment?.relevanceScore ?? -1)-(a.assessment?.relevanceScore ?? -1) : (sort === 'published' ? b.story.publishedAt ?? '' : b.story.collectedAt).localeCompare(sort === 'published' ? a.story.publishedAt ?? '' : a.story.collectedAt)) || a.story.id.localeCompare(b.story.id));
    res.json({ summary, total: items.length, page, pageSize: 20, items: items.slice((page-1)*20,page*20).map(item => ({ ...item, related: item.assessment?.similarStories.map(link => ({ ...link, title: stories.get(link.id)?.title })) ?? [] })) });
  });
  router.put('/spaces/:space/stories/:story/decision', async (req,res) => {
    body(req.body,['decision']);
    if (!['unreviewed','saved','ignored'].includes(req.body.decision)) throw new HttpError(400,'Decisão inválida.');
    if (!store.listStories(req.params.space).some(item => item.story.id === req.params.story)) throw new HttpError(404,'Notícia não pertence ao espaço.');
    await store.decide(req.params.space,req.params.story,req.body.decision); res.json({ok:true});
  });
  router.post('/spaces/:space/works', async (req,res) => {
    body(req.body,['workId']);
    if (!store.getSpace(req.params.space)) throw new HttpError(404,'Espaço inexistente.');
    const ids = new Set((await readEditorialWorks(worksPath)).map(w => w.id));
    if (!ids.has(req.body.workId)) throw new HttpError(404,'Trabalho inexistente.');
    await store.associateWork(req.params.space,req.body.workId,ids); res.json({ok:true});
  });
  router.post('/operations/:kind', (req,res) => {
    body(req.body,[]);
    const kind = req.params.kind;
    if (!['collect','analyze'].includes(kind)) throw new HttpError(404,'Operação inexistente.');
    if (operation?.state === 'running') throw new HttpError(409,'Uma operação do Radar está em andamento.');
    const current: NonNullable<typeof operation> = {id:randomUUID(),kind,state:'running'}; operation = current;
    pending = Promise.resolve().then(async () => { if (kind === 'collect') await collectRadar(store,fetcher); else await analyzeRadar(store,worksPath); }).then(() => {current.state='finished';}, () => {current.state='failed'; current.error='Operação falhou. Consulte o histórico; tente novamente manualmente.';});
    res.status(202).json(current);
  });
  return { router, idle: () => pending };
}
