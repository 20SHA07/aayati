'use client';

import type { ReactNode } from 'react';
import { ArrowLeft, Check, ChevronRight, X } from 'lucide-react';

export function BrandMark() {
  return <span className="brand-glyph" aria-label="Hifz"><i /><i /></span>;
}

export function SubpageHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <header className="subpage-header">
      <button className="circled-control" type="button" onClick={onBack} aria-label="Go back"><ArrowLeft size={19} /></button>
      <h1>{title}</h1>
      <span className="subpage-right">{right}</span>
    </header>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="section-title-row">
      <h2>{title}</h2>
      {action ? <button type="button" onClick={onAction}>{action}</button> : null}
    </div>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button className={`switch ${value ? 'on' : ''}`} type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)}>
      <i />
    </button>
  );
}

export function SettingRow({ icon, title, detail, onClick, danger = false }: { icon?: ReactNode; title: string; detail?: string; onClick?: () => void; danger?: boolean }) {
  return (
    <button className={`setting-row ${danger ? 'danger' : ''}`} type="button" onClick={onClick}>
      {icon ? <span className="setting-row-icon">{icon}</span> : null}
      <span className="setting-row-copy"><b>{title}</b>{detail ? <small>{detail}</small> : null}</span>
      <ChevronRight size={17} />
    </button>
  );
}

export function ToggleSettingRow({ title, description, value, onChange }: { title: string; description?: string; value: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className="toggle-setting-row">
      <span><b>{title}</b>{description ? <small>{description}</small> : null}</span>
      <Toggle value={value} onChange={onChange} label={title} />
    </div>
  );
}

export function RadioRow({ title, subtitle, selected, onClick }: { title: string; subtitle?: string; selected: boolean; onClick: () => void }) {
  return (
    <button className={`radio-row ${selected ? 'selected' : ''}`} type="button" role="radio" aria-checked={selected} onClick={onClick}>
      <span><b>{title}</b>{subtitle ? <small>{subtitle}</small> : null}</span>
      <i>{selected ? <Check size={13} /> : null}</i>
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: T[]; onChange: (next: T) => void }) {
  return (
    <div className="segmented-control">
      {options.map((option) => <button className={value === option ? 'active' : ''} type="button" key={option} onClick={() => onChange(option)}>{option}</button>)}
    </div>
  );
}

export function Toast({ children }: { children: ReactNode }) {
  return <div className="app-toast" role="status"><Check size={14} />{children}</div>;
}

export function Sheet({ children, onClose, className = '' }: { children: ReactNode; onClose: () => void; className?: string }) {
  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={`bottom-sheet ${className}`} role="dialog" aria-modal="true">
        <span className="sheet-grabber" />
        <button className="sheet-close" type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        {children}
      </section>
    </div>
  );
}
