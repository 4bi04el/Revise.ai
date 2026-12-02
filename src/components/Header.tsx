import { Monitor, Moon, Sun, Feather } from 'lucide-react';
import type { Theme } from '../lib/theme';

export type Area = 'new' | 'works' | 'import' | 'radar';
interface HeaderProps {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  area: Area;
  onNavigate: (area: Area) => void;
}

export function Header({ theme, setTheme, area, onNavigate }: HeaderProps) {
  return <header className="site-header"><div className="header-inner">
    <button className="brand" onClick={() => onNavigate('new')} aria-label="Revise.ai — início"><Feather size={24} strokeWidth={1.4}/><span>Revise<span className="brand-dot">.ai</span></span></button>
    <nav aria-label="Navegação principal">
      <button onClick={() => onNavigate('new')} className="nav-link" aria-current={area === 'new' ? 'page' : undefined}>Nova escrita</button>
      <button onClick={() => onNavigate('works')} className="nav-link" aria-current={area === 'works' ? 'page' : undefined}>Seus trabalhos</button>
      <button onClick={() => onNavigate('import')} className="nav-link" aria-current={area === 'import' ? 'page' : undefined}>Importar lote</button>
      <button onClick={() => onNavigate('radar')} className="nav-link" aria-current={area === 'radar' ? 'page' : undefined}>Radar editorial</button>
    </nav>
    <div className="theme-switch" role="group" aria-label="Tema">{([{ value: 'light', label: 'Claro', Icon: Sun }, { value: 'dark', label: 'Escuro', Icon: Moon }, { value: 'system', label: 'Automático', Icon: Monitor }] as const).map(({ value, label, Icon }) => <button key={value} aria-label={`Tema ${label}`} aria-pressed={theme === value} title={label} onClick={() => setTheme(value)}><Icon size={16}/></button>)}</div>
  </div></header>;
}
