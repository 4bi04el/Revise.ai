import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Radar } from '../src/pages/Radar';
import { configuredRadarSnapshot as initialRadarSnapshot } from './helpers/radar-fixtures';
import type { RadarContentTask } from '../shared/radar-content';
import { regionalSpaceId } from '../shared/radar';
afterEach(()=>{cleanup();vi.restoreAllMocks();});
function fixture(fail=false, count=1){
 const snapshot=initialRadarSnapshot(new Date().toISOString());let tasks:RadarContentTask[]=[];let posts=0;
 const stories=Array.from({length:count},(_,i)=>({story:{id:`news-${i}`,title:`Notícia sobre IA ${i}`,url:'https://example.org',summary:'Uma descrição editorial original. '.repeat(20),sourceReferences:[{sourceId:'hacker-news'}],collectedAt:new Date().toISOString()},association:{decision:'saved'},assessment:{relevanceLevel:'high',relevanceScore:70,interestMatches:[],subjectMatches:[]},related:[]}));
 const task:RadarContentTask={version:1,id:'task',spaceId:'tecnologia-ia',storyIds:['news-0'],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),promptVersion:'v1',mode:'simulated',kind:'analysis',state:'processing',decisions:[]};
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
  const url=String(input);let data:unknown={ok:true};let ok=true;
  if(url.endsWith('/overview'))data={...snapshot,works:[],links:[],operation:null};
  else if(url.includes('/stories?')){const q=new URL(url,'http://local').searchParams;const items=q.get('q')==='ausente'?[]:stories;data={items:items.slice((Number(q.get('page')??1)-1)*20,Number(q.get('page')??1)*20),total:items.length,summary:{total:count,high:count,medium:0,low:0}};}
  else if(url.endsWith('/analyze')&&init?.method==='POST'){posts++;if(fail){ok=false;data={error:'Há um processamento ativo. Aguarde ou cancele.'};}else{tasks=[task];data=task;}}
  else if(url.endsWith('/cancel')){tasks=[{...task,state:'cancelled'}];data=tasks[0];}
  else if(url.includes('/content/'))data={mode:'simulated',tasks};
  return {ok,json:async()=>data} as Response;
 });
 return {fetcher,posts:()=>posts,running(){tasks=[task];},complete(){tasks=[{...task,state:'success',pitches:[{title:'Pauta fundamentada',subtitle:'Subtítulo',summary:['Uma frase.','Outra frase.','Última frase.'],angle:'Ângulo específico',relevance:'Explicação',storyIds:['news-0'],urls:['https://example.org'],workIds:[],verification:['Conferir fonte completa.'],format:'Blog',disposition:'produce',reason:'Razão editorial'}]}];}};
}
it('reproduz Alta + Guardada, confirma em diálogo, cancela sem chamada, inicia uma operação e mostra progresso/resultado',async()=>{
 const f=fixture();const user=userEvent.setup();render(<Radar/>);await screen.findByText('Notícia sobre IA 0');
 await user.selectOptions(screen.getByRole('combobox',{name:'Espaço editorial'}),'tecnologia-ia');
 await user.selectOptions(screen.getByRole('combobox',{name:'Relevância'}),'high');
 await user.selectOptions(screen.getByRole('combobox',{name:'Estado editorial'}),'saved');
 const checkbox=await screen.findByRole('checkbox',{name:'Selecionar Notícia sobre IA 0'});await user.click(checkbox);
 expect(checkbox.closest('article')).toHaveClass('is-selected');expect(f.posts()).toBe(0);
 const analyze=screen.getByRole('button',{name:'Analisar com IA'});await user.click(analyze);
 let dialog=screen.getByRole('dialog',{name:'Confirmar análise conjunta'});expect(dialog).toHaveAttribute('open');expect(within(dialog).getByText(/franquia Codex/)).toBeInTheDocument();expect(within(dialog).getByRole('button',{name:'Cancelar'})).toHaveFocus();
 await user.click(within(dialog).getByRole('button',{name:'Cancelar'}));expect(f.posts()).toBe(0);expect(analyze).toHaveFocus();
 await user.click(analyze);dialog=screen.getByRole('dialog');await user.dblClick(within(dialog).getByRole('button',{name:'Confirmar uso de IA'}));
 await screen.findByText('Estado: Em execução · simulated');expect(f.posts()).toBe(1);expect(analyze).toBeDisabled();
 f.complete();await screen.findByText('Pauta fundamentada',{}, {timeout:4000});expect(screen.getByText('Estado: Concluída · simulated')).toBeInTheDocument();expect(f.posts()).toBe(1);
},10000);
it('exibe erro HTTP dentro da confirmação e não anuncia sucesso',async()=>{const f=fixture(true);const user=userEvent.setup();render(<Radar/>);await user.click(await screen.findByRole('checkbox',{name:'Selecionar Notícia sobre IA 0'}));await user.click(screen.getByRole('button',{name:'Analisar com IA'}));const dialog=screen.getByRole('dialog');await user.click(within(dialog).getByRole('button',{name:'Confirmar uso de IA'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('processamento ativo');expect(f.posts()).toBe(1);expect(screen.queryByText(/Solicitação aceita/)).not.toBeInTheDocument();});
it('mantém seleção entre filtros, informa limite cinco, resumo expansível e vazio sem apagar seleção',async()=>{fixture(false,6);const user=userEvent.setup();render(<Radar/>);await screen.findByText('Notícia sobre IA 0');for(let i=0;i<6;i++)await user.click(screen.getByRole('checkbox',{name:`Selecionar Notícia sobre IA ${i}`}));expect(screen.getByText(/Limite de cinco notícias/)).toBeInTheDocument();expect(screen.getAllByRole('checkbox',{checked:true})).toHaveLength(5);const button=screen.getAllByRole('button',{name:'Ler resumo completo'})[0];await user.click(button);expect(button).toHaveAttribute('aria-expanded','true');await user.type(screen.getByRole('textbox',{name:'Pesquisar título'}),'ausente');await screen.findByText(/Nenhuma notícia corresponde/);expect(screen.getByText(/5 de 5 notícias selecionadas/)).toBeInTheDocument();});
it('explica seleção vazia e mostra falha de backend sem silêncio',async()=>{vi.spyOn(globalThis,'fetch').mockRejectedValue(new TypeError('Failed to fetch'));render(<Radar/>);expect(await screen.findByRole('alert')).toBeInTheDocument();});
it('mostra cadastro manual no espaço regional, salva e exibe a notícia sem oferecer análise IA',async()=>{
 const snapshot=initialRadarSnapshot();let created=false;let aiCalls=0;
 const story={id:'a'.repeat(64),sourceReferences:[{sourceId:'manual-entry',externalId:'https://noticias.example/noticia-exemplo'}],title:'Notícia cadastrada de Cidade Alfa',summary:'Resumo factual fornecido pelo usuário.',url:'https://noticias.example/noticia-exemplo',collectedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),manualEntry:{sourceName:'Fonte de teste',verified:false,mentionedMunicipalityIds:[],addedAt:new Date().toISOString()}};
 vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{const url=String(input);let data:unknown={ok:true};if(url.endsWith('/overview'))data={...snapshot,works:[],links:[],operation:null};else if(url.includes('/stories?')){const regional=new URL(url,'http://local').searchParams.get('space')===regionalSpaceId;data={items:created&&regional?[{story,association:{spaceId:regionalSpaceId,storyId:story.id,decision:undefined},related:[]}]:[],total:created&&regional?1:0,summary:{total:created&&regional?1:0,high:0,medium:0,low:0}};}else if(url.endsWith('/manual-stories')&&init?.method==='POST'){created=true;data={story,decision:'unreviewed'};}else if(url.includes('/analyze')){aiCalls++;}
 return {ok:true,json:async()=>data} as Response;});
 const user=userEvent.setup();render(<Radar/>);await screen.findByRole('combobox',{name:'Espaço editorial'});await user.selectOptions(screen.getByRole('combobox',{name:'Espaço editorial'}),regionalSpaceId);await user.click(screen.getByText('Adicionar notícia'));
 await user.type(screen.getByLabelText('Título'),'Notícia cadastrada de Cidade Alfa');await user.type(screen.getByLabelText('Resumo factual'),'Resumo factual fornecido pelo usuário.');await user.type(screen.getByLabelText('Nome da fonte'),'Fonte de teste');await user.type(screen.getByLabelText('URL da notícia'),'https://noticias.example/noticia-exemplo');await user.click(screen.getByRole('button',{name:'Salvar notícia'}));
 expect(await screen.findByRole('heading',{name:'Notícia cadastrada de Cidade Alfa'})).toBeInTheDocument();expect(screen.getByText(/Entrada manual · Fonte informada: Fonte de teste · Não verificada/)).toBeInTheDocument();expect(screen.queryByRole('checkbox',{name:/Selecionar Notícia cadastrada/})).not.toBeInTheDocument();expect(aiCalls).toBe(0);
});
it('oferece texto completo somente por fornecimento manual na sessão e declara indisponibilidade automática',async()=>{
 const f=fixture();const user=userEvent.setup();render(<Radar/>);await user.selectOptions(await screen.findByRole('combobox',{name:'Espaço editorial'}),regionalSpaceId);await screen.findByText('Notícia sobre IA 0');await user.click(screen.getByText('Conteúdo · Somente metadados'));await user.click(screen.getByRole('button',{name:'Obter matéria completa'}));expect(screen.getByRole('status')).toHaveTextContent('Conteúdo completo indisponível para obtenção automática');
 const body='Texto fornecido manualmente para leitura editorial. '.repeat(4);await user.type(screen.getByRole('textbox',{name:'Texto fornecido pelo usuário'}),body);await user.click(screen.getByRole('button',{name:'Usar texto na revisão'}));expect(screen.getByText(/Texto fornecido manualmente \(parcial\/trecho\)/)).toBeInTheDocument();expect(screen.getByText(/Atualizar a página o removerá/)).toBeInTheDocument();expect(f.fetcher.mock.calls.some(([input,init])=>init?.method==='POST')).toBe(false);
});
it('mantém a busca automática de fontes personalizadas desativada e exige autorização explícita para importar RSS local',async()=>{
 const f=fixture();const user=userEvent.setup();render(<Radar/>);await user.selectOptions(await screen.findByRole('combobox',{name:'Espaço editorial'}),regionalSpaceId);await user.click(screen.getByText('Buscar notícias — importar arquivo RSS autorizado'));await user.selectOptions(screen.getByLabelText('Feed do arquivo'),'feed-alfa');const file=new File(['<rss/>'],'feed.xml',{type:'application/rss+xml'});await user.upload(screen.getByLabelText('Arquivo RSS XML ou GZIP'),file);const submit=screen.getByRole('button',{name:'Importar RSS autorizado'});expect(submit).toBeDisabled();await user.click(screen.getByRole('checkbox',{name:/Confirmo que tenho autorização/}));await user.click(submit);await waitFor(()=>expect(f.fetcher.mock.calls.some(([input,init])=>String(input).includes('/regional/import/feed-alfa')&&init?.method==='POST')).toBe(true));expect(f.fetcher.mock.calls.some(([input,init])=>String(input).includes('/operations/collect')&&init?.method==='POST')).toBe(false);
});

it('preserva seleção entre páginas sem iniciar IA',async()=>{const f=fixture(false,21);const user=userEvent.setup();render(<Radar/>);await user.click(await screen.findByRole('checkbox',{name:'Selecionar Notícia sobre IA 0'}));await user.click(screen.getByRole('button',{name:'Próxima página'}));await screen.findByText('Notícia sobre IA 20');expect(screen.getByText(/1 de 5 notícias selecionadas/)).toBeInTheDocument();await user.click(screen.getByRole('button',{name:'Página anterior'}));expect(await screen.findByRole('checkbox',{name:'Selecionar Notícia sobre IA 0'})).toBeChecked();expect(f.posts()).toBe(0);});
it('recupera operação persistida e mostra cancelamento sem novas análises',async()=>{const f=fixture();f.running();const user=userEvent.setup();render(<Radar/>);await screen.findByText('Estado: Em execução · simulated');await user.click(screen.getByRole('button',{name:'Cancelar análise'}));await screen.findByText('Estado: Cancelada · simulated');expect(f.posts()).toBe(0);});
