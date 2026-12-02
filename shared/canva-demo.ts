import type {CanvaDraft,CanvaFlow} from './radar.js';
import {serializeCanvaCsv} from './canva.js';
export interface CanvaDemoFixture extends CanvaDraft { demo:true;label:string;sourceNote:string;approved:boolean }
export function createCanvaDemoFixtures():CanvaDemoFixture[]{
 const now='2026-01-01T00:00:00.000Z';
 return [
  {storyId:'demo-regional',flow:'noticia_regional',titulo_feed:'TESTE — NÃO PUBLICAR\nFeira fictícia em Município A',subtitulo_feed:'Exemplo de homologação. Nenhum evento real ocorreu.',titulo_story:'TESTE — NÃO PUBLICAR\nFeira fictícia em Município A',subtitulo_story:'Exemplo de homologação. Nenhum evento real ocorreu.',updatedAt:now,demo:true,label:'Notícias da região — Município A',sourceNote:'Conteúdo fictício, sem fonte ou URL de notícia real.',approved:false},
  {storyId:'demo-geral',flow:'noticia_geral',titulo_feed:'TESTE — NÃO PUBLICAR\nExemplo estadual e nacional',titulo_story:'TESTE — NÃO PUBLICAR\nExemplo estadual e nacional',updatedAt:now,demo:true,label:'Notícias estaduais/nacionais',sourceNote:'Conteúdo fictício para testar o esquema de duas colunas.',approved:false},
  {storyId:'demo-futebol',flow:'futebol_regional',titulo_feed:'TESTE — NÃO PUBLICAR\nTime fictício vence jogo teste',subtitulo_feed:'Placar inventado apenas para homologar o template; não corresponde a partida real.',titulo_story:'TESTE — NÃO PUBLICAR\nTime fictício vence jogo teste',subtitulo_story:'Placar inventado apenas para homologar o template; não corresponde a partida real.',updatedAt:now,demo:true,label:'Futebol regional',sourceNote:'Clubes, partida e resultado são fictícios; não há URL de fonte real.',approved:false},
 ];
}
export function updateCanvaDemo(fixture:CanvaDemoFixture,changes:Partial<Pick<CanvaDemoFixture,'flow'|'titulo_feed'|'subtitulo_feed'|'titulo_story'|'subtitulo_story'|'approved'>>):CanvaDemoFixture {const flow=(changes.flow??fixture.flow) as CanvaFlow;return {...fixture,...changes,flow,...(flow==='noticia_geral'?{subtitulo_feed:undefined,subtitulo_story:undefined}:{}),updatedAt:new Date().toISOString()};}
export function approvedCanvaDemoCsvs(fixtures:CanvaDemoFixture[]){const approved=fixtures.filter(item=>item.approved);if(!approved.length)throw new Error('Aprove manualmente ao menos um exemplo antes da exportação.');const outputs=new Map<CanvaFlow,string>();for(const flow of ['noticia_regional','noticia_geral','futebol_regional'] as const){const rows=approved.filter(item=>item.flow===flow);if(rows.length)outputs.set(flow,serializeCanvaCsv(flow,rows));}return outputs;}
