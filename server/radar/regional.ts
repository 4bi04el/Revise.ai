import type { RadarStory } from '../../shared/radar.js';
import type { RegionalMunicipality } from '../../shared/radar.js';

export type RegionalContentType='news'|'institutional'|'opinion'|'sponsored'|'indeterminate';
export interface GeoClassification { primaryMunicipality?:string; mentionedMunicipalities:string[]; confidence:'high'|'medium'|'low'|'indeterminate'; evidence:string[]; reach:'local'|'regional'|'unknown'; contentType:RegionalContentType }
const normalize=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
const escapeRegExp=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const containsTerm=(text:string,term:string)=>new RegExp(`(^|[^\\p{L}])${escapeRegExp(normalize(term))}([^\\p{L}]|$)`,'u').test(text);
export function classifyRegionalStory(story:Pick<RadarStory,'title'|'summary'|'url'>,municipalities:RegionalMunicipality[]):GeoClassification{
 const title=normalize(story.title), body=normalize(`${story.title} ${story.summary??''}`), url=normalize(story.url);
 const found=municipalities.filter(m=>m.active).map(m=>({m,term:[m.name,...m.aliases].find(n=>containsTerm(body,n))})).filter(x=>x.term);
 const mentioned=[...new Set(found.map(x=>x.m.id))];
 const titleHits=found.filter(x=>[x.m.name,...x.m.aliases].some(n=>containsTerm(title,n)));
 const primary=titleHits.length===1?titleHits[0]:undefined;
 const evidence=found.slice(0,10).map(x=>`${x.m.name}: menção em título/resumo`);
 let contentType:RegionalContentType='indeterminate';
 if(/especial[-_]publicitario|publieditorial|conteudo patrocinado/.test(url))contentType='sponsored';
 else if(/coluna|opiniao|blog/.test(`${title} ${url}`))contentType='opinion';
 else if(/prefeitura|governo|secretaria|assessoria/.test(normalize(story.title)))contentType='institutional';
 else if(primary)contentType='news';
 return { ...(primary&&{primaryMunicipality:primary.m.id}),mentionedMunicipalities:mentioned,confidence:primary?'medium':mentioned.length?'low':'indeterminate',evidence,reach:mentioned.length>1?'regional':mentioned.length?'local':'unknown',contentType};
}
