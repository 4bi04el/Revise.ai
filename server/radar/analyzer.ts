import { createHash, randomUUID } from 'node:crypto';
import {
  radarAlgorithmVersion, radarMaxAssessments, radarMaxEvaluationsPerSpace, radarMaxSimilarStories, radarMaxSubjectMatches,
  type EditorialSpace, type RadarAssessment, type RadarSharedTermLink, type RadarStory, type RadarSubjectMatch,
} from '../../shared/radar.js';
import { readEditorialWorks, type EditorialLibraryEntry } from './library.js';
import { RadarStore } from './store.js';

const stopwords = new Set((
  'a ao aos as com como da das de do dos e ela elas ele eles em entre era essa esse estas este eu foi foram ha isso isto ja mais mas me mesmo minha muito na nas nem no nos nossa nossas nosso nossos o os ou para pela pelas pelo pelos por qual quando que quem se sem seu seus sua suas também tem ter um uma umas uns vai voce voces nova novo hoje anunciado anuncia empresa noticia noticias tecnologia tech update updates ' +
  'a an and are as at be been but by for from has have he her his i in is it its of on or our she that the their them they this to was we were will with you your new today announced announces company news technology tech update updates'
).split(/\s+/));

const concepts = [
  { id: 'ai', interest: 'inteligência artificial', weight: 30, aliases: ['inteligência artificial','artificial intelligence','ai','machine learning','aprendizado de máquina','generative ai','generative artificial intelligence','ia generativa','gen ai'] },
  { id: 'language-models', interest: 'modelos de linguagem', weight: 25, aliases: ['modelo de linguagem','modelos de linguagem','large language model','large language models','language model','language models','llm','llms'] },
  { id: 'software-development', interest: 'desenvolvimento de software', weight: 20, aliases: ['desenvolvimento de software','software development','programação','programming','programmer','programmers','coding','software developer','software developers','developer','developers','software engineering','engenharia de software'] },
  { id: 'cybersecurity', interest: 'segurança digital', weight: 25, aliases: ['cibersegurança','segurança digital','cybersecurity','cyber security','information security','computer security','infosec','cyber attack','cyber attacks','data breach','data breaches'] },
  { id: 'vulnerability', interest: 'vulnerabilidades', weight: 30, aliases: ['vulnerabilidade','vulnerabilidades','vulnerability','vulnerabilities','security flaw','security flaws','zero day','zero-day','cve'] },
  { id: 'automation', interest: 'automação', weight: 20, aliases: ['automação','automation','automated workflow','automated workflows','workflow automation','process automation'] },
  { id: 'developer-tools', interest: 'ferramentas de programação', weight: 20, aliases: ['ferramenta de programação','ferramentas de programação','developer tool','developer tools','programming tool','programming tools','coding assistant','coding assistants','code editor','code editors','ide'] },
  { id: 'privacy', interest: 'privacidade', weight: 20, aliases: ['privacidade','privacy','data privacy','data protection','proteção de dados'] },
  { id: 'infrastructure', interest: 'infraestrutura tecnológica', weight: 20, aliases: ['infraestrutura','infrastructure','cloud computing','cloud platform','cloud platforms','database','databases','data center','data centers','computing platform','computing platforms'] },
] as const;

const interestConcepts: Record<string, string[]> = {
  'inteligencia artificial': ['ai','language-models','automation'],
  'desenvolvimento': ['software-development','developer-tools','infrastructure'],
  'seguranca': ['cybersecurity','vulnerability','privacy'],
};

export function normalizeRadarText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
    .replace(/&/g, ' and ').replace(/[’']/g, '').replace(/[-_]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function radarTokens(value: string): string[] {
  return normalizeRadarText(value).split(' ').filter(token => token && !stopwords.has(token));
}

function sha256(value: string) { return createHash('sha256').update(value).digest('hex'); }

function matchPhrase(normalized: string, phrase: string) {
  const candidate = normalizeRadarText(phrase);
  return candidate.length > 0 && (` ${normalized} `).includes(` ${candidate} `);
}

function interestMatches(space: EditorialSpace, title: string, summary: string) {
  const normalized = normalizeRadarText(`${title} ${summary}`);
  const matches = new Map<string, { interest: string; matchedTerms: Set<string>; weight: number }>();
  for (const interest of space.interests) {
    const normalizedInterest = normalizeRadarText(interest);
    const mapped = interestConcepts[normalizedInterest];
    const matchingConcepts = mapped ? concepts.filter(concept => mapped.includes(concept.id))
      : concepts.filter(concept => normalizeRadarText(concept.interest) === normalizedInterest);
    if (matchingConcepts.length) {
      for (const concept of matchingConcepts) {
        const found = concept.aliases.filter(alias => matchPhrase(normalized, alias));
        if (!found.length) continue;
        const previous = matches.get(concept.id);
        matches.set(concept.id, { interest, matchedTerms: new Set([...(previous?.matchedTerms ?? []), ...found]), weight: concept.weight });
      }
    } else if (matchPhrase(normalized, interest)) {
      matches.set(`custom:${normalizedInterest}`, { interest, matchedTerms: new Set([interest]), weight: 30 });
    }
  }
  const result = [...matches.values()].map(match => ({ interest: match.interest, matchedTerms: [...match.matchedTerms].sort(), weight: match.weight }));
  const score = Math.min(100, result.reduce((total, match) => total + match.weight, 0));
  return { matches: result, score, level: score >= 45 ? 'high' as const : score >= 20 ? 'medium' as const : 'low' as const };
}

interface LexicalDocument { id: string; fields: Record<string, string>; vector: Map<string, number> }

function document(id: string, fields: Record<string, string>, weights: Record<string, number>): LexicalDocument {
  const vector = new Map<string, number>();
  for (const [field, value] of Object.entries(fields)) {
    const weight = weights[field] ?? 1;
    for (const token of radarTokens(value)) vector.set(token, (vector.get(token) ?? 0) + weight);
  }
  return { id, fields, vector };
}

function idfVectors(documents: LexicalDocument[]) {
  const frequencies = new Map<string, number>();
  for (const doc of documents) for (const token of doc.vector.keys()) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  const idf = (token: string) => Math.log((documents.length + 1) / ((frequencies.get(token) ?? 0) + 1)) + 1;
  return new Map(documents.map(doc => {
    const vector = new Map([...doc.vector].map(([token, weight]) => [token, weight * idf(token)]));
    const magnitude = Math.sqrt([...vector.values()].reduce((total, weight) => total + weight * weight, 0));
    return [doc.id, { vector, magnitude }];
  }));
}

function cosine(left: { vector: Map<string, number>; magnitude: number }, right: { vector: Map<string, number>; magnitude: number }) {
  if (!left.magnitude || !right.magnitude) return { score: 0, sharedTerms: [] as string[] };
  const sharedTerms: string[] = [];
  let dot = 0;
  for (const [token, weight] of left.vector) {
    const other = right.vector.get(token);
    if (other !== undefined) { dot += weight * other; sharedTerms.push(token); }
  }
  const score = dot / (left.magnitude * right.magnitude);
  return { score, sharedTerms: sharedTerms.sort((a, b) => (right.vector.get(b)! * left.vector.get(b)! - right.vector.get(a)! * left.vector.get(a)!) || a.localeCompare(b)).slice(0, 8) };
}

function candidatePairs(documents: LexicalDocument[]) {
  const postings = new Map<string, number[]>();
  documents.forEach((doc, index) => {
    for (const token of doc.vector.keys()) {
      const entries = postings.get(token) ?? [];
      entries.push(index);
      postings.set(token, entries);
    }
  });
  const maxDocumentFrequency = Math.max(3, Math.min(25, Math.ceil(documents.length * 0.1)));
  const pairs: Array<[number, number]> = [];
  const maxPairs = 200_000;
  for (let left = 0; left < documents.length && pairs.length < maxPairs; left++) {
    const counts = new Map<number, number>();
    for (const token of documents[left].vector.keys()) {
      const ids = postings.get(token)!;
      if (ids.length > maxDocumentFrequency) continue;
      for (const right of ids) if (right > left) counts.set(right, (counts.get(right) ?? 0) + 1);
    }
    const nearest = [...counts].sort((a, b) => b[1] - a[1] || documents[a[0]].id.localeCompare(documents[b[0]].id)).slice(0, 40);
    for (const [right] of nearest) {
      pairs.push([left, right]);
      if (pairs.length >= maxPairs) break;
    }
  }
  return pairs;
}

function retainTopLink<T extends RadarSharedTermLink>(map: Map<string, T[]>, key: string, link: T, limit: number) {
  const values = [...(map.get(key) ?? []), link].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  map.set(key, values.slice(0, limit));
}

function crossCandidatePairs(leftDocs: LexicalDocument[], rightDocs: LexicalDocument[]) {
  const postings = new Map<string, number[]>();
  rightDocs.forEach((doc, index) => {
    for (const token of doc.vector.keys()) {
      const entries = postings.get(token) ?? [];
      entries.push(index);
      postings.set(token, entries);
    }
  });
  const maxDocumentFrequency = Math.max(3, Math.min(25, Math.ceil(rightDocs.length * 0.1)));
  const pairs: Array<[number, number]> = [];
  leftDocs.forEach((doc, leftIndex) => {
    const counts = new Map<number, number>();
    for (const token of doc.vector.keys()) {
      const ids = postings.get(token) ?? [];
      if (ids.length > maxDocumentFrequency) continue;
      for (const rightIndex of ids) counts.set(rightIndex, (counts.get(rightIndex) ?? 0) + 1);
    }
    for (const [rightIndex] of [...counts].sort((a, b) => b[1] - a[1] || rightDocs[a[0]].id.localeCompare(rightDocs[b[0]].id)).slice(0, 100)) {
      pairs.push([leftIndex, rightIndex]);
    }
  });
  return pairs;
}

function matchFields(news: LexicalDocument, work: EditorialLibraryEntry) {
  const fields: RadarSubjectMatch['matchedFields'] = [];
  const newsTerms = new Set(news.vector.keys());
  if (radarTokens(work.title).some(token => newsTerms.has(token))) fields.push('title');
  if (work.subtitle && radarTokens(work.subtitle).some(token => newsTerms.has(token))) fields.push('subtitle');
  if (work.summary?.some(line => radarTokens(line).some(token => newsTerms.has(token)))) fields.push('summary');
  return fields;
}

function workDocument(work: EditorialLibraryEntry) {
  return document(work.id, {
    title: work.title,
    subtitle: work.subtitle ?? '',
    summary: work.summary?.join(' ') ?? '',
  }, { title: 2, subtitle: 1.5, summary: 1.5 });
}

function storyDocument(story: RadarStory) {
  return document(story.id, { title: story.title, summary: story.summary ?? '' }, { title: 2, summary: 1 });
}

function assessmentId(spaceId: string, storyId: string) { return sha256(`r2-assessment\0${spaceId}\0${storyId}`); }

function makeSignatureContext(space: EditorialSpace, stories: RadarStory[], works: EditorialLibraryEntry[], allWorkIds: string[]) {
  return {
    algorithmVersion: radarAlgorithmVersion,
    interests: sha256(JSON.stringify(space.interests.map(normalizeRadarText).sort())),
    corpus: sha256(JSON.stringify(stories.map(item => [item.id, item.title, item.summary ?? '']).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))),
    works: sha256(JSON.stringify(works.map(work => [work.id, work.title, work.subtitle ?? '', work.summary ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))),
    libraryIds: sha256(JSON.stringify([...allWorkIds].sort())),
  };
}

function inputSignature(context: ReturnType<typeof makeSignatureContext>, story: RadarStory) {
  return sha256(JSON.stringify({ ...context, story: { id: story.id, title: story.title, summary: story.summary ?? '' } }));
}

export interface RadarAnalysisSummary {
  runId: string;
  state: 'success';
  spaces: number;
  stories: number;
  evaluations: number;
  newEvaluations: number;
  updatedEvaluations: number;
  cachedEvaluations: number;
  highRelevance: number;
  mediumRelevance: number;
  lowRelevance: number;
  newsRelationships: number;
  subjectRelationships: number;
  skippedUnassociatedWorks: number;
  examples: Array<{ title: string; space: string; score: number; level: 'high' | 'medium' | 'low'; classification: string; matchedTerms: string[] }>;
}

export async function analyzeRadar(store: RadarStore, worksPath: string, now = () => new Date().toISOString()): Promise<RadarAnalysisSummary> {
  const initial = store.read();
  const spaces = initial.spaces.filter(space => space.active);
  const startedAt = now();
  const runId = randomUUID();
  const knownRun = {
    id: runId, startedAt, state: 'running' as const, algorithmVersion: radarAlgorithmVersion,
    spaces: spaces.length, stories: 0, evaluations: 0, newEvaluations: 0, updatedEvaluations: 0, cachedEvaluations: 0,
    highRelevance: 0, mediumRelevance: 0, lowRelevance: 0, newsRelationships: 0, subjectRelationships: 0, skippedUnassociatedWorks: 0,
  };
  await store.startAnalysisRun(knownRun);
  let works: EditorialLibraryEntry[];
  try { works = await readEditorialWorks(worksPath); }
  catch (error) {
    const code = (error as Error).message.includes('Não foi possível abrir') ? 'library_unavailable' : 'invalid_library';
    const endedAt = now();
    await store.finishAnalysisRun(runId, {
      state: 'failed', endedAt, spaces: spaces.length, stories: 0, evaluations: 0, newEvaluations: 0, updatedEvaluations: 0, cachedEvaluations: 0,
      highRelevance: 0, mediumRelevance: 0, lowRelevance: 0, newsRelationships: 0, subjectRelationships: 0, skippedUnassociatedWorks: 0,
      errorCode: code,
    }, []);
    throw error;
  }

  const currentByKey = new Map(initial.assessments.map(item => [`${item.spaceId}:${item.storyId}`, item]));
  let cachedEvaluations = 0;
  let newEvaluations = 0;
  let updatedEvaluations = 0;
  let highRelevance = 0;
  let mediumRelevance = 0;
  let lowRelevance = 0;
  let newsRelationships = 0;
  let subjectRelationships = 0;
  let totalStories = 0;
  let skippedUnassociatedWorks = 0;
  const outputs: RadarAssessment[] = [];
  const examples: RadarAnalysisSummary['examples'] = [];

  try {
    const storyById = new Map(initial.stories.map(story => [story.id, story]));
    const storyIdsBySpace = new Map(spaces.map(space => [space.id, new Set<string>()]));
    for (const link of initial.associations) storyIdsBySpace.get(link.spaceId)?.add(link.storyId);
    const storiesBySpace = new Map([...storyIdsBySpace].map(([spaceId, ids]) => [spaceId, [...ids]
      .map(id => storyById.get(id)).filter((story): story is RadarStory => Boolean(story)).sort((a, b) => a.id.localeCompare(b.id))]));
    for (const [spaceId, spaceStories] of storiesBySpace) {
      if (spaceStories.length > radarMaxEvaluationsPerSpace) throw Object.assign(new Error(`O espaço ${spaceId} excede o limite de notícias para análise.`), { code: 'limit' });
    }
    const requestedEvaluations = [...storiesBySpace.values()].reduce((total, items) => total + items.length, 0);
    if (requestedEvaluations > radarMaxAssessments) throw Object.assign(new Error('O total de avaliações excede o limite do Radar.'), { code: 'limit' });
    const workById = new Map(works.map(work => [work.id, work]));
    const activeSpaceIds = new Set(spaces.map(space => space.id));
    const workIdsBySpace = new Map(spaces.map(space => [space.id, new Set<string>()]));
    for (const link of initial.workSpaceAssociations) workIdsBySpace.get(link.spaceId)?.add(link.workId);
    const associatedKnownIds = new Set(initial.workSpaceAssociations.filter(link => activeSpaceIds.has(link.spaceId) && workById.has(link.workId)).map(link => link.workId));
    skippedUnassociatedWorks = works.filter(work => !associatedKnownIds.has(work.id)).length;

    for (const space of spaces) {
      const stories = storiesBySpace.get(space.id) ?? [];
      totalStories += stories.length;
      const workIds = workIdsBySpace.get(space.id) ?? new Set<string>();
      const spaceWorks = works.filter(work => workIds.has(work.id)).sort((a, b) => a.id.localeCompare(b.id));
      const hasUnassignedLibrary = works.some(work => !workIds.has(work.id));
      const signatureContext = makeSignatureContext(space, stories, spaceWorks, works.map(work => work.id));
      const newsDocs = stories.map(storyDocument);
      const relevanceByStory = new Map(stories.map(story => [story.id, interestMatches(space, story.title, story.summary ?? '')]));
      const storyVectors = idfVectors(newsDocs);
      const similarityByStory = new Map<string, RadarSharedTermLink[]>();
      const pairs = candidatePairs(newsDocs);
      for (const [leftIndex, rightIndex] of pairs) {
        const left = newsDocs[leftIndex];
        const right = newsDocs[rightIndex];
        const compared = cosine(storyVectors.get(left.id)!, storyVectors.get(right.id)!);
        const score = Math.round(compared.score * 100);
        if (score < 50) continue;
        retainTopLink(similarityByStory, left.id, { id: right.id, score, sharedTerms: compared.sharedTerms }, radarMaxSimilarStories);
        retainTopLink(similarityByStory, right.id, { id: left.id, score, sharedTerms: compared.sharedTerms }, radarMaxSimilarStories);
      }

      const eligibleNewsDocs = newsDocs.filter(doc => relevanceByStory.get(doc.id)!.level !== 'low');
      const workDocs = spaceWorks.map(workDocument);
      const combinedDocs = [...eligibleNewsDocs, ...workDocs];
      const combinedVectors = idfVectors(combinedDocs);
      const workByWorkId = new Map(spaceWorks.map(work => [work.id, work]));
      const subjectMatchesByStory = new Map<string, RadarSubjectMatch[]>();
      for (const [newsIndex, workIndex] of crossCandidatePairs(eligibleNewsDocs, workDocs)) {
        const newsDoc = eligibleNewsDocs[newsIndex];
        const subjectDoc = workDocs[workIndex];
        if (!workByWorkId.has(subjectDoc.id)) continue;
        const compared = cosine(combinedVectors.get(newsDoc.id)!, combinedVectors.get(subjectDoc.id)!);
        const score = Math.round(compared.score * 100);
        if (score < 35) continue;
        const work = workByWorkId.get(subjectDoc.id)!;
        const matchedFields = matchFields(newsDoc, work);
        if (!matchedFields.length) continue;
        retainTopLink(subjectMatchesByStory, newsDoc.id, {
          id: work.id, score, sharedTerms: compared.sharedTerms, matchedFields, relation: score >= 65 ? 'possible_update' : 'related',
        }, radarMaxSubjectMatches);
      }

      for (const story of stories) {
        const relevance = relevanceByStory.get(story.id)!;
        const similarStories = (similarityByStory.get(story.id) ?? []).slice(0, radarMaxSimilarStories);
        const subjectMatches = relevance.level === 'low' ? [] : (subjectMatchesByStory.get(story.id) ?? []).slice(0, radarMaxSubjectMatches);
        const classification = relevance.level === 'low' ? 'low_relevance' as const
          : subjectMatches.length ? 'related_existing' as const
          : hasUnassignedLibrary ? 'library_unassigned' as const
          : 'possible_new_angle' as const;
        const signature = inputSignature(signatureContext, story);
        const id = assessmentId(space.id, story.id);
        const existing = currentByKey.get(`${space.id}:${story.id}`);
        if (existing?.inputSignature === signature && existing.algorithmVersion === radarAlgorithmVersion) {
          cachedEvaluations++;
          if (existing.relevanceLevel === 'high') highRelevance++;
          else if (existing.relevanceLevel === 'medium') mediumRelevance++;
          else lowRelevance++;
          newsRelationships += existing.similarStories.length;
          subjectRelationships += existing.subjectMatches.length;
          continue;
        }
        if (existing) updatedEvaluations++; else newEvaluations++;
        const assessment: RadarAssessment = {
          id, storyId: story.id, spaceId: space.id, runId, algorithmVersion: radarAlgorithmVersion, evaluatedAt: now(), inputSignature: signature,
          relevanceScore: relevance.score, relevanceLevel: relevance.level, classification, interestMatches: relevance.matches,
          similarStories, subjectMatches,
        };
        outputs.push(assessment);
        if (relevance.level === 'high') highRelevance++; else if (relevance.level === 'medium') mediumRelevance++; else lowRelevance++;
        newsRelationships += similarStories.length;
        subjectRelationships += subjectMatches.length;
        if (examples.length < 12 && relevance.score > 0) examples.push({ title: story.title, space: space.name, score: relevance.score, level: relevance.level, classification, matchedTerms: [...new Set(relevance.matches.flatMap(match => match.matchedTerms))].slice(0, 8) });
      }
    }
    const endedAt = now();
    const evaluations = cachedEvaluations + outputs.length;
    const completed = {
      endedAt, state: 'success' as const, spaces: spaces.length, stories: totalStories, evaluations, newEvaluations, updatedEvaluations, cachedEvaluations,
      highRelevance, mediumRelevance, lowRelevance, newsRelationships, subjectRelationships, skippedUnassociatedWorks,
    };
    await store.finishAnalysisRun(runId, completed, outputs);
    return { runId, state: 'success', spaces: spaces.length, stories: totalStories, evaluations, newEvaluations, updatedEvaluations, cachedEvaluations, highRelevance, mediumRelevance, lowRelevance, newsRelationships, subjectRelationships, skippedUnassociatedWorks, examples };
  } catch (error) {
    const endedAt = now();
    const failureCode = (error as { code?: string })?.code === 'limit' ? 'limit' as const : 'storage' as const;
    await store.finishAnalysisRun(runId, {
      endedAt, state: 'failed', spaces: spaces.length, stories: totalStories, evaluations: 0, newEvaluations: 0, updatedEvaluations: 0, cachedEvaluations: 0,
      highRelevance: 0, mediumRelevance: 0, lowRelevance: 0, newsRelationships: 0, subjectRelationships: 0, skippedUnassociatedWorks, errorCode: failureCode,
    }, []);
    throw error;
  }
}
