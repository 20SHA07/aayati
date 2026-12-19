'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronRight, X } from 'lucide-react';

export function BrandMark() {
  return <span className="brand-glyph" aria-label="Aayati"><svg viewBox="22 8 106 84" aria-hidden="true">
    <g fill="currentColor"><rect x="31" y="38" width="10" height="26" rx="5" /><rect x="45" y="22" width="10" height="54" rx="5" /><rect x="59" y="30" width="10" height="40" rx="5" /><rect x="73" y="14" width="10" height="68" rx="5" /><rect x="87" y="28" width="10" height="44" rx="5" /><rect x="101" y="38" width="10" height="26" rx="5" /></g>
    <g fill="var(--bg)"><circle cx="48" cy="34" r="1.8" /><circle cx="52" cy="34" r="1.8" /><circle cx="76" cy="26" r="1.8" /><circle cx="80" cy="26" r="1.8" /><circle cx="104" cy="48" r="1.8" /><circle cx="108" cy="48" r="1.8" /></g>
    <g fill="var(--gold)"><circle cx="24" cy="51" r="4" /><circle cx="126" cy="51" r="4" /></g>
  </svg></span>;
}

export function SubpageHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = headerRef.current;
    const scroller = header?.parentElement?.querySelector<HTMLElement>('.subpage-scroll')
      ?? header?.closest('.route-viewport');
    if (!header || !scroller) return;
    const onScroll = () => header.classList.toggle('is-scrolled', scroller.scrollTop > 0);
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <header ref={headerRef} className="subpage-header">
      <button className="icon-btn" type="button" onClick={onBack} aria-label="Go back"><ArrowLeft size={19} /></button>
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
    <div className="segmented-control" role="group" aria-label="View options">
      {options.map((option) => <button className={value === option ? 'active' : ''} aria-pressed={value === option} type="button" key={option} onClick={() => onChange(option)}>{option}</button>)}
    </div>
  );
}

export function GoalRing({ percent }: { percent: number }) {
  const radius = 12.5;
  const circumference = 2 * Math.PI * radius;
  return <svg className="goal-ring" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle className="goal-ring-track" cx="14" cy="14" r={radius} /><circle className="goal-ring-arc" cx="14" cy="14" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.min(100, Math.max(0, percent)) / 100)} /></svg>;
}

export function Toast({ children, leaving = false }: { children: ReactNode; leaving?: boolean }) {
  return <div className={`app-toast ${leaving ? 'leaving' : ''}`} role="status"><Check size={14} />{children}</div>;
}

export function Sheet({ children, onClose, className = '' }: { children: ReactNode; onClose: () => void; className?: string }) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const titleId = useId();
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestClose = () => {
    if (closeTimer.current) return;
    setClosing(true);
    // Fallback if the exit animation does not run (e.g. reduced motion edge cases).
    closeTimer.current = setTimeout(() => closeRef.current(), 260);
  };
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const heading = dialog.querySelector('h1, h2');
    if (heading) { heading.id ||= titleId; dialog.setAttribute('aria-labelledby', heading.id); }
    const viewport = dialog.closest('.app-root')?.querySelector<HTMLElement>('.route-viewport:not([hidden])');
    const previousOverflow = viewport?.style.overflow;
    if (viewport) viewport.style.overflow = 'hidden';
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]')).filter((element) => element.getClientRects().length > 0);
    dialog.focus();
    function onKeyDown(event: KeyboardEvent) {
      const visibleDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter((element) => element.getClientRects().length > 0);
      if (visibleDialogs.at(-1) !== dialog) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setClosing(true); if (!closeTimer.current) closeTimer.current = setTimeout(() => closeRef.current(), 260); }
      if (event.key === 'Tab') {
        const elements = focusable();
        const first = elements[0]; const last = elements.at(-1);
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { event.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); if (viewport) viewport.style.overflow = previousOverflow || ''; if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); };
  }, [titleId]);
  return (
    <div className={`sheet-backdrop ${closing ? 'closing' : ''}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className={`bottom-sheet ${className}`} role="dialog" aria-modal="true" aria-label="Details" onAnimationEnd={(event) => { if (closing && event.target === dialogRef.current) { if (closeTimer.current) clearTimeout(closeTimer.current); closeRef.current(); } }}>
        <span className="sheet-grabber" />
        <button className="sheet-close" type="button" onClick={requestClose} aria-label="Close"><X size={18} /></button>
        {children}
      </section>
    </div>
  );
}
