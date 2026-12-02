import { initialRadarSnapshot, radarSourceCatalog, type RadarSnapshot, type RegionalMunicipality } from '../../shared/radar';
import type { RadarStore } from '../../server/radar/store';

// Explicit test-only configuration. Never used by application initialization.
export const municipalities: RegionalMunicipality[] = [
  {id:'cidade-alfa',name:'Cidade Alfa',aliases:['Alfa'],uf:'AA',priority:5,active:true},
  {id:'cidade-beta',name:'Cidade Beta',aliases:['Beta'],uf:'BB',priority:4,active:true},
  {id:'cidade-gama',name:'Cidade Gama',aliases:[],uf:'AA',priority:3,active:true},
];
export function configuredRadarSnapshot(now = new Date().toISOString()): RadarSnapshot {
  const snapshot=initialRadarSnapshot(now);
  snapshot.sources=[...radarSourceCatalog.map(source=>({...source,enabled:true,createdAt:now})),
    {id:'feed-alfa',name:'Jornal Alfa',url:'https://news.example/feed.xml',kind:'rss',enabled:false,createdAt:now},
    {id:'feed-beta',name:'Jornal Beta',url:'https://news.example/other.xml',kind:'rss',enabled:false,createdAt:now}];
  snapshot.spaces[0]={...snapshot.spaces[0],id:'tecnologia-ia',name:'Tecnologia e IA',interests:['inteligência artificial','desenvolvimento','segurança'],sourceIds:radarSourceCatalog.map(source=>source.id)};
  snapshot.spaces[1].sourceIds=['feed-alfa','feed-beta'];
  snapshot.regionalMunicipalities=structuredClone(municipalities);
  return snapshot;
}
export async function configureRadar(store: RadarStore) {
  const config=configuredRadarSnapshot();
  await store.update(snapshot=>({...snapshot,sources:config.sources,spaces:config.spaces,regionalMunicipalities:config.regionalMunicipalities}));
}
