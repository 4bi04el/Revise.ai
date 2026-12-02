import {describe,it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {canvaFlowHeaders,parseCanvaCsv,prepareCanvaDraft,serializeCanvaCsv,wrapEditorialText} from '../shared/canva';
import type {CanvaDraft} from '../shared/radar';
const base={storyId:'a'.repeat(64),flow:'noticia_regional' as const,titulo_feed:'Título, com "aspas"\nsegunda linha',subtitulo_feed:'Informação verificada',titulo_story:'Título',subtitulo_story:'Contexto',updatedAt:'2026-11-13T00:00:00.000Z'} satisfies CanvaDraft;
function parseCsvIndependently(csv:string):string[][]{
  const script="import csv,io,json,sys\ntext=sys.stdin.read()\nif text.startswith('\\ufeff'): text=text[1:]\nprint(json.dumps(list(csv.reader(io.StringIO(text,newline=''))),ensure_ascii=False))";
  return JSON.parse(execFileSync('python3',['-I','-S','-c',script],{input:csv,encoding:'utf8',maxBuffer:1024*1024}));
}
describe('CSV Canva por fluxo',()=>{it('mantém exatamente quatro colunas regionais e multiline/acentos/aspas',()=>{const parsed=parseCanvaCsv(serializeCanvaCsv('noticia_regional',[base]));expect(parsed[0]).toEqual(canvaFlowHeaders.noticia_regional);expect(parsed[1]).toEqual([base.titulo_feed,base.subtitulo_feed,base.titulo_story,base.subtitulo_story]);});it('exporta notícia geral com exatamente duas colunas sem subtítulos',()=>{const draft=prepareCanvaDraft({id:base.storyId,title:'Título geral'},'noticia_geral');const parsed=parseCanvaCsv(serializeCanvaCsv('noticia_geral',[draft]));expect(parsed[0]).toEqual(['titulo_feed','titulo_story']);expect(parsed[1]).toHaveLength(2);});it('preserva quebras existentes e sinaliza excesso sem truncar nem partir palavras',()=>{const result=wrapEditorialText('Palavra longa preservada com texto complementar bastante extenso',3,12);expect(result.text).toContain('Palavra');expect(result.exceeds).toBe(true);});});
it('neutraliza fórmulas sem alterar o texto guardado e preserva a estrutura CSV',()=>{
  const cases:[string,string][]=[
    ['=1+1',"'=1+1"],['+1+1',"'+1+1"],['-1+1',"'-1+1"],['@SUM(1)',"'@SUM(1)"],
    [' =1+1',"' =1+1"],['\t=1+1',"'\t=1+1"],['\n=1+1',"'\n=1+1"],['\r\n=1+1',"'\r\n=1+1"],
    [' \t\u0001=1+1',"' \t\u0001=1+1"],['＝1+1',"'＝1+1"],
    ['texto comum','texto comum'],['texto, com vírgula','texto, com vírgula'],
    ['texto com "aspas"','texto com "aspas"'],['linha um\nlinha dois','linha um\nlinha dois'],
    ['ação – 東京','ação – 東京'],['',''],["'já prefixado","'já prefixado"],['texto",=1+1','texto",=1+1'],
  ];
  const drafts=cases.map(([value])=>({...base,flow:'noticia_regional' as const,titulo_feed:value,subtitulo_feed:value,titulo_story:value,subtitulo_story:value}));
  const storedValues=drafts.map(draft=>[draft.titulo_feed,draft.subtitulo_feed,draft.titulo_story,draft.subtitulo_story]);
  const parsed=parseCsvIndependently(serializeCanvaCsv('noticia_regional',drafts));
  expect(parsed[0]).toEqual(canvaFlowHeaders.noticia_regional);
  expect(parsed).toHaveLength(cases.length+1);
  expect(parsed.slice(1).every(row=>row.length===4)).toBe(true);
  expect(parsed.slice(1)).toEqual(cases.map(([,expected])=>[expected,expected,expected,expected]));
  expect(drafts.map(draft=>[draft.titulo_feed,draft.subtitulo_feed,draft.titulo_story,draft.subtitulo_story])).toEqual(storedValues);
});
