export function parseArticle(value: unknown): { title: string; markdown: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Resposta incompleta.');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).sort().join(',') !== 'markdown,title' || typeof data.title !== 'string' || !data.title.trim() || data.title.length > 200 || typeof data.markdown !== 'string' || data.markdown.trim().length < 40 || data.markdown.length > 60000) throw new Error('Resposta incompleta ou inválida.');
  return { title: data.title.trim(), markdown: data.markdown.trim() };
}
