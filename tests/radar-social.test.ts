import { configureRadar, configuredRadarSnapshot } from './helpers/radar-fixtures';
// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { RadarStore } from '../server/radar/store';
import { RadarContentService } from '../server/radar/content';
import { SimulatedExecutor, GenerationError } from '../server/codex/executor';
import { normalizeStory } from '../server/radar/connectors';
import { makeRadarRun } from '../shared/radar';
import { parsePitches, parseVideo, scriptMarkdown, videoSeconds, type Pitch } from '../shared/radar-content';
import { createApp } from '../server/app';
import { inject } from './helpers/http';
import { radarPrompt } from '../server/codex/radar-prompt';
const resources:{root:string;works:WorkService;radar:RadarStore}[]=[];
afterEach(async()=>{for(const r of resources.splice(0)){await r.works.close();await r.radar.close();await rm(r.root,{recursive:true,force:true});}vi.restoreAllMocks();});
async function setup(executor=new SimulatedExecutor(20)){
 const root=await mkdtemp(path.join(os.tmpdir(),'r4-'));const ws=await WorkStore.open(root);const works=await WorkService.open(ws,executor);const radar=await RadarStore.open(path.join(root,'radar'));resources.push({root,works,radar});await configureRadar(radar);
 const run=makeRadarRun(['tecnologia-ia'],radar.listSpaces()[0].sourceIds,new Date().toISOString());await radar.startRun(run);
 const stories=Array.from({length:6},(_,i)=>({...normalizeStory({sourceId:'hacker-news',externalId:String(i),title:`Artificial intelligence ${i}`,summary:'Relato não verificado da fonte.',url:`https://example.org/${i}`}),spaceIds:['tecnologia-ia']}));
 await radar.finishRun({run:{...run,state:'success',endedAt:new Date().toISOString(),sources:run.sourceIds.map(sourceId=>({sourceId,state:'success' as const,requests:1,received:6,skipped:0}))},stories,sourceCache:[]});
 const content=new RadarContentService(radar,works,path.join(root,'works.json'));return {root,works,radar,stories,content,executor,app:createApp(false,works,{store:radar,worksPath:path.join(root,'works.json')})};
}

import {RadarSocialService} from '../server/radar/social';
import {socialFields,socialPrompt,parseSocialResult} from '../shared/radar-social';
it.each(['noticia_regional','noticia_geral','futebol_regional'] as const)('gera Canva e legenda de %s sem sobrescrever rascunho',async flow=>{const f=await setup();const service=new RadarSocialService(f.radar,f.works);const id=f.stories[0].id;await expect(service.start(id,flow,'canva')).rejects.toThrow();await f.radar.decide('tecnologia-ia',id,'saved');const task=await service.start(id,flow,'canva');await expect(service.start(id,flow,'canva')).rejects.toThrow();await f.works.radarIdle();const result=service.list(id).find(t=>t.id===task.id)!;expect(result.state).toBe('success');expect(Object.keys(result.result!.fields)).toEqual(expect.arrayContaining(socialFields({flow,kind:'canva'})));expect(f.radar.read().canvaDrafts??[]).toHaveLength(0);const caption=await service.start(id,flow,'instagram');await f.works.radarIdle();expect(service.list(id).find(t=>t.id===caption.id)?.result?.fields.legenda_instagram).toBeTruthy();});
it('documenta limites factuais e rejeita subtítulo no fluxo geral',()=>{const input={flow:'noticia_geral' as const,kind:'canva' as const,story:{title:'Relato',url:'https://example.org'}};expect(socialPrompt(input)).toContain('Não use rede');expect(()=>parseSocialResult({fields:{titulo_feed:'A',titulo_story:'A',subtitulo_feed:'B'},warnings:[]},input)).toThrow();});
