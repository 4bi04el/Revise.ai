import { RadarConfirmDialog } from './RadarConfirmDialog';
import { useEffect, useRef, useState } from 'react';
import { scriptMarkdown, videoSeconds, narrationWords, type RadarContentTask } from '../../shared/radar-content';
import { downloadRadarText } from '../lib/export';
export async function radarApi<T>(url:string,body?:unknown):Promise<T>{const response=await fetch(`/api/radar/${url}`,body===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});let data;try{data=await response.json();}catch{throw new Error('Resposta inválida do servidor. Confira se o backend está disponível.');}if(!response.ok)throw new Error(data.error??'Falha editorial.');return data;}
export function RadarContents({space,name,selected,onOpen}:{space:string;name:string;selected:{id:string;title:string;source:string}[];onOpen:(id:string)=>void}){
 const [tasks,setTasks]=useState<RadarContentTask[]>([]);const [mode,setMode]=useState('simulated');const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [notice,setNotice]=useState('');
 const pending=useRef(false); const requestVersion=useRef(0); const [ready,setReady]=useState(false);
 const [connectionError,setConnectionError]=useState('');
 const [confirmation,setConfirmation]=useState<{kind:'analysis'|'video';id?:string;index?:number}|null>(null);
 async function load(){const version=++requestVersion.current;const data=await radarApi<{tasks:RadarContentTask[];mode:string}>(`content/${space}`);if(version===requestVersion.current){setTasks(data.tasks??[]);setMode(data.mode);setReady(true);setConnectionError('');}}
 useEffect(()=>{let alive=true; const update=()=>{if(alive)void load().catch(e=>{if(alive)setConnectionError(readableError(e));});};update();const timer=setInterval(update,2000);return()=>{alive=false;requestVersion.current++;clearInterval(timer);};},[space]);
 async function act(action:()=>Promise<unknown>){if(pending.current)return;pending.current=true;setBusy(true);setError('');requestVersion.current++;try{await action();await load();}catch(e){setNotice('');setError(readableError(e));}finally{pending.current=false;setBusy(false);}}
 async function confirmAnalysis(){
   if(!confirmation)return;
   await act(async()=>{
     setNotice('Enviando solicitação ao servidor…');
     const task=await radarApi<RadarContentTask>(confirmation.kind==='analysis'?`content/${space}/analyze`:`content/${space}/${confirmation.id}/${confirmation.index}/video`,confirmation.kind==='analysis'?{ids:selected.map(s=>s.id),confirm:true,mode}:{confirm:true,mode});
     if(!task?.id||!['processing','success','error','cancelled','interrupted'].includes(task.state))throw new Error('O servidor não confirmou uma operação válida.');
     setTasks(previous=>[task,...previous.filter(t=>t.id!==task.id)]);
     setNotice(task.state==='processing'?'Solicitação aceita. Análise em execução no backend. Você pode mudar de página.':'Resultado anterior recuperado.');
     setConfirmation(null);
   });
 }
 async function copy(text:string){try{await navigator.clipboard.writeText(text);setNotice('Texto copiado.');}catch{setError('Não foi possível copiar. Use a exportação.');}}
 return <section className="radar-ai" aria-label="Produção editorial com IA"><h2>Análise editorial com IA</h2><p>Selecione até cinco notícias deste espaço. Uma análise usa uma chamada conjunta. Coleta e classificação lexical continuam sem IA.</p>{connectionError&&<p role="alert">{connectionError}</p>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <div className="radar-ai-toolbar"><p id="radar-selection-help" aria-live="polite">{selected.length} de 5 notícias selecionadas{!selected.length ? ' — selecione pelo menos uma notícia para analisar.' : '. A seleção é preservada entre filtros e páginas.'}</p><button className="primary-button" aria-describedby="radar-selection-help" disabled={!ready||busy||tasks.some(t=>t.state==='processing')||!selected.length||selected.length>5} onClick={()=>setConfirmation({kind:'analysis'})}>Analisar com IA</button></div>{!ready&&<p role="status">Confirmando conexão e executor…</p>}{ready&&mode==='simulated'&&<p className="radar-meta">Modo simulado. Para IA real, inicie no terminal: <code>REVISE_EXECUTOR=codex npm run dev</code></p>}
 {confirmation&&<RadarConfirmDialog busy={busy} onCancel={()=>{setConfirmation(null);setError('');}}>
 <h2 id="radar-confirm-title">Confirmar {confirmation.kind==='analysis'?'análise conjunta':'geração de roteiro'}</h2>
 <p id="radar-confirm-description">Espaço: {name}. Executor: {mode}. Esta ação usa uma chamada e pode consumir a franquia Codex no modo real. O consumo de tokens varia conforme o contexto.</p>
 {confirmation.kind==='analysis'&&<><p>{selected.length} notícias selecionadas</p><ul>{selected.map(s=><li key={s.id}>{s.title} — {s.source}</li>)}</ul></>}
 {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Enviando solicitação…</p>}
 <button className="primary-button" disabled={busy} onClick={()=>void confirmAnalysis()}>{busy?'Enviando…':'Confirmar uso de IA'}</button>
 </RadarConfirmDialog>}
 {tasks.some(t=>t.state==='processing')&&<p role="status">Processamento em execução no backend. Os resultados permanecem disponíveis após trocar de página.</p>}
 {[...tasks].filter(t=>t.kind==='analysis').sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id)).map(task=><article className="radar-story" key={task.id}><h3>Análise de {new Date(task.createdAt).toLocaleString('pt-BR')}</h3><p role="status">Estado: {taskStates[task.state]} · {task.mode}</p>{task.error&&<p role="alert">{task.error}</p>}{task.state==='processing'&&<button disabled={busy} onClick={()=>void act(()=>radarApi(`content/${space}/${task.id}/cancel`,{}))}>Cancelar análise</button>}
 {task.pitches?.map((pitch,index)=>{const decision=task.decisions.find(d=>d.index===index);const video=tasks.find(t=>t.kind==='video'&&t.parentId===task.id&&t.pitchIndex===index&&t.state==='success')??[...tasks].reverse().find(t=>t.kind==='video'&&t.parentId===task.id&&t.pitchIndex===index);return <section key={index}><h3>{pitch.title}</h3><p>{pitch.subtitle}</p><p>{pitch.summary.join(' ')}</p><p>Ângulo: {pitch.angle}</p><p>Pertinência: {pitch.relevance}</p><p>{pitch.disposition==='skip'?'Não produzir':'Produção sugerida'}: {pitch.reason} · Formato: {pitch.format}</p><p>Decisão: {decision?.state??'Pendente'}</p><ul>{pitch.urls.map(url=><li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{url}</a></li>)}</ul><p>Notícias: {pitch.storyIds.join(', ')}</p><p>Trabalhos relacionados: {pitch.workIds.join(', ')||'Nenhum'}</p><p>Verificação pendente: {pitch.verification.join('; ')||'Nenhuma indicada. As fontes completas não foram verificadas.'}</p><div className="radar-controls">
 <button disabled={busy||pitch.disposition==='skip'||decision?.state==='approved'} onClick={()=>void act(()=>radarApi(`content/${space}/${task.id}/${index}/decision`,{state:'approved'}))}>Aprovar pauta</button><button disabled={busy||decision?.state==='discarded'} onClick={()=>void act(()=>radarApi(`content/${space}/${task.id}/${index}/decision`,{state:'discarded'}))}>Descartar sugestão</button>
 <button disabled={busy||decision?.state!=='approved'} onClick={()=>void act(async()=>{const work=await radarApi<{id:string}>(`content/${space}/${task.id}/${index}/blog`,{});onOpen(work.id);})}>{decision?.workId?'Abrir trabalho de blog':'Criar trabalho de blog'}</button>
 <button disabled={busy||decision?.state!=='approved'||video?.state==='success'||video?.state==='processing'} onClick={()=>setConfirmation({kind:'video',id:task.id,index})}>Gerar roteiro</button></div>
 {video&&<section aria-label="Roteiro de vídeo Instagram"><h4>Roteiro de vídeo — Instagram</h4><p role="status">Estado: {taskStates[video.state]}</p>{video.error&&<p role="alert">{video.error}</p>}{video.state==='processing'&&<button onClick={()=>void act(()=>radarApi(`content/${space}/${video.id}/cancel`,{}))}>Cancelar roteiro</button>}{video.video&&<><p>{videoSeconds(video.video)} segundos estimados a 135 palavras/minuto · {narrationWords(video.video.narration)} palavras. A duração depende da fala.</p><p>{video.video.narration}</p><pre className="radar-script">{scriptMarkdown(video.video)}</pre><div className="radar-controls"><button onClick={()=>void copy(video.video!.narration)}>Copiar narração</button><button onClick={()=>void copy(scriptMarkdown(video.video!))}>Copiar roteiro completo</button><button onClick={()=>downloadRadarText(scriptMarkdown(video.video!),'txt')}>Exportar TXT</button><button onClick={()=>downloadRadarText(scriptMarkdown(video.video!),'md')}>Exportar Markdown</button></div></>}</section>}
 </section>;})}</article>)}
 </section>;
}

const taskStates = {processing:'Em execução',success:'Concluída',error:'Falhou',cancelled:'Cancelada',interrupted:'Interrompida'};
function readableError(error:unknown){return error instanceof TypeError ? 'Não foi possível acessar o backend. Confira o servidor local e tente novamente.' : error instanceof Error ? error.message : 'Falha ao consultar o servidor local.';}
