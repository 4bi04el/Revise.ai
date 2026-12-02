import { parseEditorialSummary } from './subject.js';
export const radarContentVersion = 1;
export const radarContentPromptVersion = 'radar-editorial-v1';
export interface Pitch {
  title: string; subtitle: string; summary: [string,string,string]; angle: string; relevance: string;
  storyIds: string[]; urls: string[]; workIds: string[]; verification: string[];
  format: 'Blog' | 'Vídeo' | 'Ambos'; disposition: 'produce' | 'skip'; reason: string;
}
export interface VideoScript {
  title: string; hook: string; context: string; development: string; closing: string; cta: string;
  narration: string; screenText: string[]; visuals: string[]; urls: string[]; verification: string[];
}
export interface RadarContentTask {
  version: 1; id: string; spaceId: string; storyIds: string[]; createdAt: string; updatedAt: string;
  promptVersion: string; mode: 'codex' | 'simulated'; kind: 'analysis' | 'video';
  state: 'processing' | 'success' | 'error' | 'cancelled' | 'interrupted';
  parentId?: string; pitchIndex?: number; pitches?: Pitch[]; video?: VideoScript; error?: string;
  decisions: { index:number; state:'approved'|'discarded'; at:string; workId?:string }[];
}
const text = (v:unknown,max=1500):string => { if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u0008]/.test(v))throw new Error('Saída editorial incompleta.');return v; };
function list(v:unknown,max=10,len=1500):string[]{if(!Array.isArray(v)||v.length>max)throw new Error('Lista editorial inválida.');return v.map(x=>text(x,len));}
function obj(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Objeto editorial inválido.');return v as Record<string,unknown>;}
function urls(v:unknown){return list(v,5,2048).map(url=>{const u=new URL(url);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw new Error('URL inválida.');return url;});}
export function parsePitches(v:unknown):Pitch[]{const root=obj(v);if(Object.keys(root).join()!=='pitches'||!Array.isArray(root.pitches)||root.pitches.length<1||root.pitches.length>5)throw new Error('Análise incompleta.');return root.pitches.map(value=>{const p=obj(value);const summary=parseEditorialSummary(p.summary);if(!summary)throw new Error('Resumo pendente na resposta.');if(summary.length!==3||!['Blog','Vídeo','Ambos'].includes(String(p.format))||!['produce','skip'].includes(String(p.disposition)))throw new Error('Pauta inválida.');return {title:text(p.title,200),subtitle:text(p.subtitle,500),summary:summary as Pitch['summary'],angle:text(p.angle),relevance:text(p.relevance),storyIds:list(p.storyIds,5,100),urls:urls(p.urls),workIds:list(p.workIds,10,100),verification:list(p.verification),format:p.format as Pitch['format'],disposition:p.disposition as Pitch['disposition'],reason:text(p.reason)};});}
export function narrationWords(text:string){return text.trim().split(/\s+/u).filter(Boolean).length;}
export function videoSeconds(video:VideoScript){return Math.ceil(narrationWords(video.narration)/135*60);}
export function parseVideo(v:unknown):VideoScript{const p=obj(v);const result={title:text(p.title,200),hook:text(p.hook),context:text(p.context),development:text(p.development),closing:text(p.closing),cta:text(p.cta),narration:text(p.narration,5000),screenText:list(p.screenText),visuals:list(p.visuals),urls:urls(p.urls),verification:list(p.verification)};if(narrationWords(result.narration)>135)throw new Error('Narração acima de 135 palavras.');return result;}
export function parseContentTasks(value:unknown):RadarContentTask[]{if(value===undefined)return [];if(!Array.isArray(value)||value.length>200)throw new Error('Limite de histórico editorial excedido.');const ids=new Set<string>();return value.map(v=>{const p=obj(v);for(const key of ['id','spaceId','createdAt','updatedAt','promptVersion'])text(p[key],100);if(p.version!==1||!['analysis','video'].includes(String(p.kind))||!['codex','simulated'].includes(String(p.mode))||!['processing','success','error','cancelled','interrupted'].includes(String(p.state))||ids.has(String(p.id))||!Number.isFinite(Date.parse(String(p.createdAt)))||!Number.isFinite(Date.parse(String(p.updatedAt))))throw new Error('Tarefa editorial inválida.');ids.add(String(p.id));list(p.storyIds,5,100);if(!Array.isArray(p.decisions)||p.decisions.length>5)throw new Error('Decisões inválidas.');for(const d of p.decisions){const x=obj(d);if(!Number.isInteger(x.index)||Number(x.index)<0||Number(x.index)>4||!['approved','discarded'].includes(String(x.state))||!Number.isFinite(Date.parse(String(x.at))))throw new Error('Decisão inválida.');if(x.workId!==undefined)text(x.workId,100);}if(p.pitches!==undefined)parsePitches({pitches:p.pitches});if(p.video!==undefined)parseVideo(p.video);if(p.state==='success'&&!(p.kind==='analysis'?p.pitches:p.video))throw new Error('Resultado ausente.');return p as unknown as RadarContentTask;});}
export function scriptMarkdown(v:VideoScript){return `# ${v.title}\n\nDuração estimada: ${videoSeconds(v)} segundos a 135 palavras/minuto; não é garantia.\n\n${(['hook','context','development','closing','cta'] as const).map((key,i)=>`## ${['Gancho (0–5s)','Contexto (5–15s)','Desenvolvimento (15–45s)','Fechamento (45–55s)','Interação (55–60s)'][i]}\n\n${v[key]}`).join('\n\n')}\n\n## Narração integral\n\n${v.narration}\n\n## Texto na tela\n\n${v.screenText.join('\n')}\n\n## Recursos visuais\n\n${v.visuals.join('\n')}\n\n## Fontes\n\n${v.urls.join('\n')}\n\n## Verificação pendente\n\n${v.verification.join('\n')}`;}
