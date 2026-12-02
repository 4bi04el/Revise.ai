import { useState } from 'react';
import { ArrowUpRight, SlidersHorizontal } from 'lucide-react';
import { validateSettings, type WritingSettings } from '../../shared/contracts';
import { initialBatchSettings, type BatchSettings } from '../../shared/batch';
import { EditorialFields } from './EditorialFields';
export function WritingForm({ onSubmit, busy = false, mode = 'simulated' }: { onSubmit: (settings: WritingSettings) => void; busy?: boolean; mode?: 'simulated' | 'codex' }) {
  const [settings, setSettings] = useState<BatchSettings & { subject: string }>({ ...initialBatchSettings, subject: '' });
  const [errors, setErrors] = useState<ReturnType<typeof validateSettings>>({});
  return <form className="writing-form" noValidate onSubmit={event => { event.preventDefault(); const next = validateSettings(settings); setErrors(next); if (!Object.keys(next).length) onSubmit({ ...settings, subject: settings.subject.trim() }); else document.getElementById(next.subject ? 'subject' : 'customTone')?.focus(); }}>
    <div className="section-heading"><span className="eyebrow"><span className="small-line"/> NOVA ESCRITA</span><span className="language">Português · Brasil</span></div>
    <div className="writing-fields"><div className="writing-brief">
    <label htmlFor="subject">Sobre o que vamos escrever? <span className="required">*</span></label>
    <input id="subject" placeholder="Uma ideia, uma pergunta ou um título…" value={settings.subject} maxLength={200} aria-required="true" aria-invalid={!!errors.subject} aria-describedby={errors.subject ? 'subject-error' : undefined} onChange={e => setSettings(current => ({ ...current, subject: e.target.value }))}/>
    {errors.subject && <p role="alert" id="subject-error" className="field-error">{errors.subject}</p>}
    <label htmlFor="context">Contexto e instruções <span className="optional">opcional</span></label>
    <textarea id="context" placeholder="O que não pode faltar? Compartilhe referências, caminhos ou pontos de atenção." rows={3} maxLength={10000} value={settings.context} onChange={e => setSettings(current => ({ ...current, context: e.target.value }))}/>
    </div><div className="writing-options">
    <div className="preferences-title"><SlidersHorizontal size={15}/><span>Encontre a voz do texto</span></div>
    <EditorialFields settings={settings} onChange={patch => setSettings(current => ({ ...current, ...patch }))} toneError={errors.customTone}/>
    </div></div>
    <div className="form-footer"><p><span className="status-dot"/> {mode === 'codex' ? 'Codex CLI · conta ChatGPT' : 'Modo simulado'}<span className="demo-description">{mode === 'codex' ? 'Duas execuções independentes; utiliza a franquia da sua conta.' : 'Teste local, sem chamadas de IA ou consumo de franquia.'}</span></p><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Aguarde…' : 'Gerar duas versões'} <ArrowUpRight size={19}/></button></div>
  </form>;
}
