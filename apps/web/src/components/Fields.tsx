import { useEffect, useState, type ReactNode } from 'react';

interface NumProps {
  label: string;
  value: number | undefined | null;
  onChange: (v: number | undefined) => void;
  /** 'pct': toon als percentage, sla op als fractie. */
  kind?: 'eur' | 'pct' | 'num';
  step?: number;
  hint?: string;
  optional?: boolean;
}

/** Getalveld. Percentages worden als 5 getoond en als 0,05 opgeslagen. */
export function NumField({ label, value, onChange, kind = 'num', step, hint, optional }: NumProps) {
  const toText = (v: number | undefined | null) =>
    v === undefined || v === null ? '' : String(kind === 'pct' ? Math.round(v * 100 * 10000) / 10000 : v).replace('.', ',');
  const [text, setText] = useState(toText(value));
  useEffect(() => {
    const parsed = parse(text);
    if (parsed !== value) setText(toText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  function parse(t: string): number | undefined {
    const clean = t.replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
    if (clean === '' || clean === '-') return undefined;
    const n = Number(clean);
    if (!Number.isFinite(n)) return undefined;
    return kind === 'pct' ? n / 100 : n;
  }
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {kind === 'pct' ? ' (%)' : kind === 'eur' ? ' (EUR)' : ''}
        {optional ? <em> optioneel</em> : null}
      </span>
      <input
        inputMode="decimal"
        value={text}
        step={step}
        onChange={(e) => {
          setText(e.target.value);
          const v = parse(e.target.value);
          if (v !== undefined || optional || e.target.value === '') onChange(v);
        }}
      />
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function TextField({ label, value, onChange, type = 'text', hint }: { label: string; value: string | undefined; onChange: (v: string) => void; type?: string; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CheckField({ label, value, onChange, hint }: { label: string; value: boolean | undefined; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="field field-check">
      <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className="field-hint">{hint}</span> : null}
      </span>
    </label>
  );
}

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <fieldset className="section">
      <legend>{title}</legend>
      {note ? <p className="section-note">{note}</p> : null}
      <div className="grid">{children}</div>
    </fieldset>
  );
}

/** Bewerkbare lijst van regels (kostenposten, leningen). */
export function ListEditor<T>({ items, onChange, render, make, addLabel }: { items: T[]; onChange: (items: T[]) => void; render: (item: T, update: (patch: Partial<T>) => void) => ReactNode; make: () => T; addLabel: string }) {
  return (
    <div className="list-editor">
      {items.map((item, i) => (
        <div className="list-row" key={i}>
          <div className="grid">{render(item, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))))}</div>
          <button type="button" className="link danger" onClick={() => onChange(items.filter((_, j) => j !== i))}>
            Verwijderen
          </button>
        </div>
      ))}
      <button type="button" className="secondary" onClick={() => onChange([...items, make()])}>
        {addLabel}
      </button>
    </div>
  );
}

/** Btw bij een bedrag: tarief en of het bedrag inclusief of exclusief btw is. */
const VAT_OPTIONS: Array<[string, string]> = [
  ['', 'Geen btw / niet uitgesplitst'],
  ['excl:0.21', 'Excl. 21% btw (offerte)'],
  ['incl:0.21', 'Incl. 21% btw'],
  ['excl:0.09', 'Excl. 9% btw'],
  ['incl:0.09', 'Incl. 9% btw'],
  ['excl:0', '0% btw'],
];

export function vatKey(v: { vatRate?: number; exclVat?: boolean }): string {
  if (v.vatRate === undefined) return '';
  if (v.vatRate === 0) return 'excl:0';
  return `${v.exclVat ? 'excl' : 'incl'}:${v.vatRate}`;
}

export function parseVatKey(k: string): { vatRate?: number; exclVat?: boolean } {
  if (!k) return { vatRate: undefined, exclVat: undefined };
  const [basis, rate] = k.split(':');
  return { vatRate: Number(rate), exclVat: basis === 'excl' };
}

export function VatField({ label = 'Btw', value, onChange }: { label?: string; value: { vatRate?: number; exclVat?: boolean }; onChange: (v: { vatRate?: number; exclVat?: boolean }) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={vatKey(value)} onChange={(e) => onChange(parseVatKey(e.target.value))}>
        {VAT_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );
}
