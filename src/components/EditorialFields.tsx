import { tones, formalities, settingsLimits } from '../../shared/contracts';
import type { BatchSettings } from '../../shared/batch';
import { blogPresets, blogSettings, wordRange, type BlogPreset } from '../../shared/editorial';

export function EditorialFields({ settings, onChange, prefix = '', toneError }: {
  settings: BatchSettings;
  onChange: (patch: Partial<BatchSettings>) => void;
  prefix?: string;
  toneError?: string;
}) {
  return <>
    <div className="form-grid">
      <div><label htmlFor={prefix + 'format'}>Formato</label><select id={prefix + 'format'} defaultValue={settings.editorial.format}><option value="blog">Blog</option></select></div>
      <div>
        <label htmlFor={prefix + 'length'}>Extensão do texto</label>
        <select id={prefix + 'length'} value={settings.editorial.preset} aria-describedby={prefix + 'length-range'} onChange={event => onChange({ editorial: blogSettings(event.target.value as BlogPreset) })}>
          {Object.entries(blogPresets).map(([preset, { label }]) => <option key={preset} value={preset}>{label}</option>)}
        </select>
        <small id={prefix + 'length-range'} className="word-range" aria-live="polite">{wordRange(settings.editorial)}</small>
      </div>
      <div>
        <label htmlFor={prefix + 'tone'}>Tom de voz</label>
        <select id={prefix + 'tone'} value={settings.tone} onChange={event => onChange({ tone: event.target.value as BatchSettings['tone'] })}>
          {tones.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={prefix + 'formality'}>Formalidade</label>
        <select id={prefix + 'formality'} value={settings.formality} onChange={event => onChange({ formality: event.target.value as BatchSettings['formality'] })}>
          {formalities.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
    </div>
    {settings.tone === 'Personalizado' && <div className="custom-tone">
      <label htmlFor={prefix + 'customTone'}>Seu tom de voz <span className="required">*</span></label>
      <input id={prefix + 'customTone'} value={settings.customTone} maxLength={settingsLimits.customTone} onChange={event => onChange({ customTone: event.target.value })} aria-invalid={!!toneError} aria-describedby={toneError ? prefix + 'tone-error' : undefined}/>
      {toneError && <p role="alert" id={prefix + 'tone-error'} className="field-error">{toneError}</p>}
    </div>}
    <label htmlFor={prefix + 'audience'}>Para quem você escreve? <span className="optional">opcional</span></label>
    <input id={prefix + 'audience'} placeholder="Ex.: leitores curiosos, estudantes, profissionais da área" value={settings.audience} maxLength={settingsLimits.audience} onChange={event => onChange({ audience: event.target.value })}/>
  </>;
}
