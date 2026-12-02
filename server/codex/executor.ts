import {type SocialInput,type SocialResult} from '../../shared/radar-social.js';
import type { Pitch, VideoScript } from '../../shared/radar-content.js';
import type { ArticleVersion, WritingSettings } from '../../shared/contracts.js';
import { criticalSections, parseCriticalOutput, type ComparisonInput } from '../../shared/critical.js';
import type { RevisionInput, RevisionResult } from '../../shared/revision.js';
import type { InstagramDraft, InstagramInput } from '../../shared/instagram.js';

export type Article = Pick<ArticleVersion, 'title' | 'markdown'>;
export interface Executor {
  mode: 'codex' | 'simulated';
  radarSocial?(input:SocialInput,signal:AbortSignal):Promise<SocialResult>;
  radarAnalyze?(input: unknown, signal: AbortSignal): Promise<Pitch[]>;
  radarVideo?(input: unknown, signal: AbortSignal): Promise<VideoScript>;
  generate(settings: WritingSettings, signal: AbortSignal): Promise<Article>;
  compare?(input: ComparisonInput, signal: AbortSignal): Promise<string>;
  revise?(input: RevisionInput, signal: AbortSignal): Promise<RevisionResult>;
  caption?(input: InstagramInput, signal: AbortSignal): Promise<InstagramDraft>;
}

export class GenerationError extends Error {
  constructor(public readonly code: 'auth' | 'quota' | 'network' | 'process' | 'incomplete' | 'timeout' | 'limit' | 'cancelled' | 'sandbox') {
    const messages = {
      auth: 'Codex não autenticado ou sessão expirada. Verifique o login pelo terminal normal.',
      quota: 'O Codex indicou limite de uso. Aguarde a disponibilidade da franquia e confirme a retomada manualmente.',
      network: 'Falha de conexão com o Codex. Confira a rede antes de confirmar uma nova tentativa.',
      process: 'Falha ao executar o Codex. Confira a instalação, a franquia e as restrições do ambiente.',
      incomplete: 'O Codex não entregou uma resposta completa e válida.',
      timeout: 'A execução excedeu o limite de duração e foi encerrada.',
      limit: 'A execução excedeu o limite de entrada ou saída e foi encerrada.',
      cancelled: 'Processamento cancelado.',
      sandbox: 'Geração real indisponível dentro do agente de desenvolvimento. Execute o servidor pelo terminal normal do sistema, sem contornar o sandbox.',
    };
    super(messages[code]);
  }
}

export class SimulatedExecutor implements Executor {
  readonly mode = 'simulated' as const;
  constructor(private readonly delay = 300) {}
  private async pause(signal: AbortSignal) {
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(new GenerationError('cancelled')); };
      const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, this.delay);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  }
  async radarSocial(input:SocialInput,signal:AbortSignal):Promise<SocialResult>{await this.pause(signal);return {fields:input.kind==='instagram'?{legenda_instagram:`SIMULAÇÃO — ${input.story.title}. Confira a fonte original antes de publicar.`}:input.flow==='noticia_geral'?{titulo_feed:input.story.title,titulo_story:input.story.title}:{titulo_feed:input.story.title,titulo_story:input.story.title,subtitulo_feed:input.story.summary??'',subtitulo_story:input.story.summary??''},warnings:['Simulação sem IA; conferir fatos.']};}
  async radarAnalyze(input: unknown, signal: AbortSignal): Promise<Pitch[]> {
    await this.pause(signal); const data = input as {stories:{id:string;url:string;title:string}[]};
    return [{title:data.stories[0].title,subtitle:'Pauta simulada para validação local',summary:['Primeira frase simulada.','Segunda frase simulada.','Terceira frase simulada.'],angle:'Simulação editorial, sem verificação real.',relevance:'Exemplo simulado.',storyIds:data.stories.map(s=>s.id),urls:data.stories.map(s=>s.url),workIds:[],verification:['Conferir fontes completas antes de publicar.'],format:'Ambos',disposition:'produce',reason:'Exemplo de teste.'}];
  }
  async radarVideo(input: unknown, signal: AbortSignal): Promise<VideoScript> {
    await this.pause(signal); const data=input as {pitch:Pitch};
    return {title:data.pitch.title,hook:'Uma pauta para entender.',context:'Contexto simulado.',development:'Desenvolvimento simulado.',closing:'Confira as fontes.',cta:'Salve para consultar depois.',narration:Array(22).fill('Este roteiro é apenas simulado.').join(' '),screenText:[],visuals:[],urls:data.pitch.urls,verification:data.pitch.verification};
  }
  async generate(settings: WritingSettings, signal: AbortSignal): Promise<Article> {
    await this.pause(signal);
    return { title: settings.subject, markdown: '## Exemplo simulado\n\nEste conteúdo serve para testar o fluxo local de escrita. Nenhum modelo foi chamado e nenhuma franquia foi consumida.' };
  }
  async compare(_input: ComparisonInput, signal: AbortSignal): Promise<string> {
    await this.pause(signal);
    return parseCriticalOutput(Object.fromEntries(criticalSections.map(([key]) => [key, 'Simulação de relatório para testar a interface e a persistência. Não houve avaliação real dos artigos, chamada ao modelo ou verificação externa.'])));
  }
  async revise(input: RevisionInput, signal: AbortSignal): Promise<RevisionResult> {
    await this.pause(signal);
    return { article: { id: 'c', label: 'Revisada', title: input.settings.subject, markdown: '## Versão revisada simulada\n\nEste artigo é apenas um exemplo para testar o fluxo local de revisão. Não houve redação ou verificação por IA.' }, editorialRecord: { changes: ['Documento simulado criado para testar o fluxo, sem revisão editorial real.'], fromA: [], fromB: [], appliedRecommendations: [], rejectedRecommendations: [], factCheckPending: ['O conteúdo simulado não representa análise factual dos textos originais.'] } };
  }
  async caption(_input: InstagramInput, signal: AbortSignal): Promise<InstagramDraft> {
    await this.pause(signal);
    return { paragraphs: [
      'Esta legenda simulada permite conferir o fluxo de divulgação da Versão C.',
      'O texto é um exemplo para testar a visualização, a cópia e a exportação da legenda.',
    ] };
  }
}
