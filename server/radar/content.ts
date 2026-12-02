import { randomUUID } from 'node:crypto';
import { parsePitches, parseVideo, radarContentPromptVersion, type RadarContentTask, type Pitch } from '../../shared/radar-content.js';
import { blogSettings } from '../../shared/editorial.js';
import { GenerationError } from '../codex/executor.js';
import { WorkService, HttpError } from '../works.js';
import { RadarStore } from './store.js';
import { readEditorialWorks } from './library.js';

export class RadarContentService {
  private mutations:Promise<unknown>=Promise.resolve();
  constructor(private store:RadarStore,private works:WorkService,private worksPath:string){}
  private serial<T>(action:()=>Promise<T>){const task=this.mutations.then(action);this.mutations=task.catch(()=>{});return task;}
  list(spaceId:string){return (this.store.read().contentTasks??[]).filter(t=>t.spaceId===spaceId);}
  private task(spaceId:string,id:string){const task=this.list(spaceId).find(t=>t.id===id);if(!task)throw new HttpError(404,'Análise ou roteiro inexistente neste espaço.');return task;}
  private pitch(task:RadarContentTask,index:number){if(task.kind!=='analysis'||task.state!=='success'||!Number.isInteger(index)||!task.pitches?.[index])throw new HttpError(400,'Pauta indisponível.');return task.pitches[index];}
  analyze(spaceId:string,ids:unknown){return this.serial(async()=>{
    if(!Array.isArray(ids)||ids.length<1||ids.length>5||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))throw new HttpError(400,'Selecione de uma a cinco notícias distintas.');
    const space=this.store.getSpace(spaceId);if(!space?.active)throw new HttpError(400,'Selecione um espaço ativo.');
    const available=this.store.listStories(spaceId);const stories=ids.map(id=>available.find(s=>s.story.id===id)?.story);if(stories.some(s=>!s))throw new HttpError(400,'Notícia fora do espaço.');
    const existing=this.list(spaceId).find(t=>t.kind==='analysis'&&['processing','success'].includes(t.state)&&[...t.storyIds].sort().join() === [...ids].sort().join());if(existing)return existing;
    const assessments=this.store.listAssessments(spaceId).filter(a=>ids.includes(a.storyId));
    const relatedIds=new Set(assessments.flatMap(a=>a.subjectMatches.map(m=>m.id)));
    const library=(await readEditorialWorks(this.worksPath)).filter(w=>relatedIds.has(w.id)).slice(0,10);
    const input={space:{name:space.name,interests:space.interests},stories:stories.map(s=>({id:s!.id,title:s!.title,summary:s!.summary?.slice(0,2500),url:s!.url,publishedAt:s!.publishedAt,collectedAt:s!.collectedAt,relevance:assessments.find(a=>a.storyId===s!.id)?.relevanceScore})),library};
    const task=this.newTask(spaceId,ids,'analysis');
    return this.launch(task,input,async(signal)=>{
      if(!this.works.executor.radarAnalyze)throw new Error('Executor indisponível.');
      const pitches=parsePitches({pitches:await this.works.executor.radarAnalyze(input,signal)});
      const urls=new Set(stories.map(s=>s!.url));
      for(const p of pitches){if(!p.storyIds.length||!p.urls.length||p.storyIds.some(id=>!ids.includes(id))||p.urls.some(u=>!urls.has(u))||p.workIds.some(id=>!library.some(w=>w.id===id)))throw new GenerationError('incomplete');}
      return {pitches};
    });
  });}
  private newTask(spaceId:string,storyIds:string[],kind:'analysis'|'video'):RadarContentTask {const now=new Date().toISOString();return {version:1,id:randomUUID(),spaceId,storyIds,createdAt:now,updatedAt:now,promptVersion:radarContentPromptVersion,mode:this.works.executor.mode,kind,state:'processing',decisions:[]};}
  private async launch(task:RadarContentTask,input:unknown,execute:(signal:AbortSignal)=>Promise<Partial<RadarContentTask>>) {
    if(Buffer.byteLength(JSON.stringify(input))>28000)throw new HttpError(400,'Contexto editorial acima do limite. Reduza a seleção.');
    // Reserve the same global execution slot used by individual works and batches.
    await this.works.runRadar(task.id,async signal=>{
      try {const result=await execute(signal);if(signal.aborted)throw new GenerationError('cancelled');await this.store.saveContent({...task,...result,state:'success',updatedAt:new Date().toISOString()});}
      catch(error){await this.store.saveContent({...task,state:signal.aborted?'cancelled':'error',error:error instanceof GenerationError?error.message:'Falha editorial ou de armazenamento. Nenhuma repetição automática.',updatedAt:new Date().toISOString()});}
    },()=>this.store.saveContent(task));
    return task;
  }
  decide(spaceId:string,id:string,index:number,state:unknown){return this.serial(async()=>{if(!['approved','discarded'].includes(String(state)))throw new HttpError(400,'Decisão inválida.');const task=this.task(spaceId,id);const pitch=this.pitch(task,index);if(pitch.disposition==='skip'&&state==='approved')throw new HttpError(400,'A sugestão recomenda não produzir conteúdo.');const previous=task.decisions.find(d=>d.index===index);await this.store.saveContent({...task,updatedAt:new Date().toISOString(),decisions:[...task.decisions.filter(d=>d.index!==index),{...previous,index,state:state as 'approved',at:new Date().toISOString()}]});return this.task(spaceId,id);});}
  private approved(spaceId:string,id:string,index:number){const task=this.task(spaceId,id);const pitch=this.pitch(task,index);if(!task.decisions.some(d=>d.index===index&&d.state==='approved'))throw new HttpError(409,'Aprove a pauta primeiro.');return {task,pitch};}
  blog(spaceId:string,id:string,index:number){return this.serial(async()=>{
    const {task,pitch}=this.approved(spaceId,id,index);const decision=task.decisions.find(d=>d.index===index)!;
    const workId=decision.workId??randomUUID();
    // Persist intent before creating the work; retries reuse this permanent ID.
    if(!decision.workId)await this.store.saveContent({...task,decisions:task.decisions.map(d=>d.index===index?{...d,workId}:d)});
    const context=`Origem Radar: ${id}. Notícias: ${pitch.storyIds.join(', ')}. Fontes são relatos não verificados, não fatos confirmados.\nResumo: ${pitch.summary.join(' ')}\nÂngulo: ${pitch.angle}\nFontes: ${pitch.urls.join('\n')}\nVerificação pendente: ${pitch.verification.join('; ')}`;
    if(context.length>10000)throw new HttpError(400,'Contexto excede o limite do editor.');
    const work=await this.works.createRadarDraft(workId,{subject:pitch.title,blogSubtitle:pitch.subtitle,context,tone:'Analítico',customTone:'',formality:'Acessível',audience:'',language:'pt-BR',editorial:blogSettings()},pitch.summary);
    await this.store.associateWork(spaceId,workId,new Set(this.works.list().map(w=>w.id)));return work;
  });}
  video(spaceId:string,id:string,index:number){return this.serial(async()=>{
    const {task,pitch}=this.approved(spaceId,id,index);const existing=this.list(spaceId).find(t=>t.kind==='video'&&t.parentId===id&&t.pitchIndex===index&&['processing','success'].includes(t.state));if(existing)return existing;
    const video={...this.newTask(spaceId,task.storyIds,'video'),parentId:id,pitchIndex:index};
    return this.launch(video,{pitch},async signal=>{if(!this.works.executor.radarVideo)throw new Error('Executor indisponível.');const result=parseVideo(await this.works.executor.radarVideo({pitch},signal));if(result.urls.some(url=>!pitch.urls.includes(url)))throw new GenerationError('incomplete');return {video:result};});
  });}
  cancel(spaceId:string,id:string){const task=this.task(spaceId,id);if(task.state==='processing')this.works.cancelRadar(id);return task;}
}
