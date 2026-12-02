import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Radar } from '../src/pages/Radar';
import { configuredRadarSnapshot as initialRadarSnapshot } from './helpers/radar-fixtures';
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('carrega sem coleta automática, apresenta controles acessíveis e confirma decisão manual',async()=>{
 const snapshot=initialRadarSnapshot(new Date().toISOString());
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
 const url=String(input); let data:unknown={ok:true};
 if(url.endsWith('overview'))data={...snapshot,works:[],links:[],operation:null};
 else if(url.includes('stories?'))data={total:1,items:[{story:{id:'news',title:'Novidade de tecnologia',url:'https://example.com',sourceReferences:[],collectedAt:new Date().toISOString()},association:{},related:[]}]};
 return {ok:true,json:async()=>data} as Response;
 });
 const user=userEvent.setup();render(<Radar/>);await screen.findByText('Novidade de tecnologia');
 expect(fetcher.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
 expect(screen.getByRole('combobox',{name:'Espaço editorial'})).toBeInTheDocument();
 await user.click(screen.getByRole('button',{name:'Guardar pauta'}));await screen.findByText('Decisão editorial salva.');
 expect(fetcher.mock.calls.some(([url,init])=>String(url).endsWith('/decision')&&init?.body===JSON.stringify({decision:'saved'}))).toBe(true);
 await user.click(screen.getByRole('button',{name:'Criar espaço'}));expect(screen.getByRole('textbox',{name:'Nome'})).toHaveFocus();
 expect(screen.getByRole('checkbox',{name:'Hacker News'})).not.toBeChecked();
 await user.click(screen.getByRole('button',{name:'Cancelar edição'}));
 await user.click(screen.getByRole('button',{name:'Analisar notícias'}));await waitFor(()=>expect(fetcher.mock.calls.some(([url])=>String(url).endsWith('/operations/analyze'))).toBe(true));
 expect(screen.getByRole('link',{name:'Novidade de tecnologia'})).toHaveAttribute('rel','noopener noreferrer');
});
it('mostra falha de carregamento sem ocultá-la',async()=>{vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('Falha de leitura'));render(<Radar/>);expect(await screen.findByRole('alert')).toHaveTextContent('Falha de leitura');});

it('mostra instalação vazia e exige UF escolhida para cadastrar o primeiro município',async()=>{
 const {initialRadarSnapshot}=await import('../shared/radar');
 const snapshot=initialRadarSnapshot();
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(input)=>({ok:true,json:async()=>String(input).endsWith('overview')?{...snapshot,works:[],links:[],operation:null}:{total:0,items:[]}} as Response));
 const user=userEvent.setup();render(<Radar/>);
 await screen.findByText(/Nenhuma fonte cadastrada/);
 expect(fetcher.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
 await user.selectOptions(screen.getByRole('combobox',{name:'Espaço editorial'}),'regional');
 await user.click(screen.getByText('Municípios monitorados (0 ativos)'));
 expect(screen.getByLabelText('UF')).toHaveValue('');
 await user.type(screen.getByLabelText('Adicionar município'),'Cidade Exemplo');
 expect(screen.getByRole('button',{name:'Adicionar'})).toBeDisabled();
 await user.type(screen.getByLabelText('UF'),'aa');
 await user.click(screen.getByRole('button',{name:'Adicionar'}));
 await screen.findByText('Município adicionado.');
 const request=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/regional/municipalities')&&init?.method==='PUT');
 expect(JSON.parse(String(request?.[1]?.body)).municipalities).toEqual([{id:'cidade-exemplo',name:'Cidade Exemplo',aliases:[],uf:'AA',priority:3,active:true}]);
});

it('permite cadastrar fonte de arquivo e marcar região com ID próprio',async()=>{
 const {initialRadarSnapshot}=await import('../shared/radar');
 const snapshot=initialRadarSnapshot();
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(input)=>({ok:true,json:async()=>String(input).endsWith('overview')?{...snapshot,works:[],links:[],operation:null}:{total:0,items:[]}} as Response));
 const user=userEvent.setup();render(<Radar/>);await screen.findByText(/Nenhuma fonte cadastrada/);
 await user.click(screen.getByText('Cadastrar fonte RSS'));
 await user.type(screen.getByLabelText('ID da fonte'),'jornal-exemplo');await user.type(screen.getByLabelText('Nome da fonte RSS'),'Jornal Exemplo');await user.type(screen.getByLabelText('URL do feed'),'https://news.example/feed');
 await user.click(screen.getByRole('button',{name:'Salvar fonte'}));await screen.findByText(/Fonte cadastrada. Vincule/);
 const source=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/sources')&&init?.method==='POST');
 expect(JSON.parse(String(source?.[1]?.body))).toMatchObject({id:'jornal-exemplo',enabled:false,kind:'rss'});
 await user.click(screen.getByRole('button',{name:'Criar espaço'}));await user.type(screen.getByLabelText('Nome',{exact:true}),'Região Exemplo');await user.click(screen.getByLabelText('Região com classificação geográfica'));await user.click(screen.getByRole('button',{name:'Salvar espaço'}));
 await screen.findByText('Espaço salvo.');
 const region=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/spaces')&&init?.method==='POST');expect(JSON.parse(String(region?.[1]?.body))).toMatchObject({name:'Região Exemplo',regional:true,sourceIds:[]});
});

it('permite começar com zero espaços sem loading permanente ou consultas editoriais inválidas',async()=>{
 const {initialRadarSnapshot}=await import('../shared/radar');const snapshot={...initialRadarSnapshot(),spaces:[]};
 const fetcher=vi.spyOn(globalThis,'fetch').mockResolvedValue({ok:true,json:async()=>({...snapshot,works:[],links:[],operation:null})} as Response);
 render(<Radar/>);await screen.findByText('Crie um espaço editorial para começar.');
 expect(screen.queryByText('Carregando notícias…')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Criar espaço'})).toBeEnabled();
 expect(fetcher.mock.calls.every(([url])=>String(url).endsWith('/overview'))).toBe(true);
});
