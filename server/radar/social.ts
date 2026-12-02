import {randomUUID} from 'node:crypto';
import {type SocialTask,type SocialInput,parseSocialResult} from '../../shared/radar-social.js';
import {type CanvaFlow} from '../../shared/radar.js';
import {RadarStore} from './store.js';
import {WorkService,HttpError} from '../works.js';
import {classifyRegionalStory} from './regional.js';
export class RadarSocialService {
 constructor(private store:RadarStore,private works:WorkService){}
 list(storyId:string){return (this.store.read().socialTasks??[]).filter(t=>t.storyId===storyId);}
 private save(task:SocialTask){return this.store.update(s=>({...s,socialTasks:[...(s.socialTasks??[]).filter(t=>t.id!==task.id),task].slice(-100)}));}
 async start(storyId:string,flow:CanvaFlow,kind:'canva'|'instagram'){
  if(!['noticia_regional','noticia_geral','futebol_regional'].includes(flow)||!['canva','instagram'].includes(kind))throw new HttpError(400,'Fluxo ou geração inválidos.');
  const snapshot=this.store.read();const story=snapshot.stories.find(s=>s.id===storyId);
  if(!story||!snapshot.associations.some(a=>a.storyId===storyId&&a.decision==='saved'))throw new HttpError(403,'Aprove a notícia antes de gerar.');
  const geography=classifyRegionalStory(story,snapshot.regionalMunicipalities??[]);
  if(['sponsored','institutional','opinion'].includes(geography.contentType))throw new HttpError(403,'Tipo de conteúdo exige revisão editorial; geração noticiosa padrão bloqueada.');
  const input:SocialInput={flow,kind,story:{title:story.title,summary:story.summary,url:story.url},context:{geography,sources:story.sourceReferences.map(r=>snapshot.sources.find(s=>s.id===r.sourceId)?.name),publishedAt:story.publishedAt}};
  if(JSON.stringify(input).length>15000)throw new HttpError(400,'Contexto acima do limite.');
  const now=new Date().toISOString();const task:SocialTask={id:randomUUID(),storyId,flow,kind,mode:this.works.executor.mode,state:'processing',createdAt:now,updatedAt:now,input};
  await this.works.runRadar(task.id,async signal=>{try{if(!this.works.executor.radarSocial)throw new Error('Executor indisponível.');const result=parseSocialResult(await this.works.executor.radarSocial(input,signal),input);if(signal.aborted)throw new Error('Cancelado');await this.save({...task,state:'success',result,updatedAt:new Date().toISOString()});}catch{await this.save({...task,state:signal.aborted?'cancelled':'error',error:'Geração interrompida ou resposta inválida. Tente novamente somente por ação manual.',updatedAt:new Date().toISOString()});}},()=>this.save(task));
  return task;
 }
 async edit(id:string,value:unknown){const task=(this.store.read().socialTasks??[]).find(t=>t.id===id&&t.state==='success');if(!task)throw new HttpError(404,'Resultado indisponível.');const editedResult=parseSocialResult(value,task);await this.save({...task,editedResult,updatedAt:new Date().toISOString()});}
 cancel(id:string){if(!(this.store.read().socialTasks??[]).some(t=>t.id===id))throw new HttpError(404,'Geração inexistente.');this.works.cancelRadar(id);}
}
