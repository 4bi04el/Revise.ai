import { WritingForm } from '../components/WritingForm';
import type { WritingSettings } from '../../shared/contracts';

export function Home({ onSubmit, busy = false, mode = 'simulated' }: { onSubmit: (settings: WritingSettings) => void; busy?: boolean; mode?: 'simulated' | 'codex' }) {
  return <section className="home-container" aria-label="Nova escrita">
    <h1 className="greeting">Bem-vindo ao Revise.ai.</h1>
    <WritingForm onSubmit={onSubmit} busy={busy} mode={mode}/>
  </section>;
}
