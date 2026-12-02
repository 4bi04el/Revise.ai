import { describe, expect, it } from 'vitest';
import { createDemoWork } from '../src/data/demo';
import { parseArticle, uuidV4, type WritingSettings } from '../shared/contracts';
import { createCanvaDemoFixtures, approvedCanvaDemoCsvs } from '../shared/canva-demo';

const settings: WritingSettings = {subject:'Assunto de teste',context:'Contexto sintético',tone:'Analítico',customTone:'',formality:'Acessível',audience:'Público de teste',language:'pt-BR'};

describe('Demonstrações sintéticas',()=>{
  it('mantém duas versões válidas e uma comparação sem depender de dados persistidos',()=>{
    const work=createDemoWork(settings);
    expect(work.settings).toEqual(settings);
    expect(work.mode).toBe('demo');expect(work.state).toBe('success');
    expect(uuidV4.test(work.id)).toBe(true);
    expect(Number.isFinite(Date.parse(work.createdAt))).toBe(true);
    expect(work.versions.map(version=>version.id)).toEqual(['a','b']);
    for(const version of work.versions){
      expect(parseArticle({title:version.title,markdown:version.markdown})).toEqual({title:version.title,markdown:version.markdown});
      expect(version.markdown).toContain('DEMONSTRAÇÃO FICTÍCIA — NÃO PUBLICAR');
      expect(version.markdown).not.toMatch(/https?:\/\/|www\./i);
    }
    expect(work.comparison?.points).toHaveLength(3);
  });
  it('cria trabalhos independentes sem reutilizar alterações feitas na demonstração anterior',()=>{
    const first=createDemoWork(settings);first.versions[0].markdown='Alteração local';
    const next=createDemoWork(settings);
    expect(next.id).not.toBe(first.id);
    expect(next.versions[0].markdown).toContain('DEMONSTRAÇÃO FICTÍCIA');
    expect(next.versions[1].markdown).not.toBe(next.versions[0].markdown);
  });
  it('usa município fictício nos exemplos Canva e mantém aprovação explícita antes do CSV',()=>{
    const fixtures=createCanvaDemoFixtures();
    expect(fixtures[0].label).toContain('Município A');
    expect(fixtures[0].titulo_feed).toContain('Município A');
    expect(fixtures.every(item=>!item.approved)).toBe(true);
    expect(()=>approvedCanvaDemoCsvs(fixtures)).toThrow(/Aprove manualmente/);
    expect(JSON.stringify(fixtures)).not.toMatch(/https?:\/\/|www\./i);
  });
});
