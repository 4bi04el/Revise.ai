import { fromMarkdown } from 'mdast-util-from-markdown';

interface MarkdownNode {
  type: string;
  value?: string;
  children?: readonly MarkdownNode[];
}

const segmenter = new Intl.Segmenter('pt-BR', { granularity: 'word' });
const bibliographyHeading = /^(?:referencias(?: bibliograficas)?|bibliografia|fontes(?: consultadas)?)(?:\s*[:.])?$/;
const frontMatter = /^\uFEFF?---[ \t]*\r?\n(?=[\w-]+:[ \t]*\S)[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;

function visibleText(node: MarkdownNode): string {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? '';
  if (!node.children) return '';
  const inline = ['heading', 'paragraph', 'emphasis', 'strong', 'link', 'linkReference'].includes(node.type);
  return node.children.map(visibleText).join(inline ? '' : '\n');
}

function count(text: string) {
  const prose = text.replace(/(?:https?:\/\/|www\.|mailto:)[^\s<>]+/gi, ' ');
  let words = 0;
  for (const part of segmenter.segment(prose)) if (part.isWordLike) words++;
  return words;
}

export function countArticleWords({ title, markdown }: { title: string; markdown: string }) {
  const metadata = frontMatter.exec(markdown);
  const body = metadata?.index === 0 ? markdown.slice(metadata[0].length) : markdown;
  let bibliographyDepth: number | undefined;
  let words = count(title);
  for (const node of fromMarkdown(body).children) {
    const text = visibleText(node);
    if (node.type === 'heading') {
      const normalized = text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
      if (bibliographyDepth !== undefined && node.depth <= bibliographyDepth) bibliographyDepth = undefined;
      if (bibliographyDepth === undefined && bibliographyHeading.test(normalized)) bibliographyDepth = node.depth;
    }
    if (bibliographyDepth === undefined) words += count(text);
  }
  return words;
}
