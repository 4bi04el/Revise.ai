import { configureRadar, configuredRadarSnapshot } from './helpers/radar-fixtures';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WorkEntry } from '../shared/contracts.js';
import { initialRadarSnapshot, makeRadarRun, radarAlgorithmVersion, radarSourceCatalog, type EditorialSpace, type RadarStoryInput } from '../shared/radar.js';
import { analyzeRadar, normalizeRadarText, radarTokens } from '../server/radar/analyzer.js';
import { readEditorialWorks } from '../server/radar/library.js';
import { RadarStore, type RadarCollectedStory } from '../server/radar/store.js';
import { normalizeStory } from '../server/radar/connectors.js';

const createdStores: RadarStore[] = [];
const temporaryRoots: string[] = [];
const time = '2026-11-12T12:00:00.000Z';

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'reviseai-r2-'));
  temporaryRoots.push(root);
  const radarPath = path.join(root, 'radar');
  const worksPath = path.join(root, 'works.json');
  const store = await RadarStore.open(radarPath, time);
  createdStores.push(store);
  await configureRadar(store);
  return { root, radarPath, worksPath, store };
}

afterEach(async () => {
  await Promise.all(createdStores.splice(0).map(store => store.close().catch(() => {})));
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function work(idNumber: number, subject: string, subtitle?: string, editorialSummary?: [string, string, string]): WorkEntry {
  const hex = idNumber.toString(16).padStart(12, '0');
  return {
    id: `10000000-0000-4000-8000-${hex}`,
    createdAt: time, updatedAt: time, mode: 'simulated', state: 'queued', stage: 'queued', versions: [], promptVersion: 'fixture',
    settings: { subject, ...(subtitle && { blogSubtitle: subtitle }), context: '', tone: 'Jornalístico', customTone: '', formality: 'Acessível', depth: 'Média', audience: '', language: 'pt-BR' },
    ...(editorialSummary && { editorialSummary }),
  };
}

async function writeWorks(file: string, works: WorkEntry[]) { await writeFile(file, JSON.stringify(works)); }

async function addStories(store: RadarStore, inputs: Array<RadarStoryInput & { spaceIds?: string[] }>) {
  const spaces = store.listSpaces().filter(space => space.active);
  const source = radarSourceCatalog[0];
  const run = makeRadarRun(spaces.map(space => space.id), [source.id], time);
  await store.startRun(run);
  const sourceRun = { sourceId: source.id, state: 'success' as const, requests: 1, received: inputs.length, skipped: 0 };
  await store.recordSourceResult(run.id, sourceRun);
  const stories = inputs.map(input => {
    const normalized = normalizeStory({ ...input, sourceId: source.id });
    return { ...normalized, spaceIds: input.spaceIds ?? spaces.map(space => space.id) } satisfies RadarCollectedStory;
  });
  await store.finishRun({
    run: { ...run, endedAt: time, state: 'success', sources: [sourceRun], fetched: stories.length, newStories: stories.length, duplicateStories: 0, newAssociations: stories.length },
    stories, sourceCache: [],
  });
}

function story(title: string, n: number, summary?: string): RadarStoryInput {
  return { sourceId: radarSourceCatalog[0].id, externalId: `feed-${n}`, title, ...(summary && { summary }), url: `https://example.test/news/${n}` };
}

describe('Radar R2 — normalização e relevância determinística', () => {
  it('normaliza acentos, caixa e pontuação e tokeniza português e inglês', () => {
    expect(normalizeRadarText('  INTELIGÊNCIA, Artificial! ')).toBe('inteligencia artificial');
    expect(radarTokens('VULNERABILIDADES — em cloud databases')).toEqual(['vulnerabilidades','cloud','databases']);
  });

  it('reconhece expressões compostas e vocabulário inglês explicitamente mapeado', async () => {
    const { store, worksPath } = await fixture();
    await addStories(store, [story('Generative AI tools for software developers', 1)]);
    const result = await analyzeRadar(store, worksPath, () => time);
    expect(result.highRelevance).toBe(1);
    expect(result.examples[0]).toMatchObject({ score: 50, level: 'high', classification: 'possible_new_angle' });
    expect(store.listAssessments()[0]).toMatchObject({ relevanceLevel: 'high', classification: 'possible_new_angle' });
    expect(store.listAssessments()[0].interestMatches.flatMap(match => match.matchedTerms)).toEqual(expect.arrayContaining(['generative ai','software developers','ai']));
  });

  it('classifica baixa uma notícia de fonte tecnológica fora dos interesses', async () => {
    const { store, worksPath } = await fixture();
    await addStories(store, [story('Chess puzzle community announces summer tournament', 2)]);
    const result = await analyzeRadar(store, worksPath, () => time);
    expect(result.lowRelevance).toBe(1);
    expect(store.listAssessments()[0]).toMatchObject({ relevanceScore: 0, relevanceLevel: 'low', classification: 'low_relevance' });
  });

  it('não promove termos genéricos comuns a relações entre notícias distintas', async () => {
    const { store, worksPath } = await fixture();
    await addStories(store, [
      story('New technology news about office chairs', 3),
      story('New technology update on garden tools', 4),
    ]);
    const result = await analyzeRadar(store, worksPath, () => time);
    expect(result.newsRelationships).toBe(0);
    expect(store.listAssessments().every(item => item.similarStories.length === 0)).toBe(true);
  });

  it('identifica possível similaridade sem fundir notícias nem apagar a coleta', async () => {
    const { store, worksPath } = await fixture();
    await addStories(store, [
      story('Artificial intelligence tools for software developers', 5),
      story('AI tools for software developers', 6),
    ]);
    const before = store.read().stories;
    const result = await analyzeRadar(store, worksPath, () => time);
    expect(result.newsRelationships).toBeGreaterThanOrEqual(2);
    expect(store.read().stories).toEqual(before);
    expect(store.listAssessments().every(item => item.similarStories[0]?.score >= 50)).toBe(true);
    expect(store.listAssessments()[0].similarStories[0]?.score).toBe(51);
  });
});

describe('Radar R2 — biblioteca, isolamento e persistência', () => {
  it('compara título, subtítulo e resumo apenas para trabalhos explicitamente associados', async () => {
    const { store, worksPath } = await fixture();
    const existing = work(1, 'Artificial intelligence tools for teachers in education', 'AI tools for teachers', ['Artificial intelligence in education', 'Benefícios e limites pedagógicos', 'Privacidade dos estudantes']);
    await writeWorks(worksPath, [existing]);
    await store.associateWork('tecnologia-ia', existing.id, new Set([existing.id]), time);
    await addStories(store, [story('AI tools for teachers in education using artificial intelligence', 7)]);
    const result = await analyzeRadar(store, worksPath, () => time);
    const match = store.listAssessments()[0].subjectMatches[0];
    expect(match).toMatchObject({ id: existing.id, relation: expect.any(String) });
    expect(match.matchedFields).toEqual(expect.arrayContaining(['title','subtitle','summary']));
    expect(result.subjectRelationships).toBe(1);
    expect('publicUrl' in match).toBe(false);
  });

  it('trata resumo editorial pendente como campo ausente na comparação', async () => {
    const { store, worksPath } = await fixture();
    const pending = work(6, 'Artificial intelligence tools for education', 'Artificial intelligence tools for education');
    await writeWorks(worksPath, [pending]);
    await store.associateWork('tecnologia-ia', pending.id, new Set([pending.id]), time);
    await addStories(store, [story('Artificial intelligence tools for education', 15)]);
    await analyzeRadar(store, worksPath, () => time);
    expect(store.listAssessments()[0].subjectMatches[0]).toMatchObject({ id: pending.id, matchedFields: ['title','subtitle'] });
  });

  it('não inventa correspondência com resumo pendente nem associa trabalhos antigos automaticamente', async () => {
    const { store, worksPath } = await fixture();
    const oldWork = work(2, 'Segurança de modelos de linguagem', 'Proteção de aplicações baseadas em IA');
    await writeWorks(worksPath, [oldWork]);
    await addStories(store, [story('New language model security vulnerability', 8)]);
    const result = await analyzeRadar(store, worksPath, () => time);
    expect(result.skippedUnassociatedWorks).toBe(1);
    expect(store.listAssessments()[0]).toMatchObject({ classification: 'library_unassigned', subjectMatches: [] });
    expect(store.read().workSpaceAssociations).toEqual([]);
  });

  it('isola a relevância por espaço mesmo quando a notícia é compartilhada', async () => {
    const { store, worksPath } = await fixture();
    const literature: EditorialSpace = { id: 'literatura', name: 'Literatura', interests: ['poetry'], sourceIds: [radarSourceCatalog[0].id], createdAt: time, active: true };
    await store.saveSpace(literature);
    const techWork = work(4, 'Artificial intelligence for software developers');
    await writeWorks(worksPath, [techWork]);
    await store.associateWork('tecnologia-ia', techWork.id, new Set([techWork.id]), time);
    await addStories(store, [{ ...story('Artificial intelligence poetry tools for software developers', 9), spaceIds: ['tecnologia-ia','literatura'] }]);
    const result = await analyzeRadar(store, worksPath, () => time);
    const tech = store.listAssessments('tecnologia-ia')[0];
    const books = store.listAssessments('literatura')[0];
    expect(tech.relevanceLevel).toBe('high');
    expect(tech.subjectMatches[0]?.id).toBe(techWork.id);
    expect(books.relevanceLevel).toBe('medium');
    expect(books.subjectMatches).toEqual([]);
    expect(books.classification).toBe('library_unassigned');
    expect(tech.spaceId).not.toBe(books.spaceId);
    expect(result.evaluations).toBe(2);
  });

  it('migra R1 v1 para v2 preservando notícias, associações e coletas', async () => {
    const { radarPath, store } = await fixture();
    await addStories(store, [story('Artificial intelligence and language models', 10)]);
    const original = store.read();
    await store.close();
    const v1 = { ...original, version: 1 } as Record<string, unknown>;
    delete v1.workSpaceAssociations;
    delete v1.assessments;
    delete v1.analysisRuns;
    await writeFile(path.join(radarPath, 'radar.json'), JSON.stringify(v1));
    const migrated = await RadarStore.open(radarPath, time);
    createdStores.push(migrated);
    expect(migrated.read()).toMatchObject({ version: 2, stories: original.stories, associations: original.associations, runs: original.runs, assessments: [], analysisRuns: [] });
  });

  it('reanálises ao mudar critérios, mantém IDs e substitui avaliação sem duplicar', async () => {
    const { store, worksPath } = await fixture();
    await addStories(store, [story('New artificial intelligence tools', 11)]);
    const first = await analyzeRadar(store, worksPath, () => time);
    const originalId = store.listAssessments()[0].id;
    const space = store.listSpaces()[0];
    await store.saveSpace({ ...space, interests: ['vulnerabilidades'] });
    const second = await analyzeRadar(store, worksPath, () => '2026-11-13T12:00:00.000Z');
    expect(first.newEvaluations).toBe(1);
    expect(second.updatedEvaluations).toBe(1);
    expect(store.listAssessments()).toHaveLength(1);
    expect(store.listAssessments()[0]).toMatchObject({ id: originalId, relevanceLevel: 'low', algorithmVersion: radarAlgorithmVersion });
  });

  it('invalida cache quando o conteúdo editorial de um trabalho associado muda', async () => {
    const { store, worksPath } = await fixture();
    const original = work(5, 'Artificial intelligence in education');
    await writeWorks(worksPath, [original]);
    await store.associateWork('tecnologia-ia', original.id, new Set([original.id]), time);
    await addStories(store, [story('AI tools transform education', 14)]);
    await analyzeRadar(store, worksPath, () => time);
    await writeWorks(worksPath, [work(5, 'Artificial intelligence in education', 'Machine learning for teachers', ['Models in classrooms', 'Limits and privacy', 'Pedagogical outcomes'])]);
    const result = await analyzeRadar(store, worksPath, () => '2026-11-13T12:00:00.000Z');
    expect(result.updatedEvaluations).toBe(1);
    expect(result.cachedEvaluations).toBe(0);
    expect(store.listAssessments()).toHaveLength(1);
  });

  it('reutiliza cache em reexecução e recupera avaliações após reinício', async () => {
    const { radarPath, worksPath, store } = await fixture();
    await addStories(store, [story('AI tools improve software development', 12)]);
    const first = await analyzeRadar(store, worksPath, () => time);
    const second = await analyzeRadar(store, worksPath, () => '2026-11-13T12:00:00.000Z');
    expect(first.newEvaluations).toBe(1);
    expect(second.cachedEvaluations).toBe(1);
    expect(store.listAssessments()).toHaveLength(1);
    await store.close();
    const reopened = await RadarStore.open(radarPath, '2026-11-14T12:00:00.000Z');
    createdStores.push(reopened);
    expect(reopened.listAssessments()).toHaveLength(1);
    expect(reopened.listAnalysisRuns().map(run => run.state)).toEqual(['success','success']);
  });

  it('marca uma análise em execução como interrompida após reinício sem retomá-la', async () => {
    const { radarPath, store } = await fixture();
    await store.startAnalysisRun({
      id: '30000000-0000-4000-8000-000000000001', startedAt: time, state: 'running', algorithmVersion: radarAlgorithmVersion,
      spaces: 1, stories: 0, evaluations: 0, newEvaluations: 0, updatedEvaluations: 0, cachedEvaluations: 0,
      highRelevance: 0, mediumRelevance: 0, lowRelevance: 0, newsRelationships: 0, subjectRelationships: 0, skippedUnassociatedWorks: 0,
    });
    await store.close();
    const reopened = await RadarStore.open(radarPath, '2026-11-13T12:00:00.000Z');
    createdStores.push(reopened);
    expect(reopened.listAnalysisRuns()[0].state).toBe('interrupted');
    expect(reopened.listAssessments()).toEqual([]);
  });

  it('lê works.json somente em leitura e não altera o Markdown editorial', async () => {
    const { root, worksPath } = await fixture();
    const editorialDir = path.join(root, 'assuntos');
    await import('node:fs/promises').then(fs => fs.mkdir(editorialDir));
    const markdownPath = path.join(editorialDir, 'assunto.md');
    await writeFile(markdownPath, '# Resumo pendente\n');
    const before = await readFile(markdownPath, 'utf8');
    await writeWorks(worksPath, [work(3, 'Assunto de teste')]);
    const projected = await readEditorialWorks(worksPath);
    expect(projected).toHaveLength(1);
    expect(projected[0]).not.toHaveProperty('versions');
    await writeFile(worksPath, JSON.stringify({ version: 1, works: [work(3, 'Assunto de teste')], batches: [] }));
    expect(await readEditorialWorks(worksPath)).toHaveLength(1);
    expect(await readFile(markdownPath, 'utf8')).toBe(before);
  });

  it('não usa rede nem Codex durante a análise', async () => {
    const { store, worksPath } = await fixture();
    await addStories(store, [story('AI and software programming', 13)]);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('rede inesperada'));
    await analyzeRadar(store, worksPath, () => time);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('rejeita entrada malformada e associações a trabalhos inexistentes', async () => {
    const { root, store } = await fixture();
    const corrupt = path.join(root, 'broken.json');
    await writeFile(corrupt, '{bad');
    await expect(readEditorialWorks(corrupt)).rejects.toThrow(/JSON válido/);
    const missing = '20000000-0000-4000-8000-000000000001';
    await expect(store.associateWork('tecnologia-ia', missing, new Set(), time)).rejects.toThrow(/não existe/);
  });

  it('falha com limite excedido sem substituir avaliações anteriores', async () => {
    const { store, worksPath } = await fixture();
    const active = store.listSpaces();
    const tooMany = Array.from({ length: 5001 }, (_, index) => ({
      id: createHash('sha256').update(`limit-${index}`).digest('hex'), title: `IA ${index}`, url: `https://example.test/${index}`,
      sourceReferences: [{ sourceId: radarSourceCatalog[0].id, externalId: `id-${index}` }], collectedAt: time, updatedAt: time,
    }));
    const fakeStore = {
      read: () => ({ ...configuredRadarSnapshot(time), stories: tooMany, associations: tooMany.map(item => ({ storyId: item.id, spaceId: active[0].id, firstSeenAt: time, lastSeenAt: time })) }),
      startAnalysisRun: vi.fn(async () => {}), finishAnalysisRun: vi.fn(async () => {}),
    } as unknown as RadarStore;
    await expect(analyzeRadar(fakeStore, worksPath, () => time)).rejects.toThrow(/limite de notícias/);
    expect(fakeStore.finishAnalysisRun).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ state: 'failed', errorCode: 'limit' }), []);
  });
});
