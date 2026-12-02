import { useMemo, useState } from 'react';
import { Check, Code2, Copy, Download, BookOpen } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import type { ArticleVersion } from '../../shared/contracts';
import { formatWordCount, wordRange, type EditorialSettings } from '../../shared/editorial';
import type { RevisedArticle } from '../../shared/revision';
import { countArticleWords } from '../../shared/word-count';
import { exportMarkdown } from '../lib/export';
export function ArticlePanel({ version, hidden, demo = true, tabbed = false, editorial }: { version: ArticleVersion | RevisedArticle; hidden: boolean; demo?: boolean; tabbed?: boolean; editorial?: EditorialSettings }) {
  const [source, setSource] = useState(false);
  const [feedback, setFeedback] = useState('');
  const { title, markdown } = version;
  const content = `# ${title}\n\n${markdown}`;
  const words = useMemo(() => countArticleWords({ title, markdown }), [title, markdown]);
  const outsideRange = editorial && (words < editorial.minWords || words > editorial.maxWords);
  return <section id={`panel-${version.id}`} role={tabbed ? 'tabpanel' : undefined} aria-labelledby={tabbed ? `tab-${version.id}` : `version-label-${version.id}`} hidden={tabbed && hidden} className={`article-panel ${hidden ? 'mobile-hidden' : ''}`}>
    <div className="article-toolbar"><span id={`version-label-${version.id}`} className="version-label">VERSÃO {version.id.toUpperCase()} <span>· {version.label}</span></span><div className="article-actions"><button title={source ? 'Ler artigo' : 'Ver Markdown original'} aria-label={`${source ? 'Ler artigo' : 'Ver Markdown original'} — versão ${version.id.toUpperCase()}`} aria-pressed={source} onClick={() => setSource(!source)}>{source ? <BookOpen size={17}/> : <Code2 size={17}/>}</button><button title="Copiar conteúdo" aria-label={`Copiar versão ${version.id.toUpperCase()}`} onClick={async () => { try { await navigator.clipboard.writeText(content); setFeedback('Conteúdo copiado.'); } catch { setFeedback('Não foi possível copiar. Use o Markdown original para selecionar o texto.'); } }}>{feedback === 'Conteúdo copiado.' ? <Check size={17}/> : <Copy size={17}/>}</button><button title="Exportar .md" aria-label={`Exportar versão ${version.id.toUpperCase()} em Markdown`} onClick={() => { try { exportMarkdown(content, version.id, demo); setFeedback('Arquivo Markdown exportado.'); } catch { setFeedback('Não foi possível exportar o arquivo. Tente novamente.'); } }}><Download size={17}/></button></div></div>
    <div className="article-word-count">
      <span>{formatWordCount(words)} {words === 1 ? 'palavra' : 'palavras'}</span>
      {editorial && <span>Faixa solicitada · {wordRange(editorial)}</span>}
      {outsideRange && <span className="word-count-notice">Fora da faixa solicitada</span>}
    </div>
    <div className="article-feedback" role="status">{feedback}</div><div className="article-content">{source ? <pre aria-label="Markdown original">{content}</pre> : <><h2>{title}</h2><ReactMarkdown rehypePlugins={[rehypeSanitize]} components={version.id === 'c' ? { img: () => null } : undefined}>{markdown}</ReactMarkdown></>}</div>
  </section>;
}
