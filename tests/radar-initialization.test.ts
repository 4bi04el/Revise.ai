// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { initialRadarSnapshot, parseRadarSnapshot, parseRadarSource, radarMaxSources } from '../shared/radar';
import { RadarStore } from '../server/radar/store';
import { collectRadar } from '../server/radar/collector';
import { collectSource } from '../server/radar/connectors';
import { createApp } from '../server/app';
import { inject, injectRaw } from './helpers/http';
import { configuredRadarSnapshot } from './helpers/radar-fixtures';

const roots:string[]=[];
const stores:RadarStore[]=[];
const now='2026-12-01T12:00:00.000Z';
async function root(){const dir=await mkdtemp(path.join(os.tmpdir(),'os2-'));roots.push(dir);return dir;}
async function open(dir:string){const store=await RadarStore.open(dir,now);stores.push(store);return store;}
afterEach(async()=>{await Promise.all(stores.splice(0).map(store=>store.close()));await Promise.all(roots.splice(0).map(dir=>rm(dir,{recursive:true,force:true})));vi.restoreAllMocks();});

it('instala e reinicia com zero fontes, municípios e dados editoriais, sem rede',async()=>{
 const fetcher=vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('Rede proibida'));
 const dir=await root();const store=await open(dir);const first=store.read();
 expect(first).toMatchObject({sources:[],regionalMunicipalities:[],stories:[],associations:[],runs:[],assessments:[],analysisRuns:[],workSpaceAssociations:[]});
 expect(first.spaces.map(space=>space.name)).toEqual(['Meu espaço editorial','Minha região']);
 expect(first.spaces.every(space=>!space.sourceIds.length&&!space.interests.length)).toBe(true);
 await store.close();const reopened=await open(dir);
 expect(reopened.read()).toEqual(parseRadarSnapshot(first));
 await collectRadar(reopened,fetcher);
 expect(fetcher).not.toHaveBeenCalled();
 expect(reopened.read()).toMatchObject({sources:[],regionalMunicipalities:[],stories:[]});
});

it.each([1,2])('migra versão %s sem repor campos opcionais ou configuração removida, de forma idempotente',async version=>{
 const dir=await root();const raw:Record<string,unknown>={...initialRadarSnapshot(now),version,spaces:[],sources:[]};
 delete raw.regionalMunicipalities;
 if(version===1){delete raw.workSpaceAssociations;delete raw.assessments;delete raw.analysisRuns;}
 await writeFile(path.join(dir,'radar.json'),JSON.stringify(raw));
 const store=await open(dir);expect(store.read()).toMatchObject({version:2,spaces:[],sources:[],regionalMunicipalities:[]});
 const disk=await readFile(path.join(dir,'radar.json'),'utf8');await store.close();
 const reopened=await open(dir);expect(reopened.read()).toEqual(parseRadarSnapshot(store.read()));
 expect(await readFile(path.join(dir,'radar.json'),'utf8')).toBe(disk);
});

it('não reinjeta fontes ou região após remoção explícita nem ao recriar armazenamento limpo',async()=>{
 const dir=await root();const store=await open(dir);
 await store.update(()=>configuredRadarSnapshot(now));
 await store.update(snapshot=>({...snapshot,spaces:[],sources:[],regionalMunicipalities:[]}));
 await store.close();const reopened=await open(dir);expect(reopened.read()).toMatchObject({spaces:[],sources:[],regionalMunicipalities:[]});
 const fresh=await open(await root());expect(fresh.read()).toMatchObject({sources:[],regionalMunicipalities:[]});
});

it('preserva configuração legada explícita, sem renomear espaços ou habilitar fontes',async()=>{
 const dir=await root();const raw=configuredRadarSnapshot(now);
 raw.spaces[1]={...raw.spaces[1],id:'regiao-legada',regional:undefined};
 await writeFile(path.join(dir,'radar.json'),JSON.stringify({...raw,version:1}));
 const store=await open(dir);
 expect(store.read().spaces).toEqual(raw.spaces);
 expect(store.read().sources).toEqual(raw.sources);
 expect(store.read().regionalMunicipalities).toEqual(raw.regionalMunicipalities);
 await store.saveSpace({...store.getSpace('regiao-legada')!,regional:true});
 await store.close();expect((await open(dir)).getSpace('regiao-legada')?.regional).toBe(true);
});

it('rejeita fontes inválidas, duplicadas, habilitação de RSS personalizado e referências órfãs',()=>{
 const source={id:'jornal-exemplo',name:'Jornal Exemplo',url:'https://news.example/feed',kind:'rss',enabled:false,createdAt:now};
 expect(parseRadarSource(source)).toEqual(source);
 for(const changed of [{enabled:true},{kind:'hacker-news'},{id:'manual-entry'},{url:'http://localhost/feed'},{url:'https://user:password@news.example/feed'}])expect(()=>parseRadarSource({...source,...changed})).toThrow();
 const raw=initialRadarSnapshot(now);
 expect(()=>parseRadarSnapshot({...raw,sources:[source,source]})).toThrow(/duplicados/);
 expect(()=>parseRadarSnapshot({...raw,sources:Array.from({length:radarMaxSources+1},(_,i)=>({...source,id:`feed-${i}`}))})).toThrow(/limite/);
 expect(()=>parseRadarSnapshot({...raw,spaces:[{...raw.spaces[0],sourceIds:['missing']}]})).toThrow(/inexistente/);
 expect(()=>parseRadarSnapshot({...raw,regionalMunicipalities:null})).toThrow();
});

it('cadastra fonte e região arbitrárias, importa RSS relativo, deduplica e classifica sem rede',async()=>{
 const fetcher=vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('Rede proibida'));
 const dir=await root();const store=await open(dir);const worksPath=path.join(dir,'works.json');await writeFile(worksPath,'[]');
 const app=createApp(false,undefined,{store,worksPath});
 const source={id:'jornal-exemplo',name:'Jornal Exemplo',kind:'rss',url:'https://news.example/feed',enabled:false};
 expect((await inject(app,'POST','/api/radar/sources',source)).status).toBe(201);
 expect((await inject(app,'POST','/api/radar/sources',source)).status).toBe(409);
 expect((await inject(app,'POST','/api/radar/sources',{...source,id:'outro',enabled:true})).status).toBe(400);
 const region=await inject(app,'POST','/api/radar/spaces',{name:'Região Exemplo',interests:[],sourceIds:[source.id],active:true,regional:true});expect(region.status).toBe(201);
 expect((await inject(app,'PUT','/api/radar/regional/municipalities',{municipalities:[{id:'cidade-exemplo',name:'Cidade Exemplo',aliases:['Exemplópolis'],uf:'AA',priority:4,active:true}]})).status).toBe(200);
 const xml='<rss><channel><item><title>Obra em Exemplópolis</title><link>/noticia</link><guid>1</guid></item><item><title>Origem diferente</title><link>https://other.example/noticia</link></item></channel></rss>';
 const url=`/api/radar/regional/import/${source.id}?space=${region.body.id}`;
 expect((await injectRaw(app,url,Buffer.from(xml),'application/rss+xml')).status).toBe(403);
 for(const inserted of [1,0]){const result=await injectRaw(app,url,Buffer.from(xml),'application/rss+xml',{'x-revise-rss-authorization':'confirmed'});expect(result.status).toBe(200);expect(result.body).toMatchObject({inserted,duplicates:1-inserted,skipped:1});}
 const items=(await inject(app,'GET',`/api/radar/stories?space=${region.body.id}&municipality=cidade-exemplo`)).body.items;
 expect(items).toHaveLength(1);expect(items[0].story.url).toBe('https://news.example/noticia');expect(items[0].geography.primaryMunicipality).toBe('cidade-exemplo');
 const manual=await inject(app,'POST','/api/radar/manual-stories',{spaceId:region.body.id,title:'Outra notícia',summary:'Resumo factual sintético.',sourceName:'Fonte Exemplo',url:'https://news.example/manual'});expect(manual.status).toBe(201);
 expect(await collectSource({...store.read().sources[0],enabled:true},undefined,fetcher)).toMatchObject({requests:0});
 await collectRadar(store,fetcher);expect(fetcher).not.toHaveBeenCalled();
 const before=store.read();await store.close();expect((await open(dir)).read()).toEqual(before);
});

it('recusa armazenamento corrompido sem substituir o arquivo por seeds',async()=>{
 const dir=await root();const file=path.join(dir,'radar.json');await writeFile(file,'{"version":2}');
 await expect(RadarStore.open(dir,now)).rejects.toThrow();expect(await readFile(file,'utf8')).toBe('{"version":2}');
});
