export const blogPresets = {
  short: { label: 'Curto', minWords: 500, maxWords: 800 },
  standard: { label: 'Padrão', minWords: 900, maxWords: 1400 },
  in_depth: { label: 'Aprofundado', minWords: 1500, maxWords: 2200 },
} as const;

export type BlogPreset = keyof typeof blogPresets;
const editorialVersion = 'blog-v1';

export interface EditorialSettings {
  format: 'blog';
  preset: BlogPreset;
  minWords: number;
  maxWords: number;
  version: typeof editorialVersion;
}

export function blogSettings(preset: BlogPreset = 'standard'): EditorialSettings {
  const { minWords, maxWords } = blogPresets[preset];
  return { format: 'blog', preset, minWords, maxWords, version: editorialVersion };
}

export function parseEditorialSettings(value: unknown): EditorialSettings {
  const invalid = 'Formato ou extensão do texto inválidos.';
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(invalid);
  const data = value as Record<string, unknown>;
  if (typeof data.preset !== 'string' || !Object.hasOwn(blogPresets, data.preset)) throw new Error(invalid);
  const expected = blogSettings(data.preset as BlogPreset);
  const keys = Object.keys(expected) as (keyof EditorialSettings)[];
  if (Object.keys(data).length !== keys.length || keys.some(key => !Object.hasOwn(data, key) || data[key] !== expected[key])) throw new Error(invalid);
  return expected;
}

const numberFormat = new Intl.NumberFormat('pt-BR', { useGrouping: true });

export function formatWordCount(words: number) {
  return numberFormat.format(words);
}

export function wordRange({ minWords, maxWords }: Pick<EditorialSettings, 'minWords' | 'maxWords'>) {
  return `${formatWordCount(minWords)} a ${formatWordCount(maxWords)} palavras`;
}

export function blogLabel({ preset }: EditorialSettings) {
  return `Blog · ${blogPresets[preset].label}`;
}
