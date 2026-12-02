import type { WritingSettings } from './contracts.js';

export const instagramCallToAction = 'Leia o artigo completo no blog. Link na bio.';
export const instagramMaxCharacters = 2200;
export const instagramMaxParagraphLength = 1000;

export interface InstagramInput {
  settings: WritingSettings;
  article: { title: string; subtitle: string | null; markdown: string };
}

export interface InstagramDraft { paragraphs: string[] }

type InstagramMetadata = {
  workId: string;
  createdAt: string;
  updatedAt: string;
  promptVersion: string;
  mode: 'codex' | 'simulated';
};

export type InstagramTask = InstagramMetadata & (
  | { state: 'queued' | 'processing' }
  | { state: 'success'; content: string }
  | { state: 'error' | 'cancelled'; error: string }
);

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Legenda inválida.');
  return value as Record<string, unknown>;
}

export function parseInstagramDraft(value: unknown): InstagramDraft {
  const draft = record(value);
  if (Object.keys(draft).length !== 1 || !Array.isArray(draft.paragraphs) || draft.paragraphs.length < 2 || draft.paragraphs.length > 3) throw new Error('A legenda precisa de dois ou três parágrafos.');
  const paragraphs = draft.paragraphs.map(value => {
    if (typeof value !== 'string' || value.length > instagramMaxParagraphLength) throw new Error('Parágrafo de legenda inválido.');
    const paragraph = value.trim();
    if (!paragraph || /[\p{Cc}\u2028\u2029]|\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3|#[\p{L}\p{N}_]/u.test(paragraph)
        || paragraph.toLowerCase().replace(/\s+/g, ' ').includes(instagramCallToAction.toLowerCase())) throw new Error('Parágrafo de legenda inválido.');
    return paragraph;
  });
  return { paragraphs };
}

export function formatInstagramCaption(value: unknown) {
  const { paragraphs } = parseInstagramDraft(value);
  const content = [...paragraphs, instagramCallToAction].join('\n\n');
  if (Array.from(content).length > instagramMaxCharacters) throw new Error('Legenda longa demais.');
  return content;
}

export function parseInstagramTask(value: unknown, workId: string): InstagramTask {
  const task = record(value);
  const { state, createdAt, updatedAt, promptVersion, mode, content, error } = task;
  if (task.workId !== workId || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))
      || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)) || typeof promptVersion !== 'string'
      || !promptVersion || promptVersion.length > 60 || (mode !== 'codex' && mode !== 'simulated')) throw new Error('Estado de legenda inválido.');
  const metadata = { workId, createdAt, updatedAt, promptVersion, mode } satisfies InstagramMetadata;
  if (state === 'success' && error === undefined && typeof content === 'string' && content.length <= instagramMaxCharacters * 2) {
    const paragraphs = content.split('\n\n');
    if (paragraphs.pop() === instagramCallToAction && formatInstagramCaption({ paragraphs }) === content) return { ...metadata, state, content };
  }
  if (content === undefined) {
    if ((state === 'queued' || state === 'processing') && error === undefined) return { ...metadata, state };
    if ((state === 'error' || state === 'cancelled') && typeof error === 'string' && error.trim() && error.length <= 1000) return { ...metadata, state, error };
  }
  throw new Error('Estado de legenda inválido.');
}
