import type { UsedParameter, Warning } from './types.ts';

export interface ParameterRecord {
  key: string;
  label: string;
  value: number | string;
  unit: string;
  valid_from: string;
  valid_to: string | null;
  status: 'geldend' | 'aangekondigd' | 'aangenomen' | 'wetsvoorstel' | 'voornemen';
  source_title: string;
  source_url: string;
  checked_on: string;
  checked_by: string;
  notes: string | null;
}

export interface LibraryData {
  library: string;
  parameters: ParameterRecord[];
}

export interface LocalRuleSet {
  gemeente: string;
  cbs_code: string;
  rules: Array<Record<string, unknown> & { key: string; status: string; source_url: string; checked_on: string }>;
}

export interface LookupOptions {
  /** Ook wetsvoorstellen en voornemens meenemen. Standaard alleen geldend, aangekondigd en aangenomen. */
  includeProposals?: boolean;
  /** Intern: break-even-zoektocht overslaan (voorkomt recursie). */
  skipBreakEven?: boolean;
}

const FIRM = new Set(['geldend', 'aangekondigd', 'aangenomen']);

/**
 * Leest parameters per datum en houdt bij welke waarden een berekening gebruikt.
 * Elke analyse maakt een eigen ParameterContext, zodat het rekenrapport volledig is.
 */
export class ParameterLibrary {
  readonly data: LibraryData;
  readonly localRules: LocalRuleSet[];

  constructor(data: LibraryData, localRules: LocalRuleSet[] = []) {
    this.data = data;
    this.localRules = localRules;
  }

  context(options: LookupOptions = {}): ParameterContext {
    return new ParameterContext(this, options);
  }
}

export class ParameterContext {
  readonly lib: ParameterLibrary;
  readonly options: LookupOptions;
  readonly used: Map<string, UsedParameter> = new Map();
  readonly warnings: Warning[] = [];
  /** Parameters waarvoor een eerdere waarde is doorgetrokken naar een latere datum. */
  readonly extrapolated: Map<string, { label: string; from: string; firstDate: string }> = new Map();

  constructor(lib: ParameterLibrary, options: LookupOptions) {
    this.lib = lib;
    this.options = options;
  }

  /** Waarde van een parameter op een datum (ISO). */
  get(key: string, date: string, allowProposals = false): number | string {
    const all = this.lib.data.parameters.filter((p) => p.key === key);
    if (all.length === 0) throw new Error(`Parameter ontbreekt in bibliotheek: ${key}`);
    const allowed = all.filter((p) => allowProposals || this.options.includeProposals || FIRM.has(p.status));
    const inRange = allowed.filter((p) => p.valid_from <= date && (p.valid_to === null || date <= p.valid_to));
    let chosen: ParameterRecord | undefined;
    let note: string | undefined;
    if (inRange.length > 0) {
      chosen = inRange.sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1))[0];
    } else {
      // Geen waarde voor deze datum: neem de meest recente eerdere waarde en waarschuw.
      const earlier = allowed.filter((p) => p.valid_from <= date).sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1));
      chosen = earlier[0] ?? allowed.sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1))[0];
      if (!chosen) throw new Error(`Geen bruikbare waarde voor ${key} op ${date}`);
      note = `Geen vastgestelde waarde voor ${date}; waarde van ${chosen.valid_from} doorgetrokken.`;
      const prev = this.extrapolated.get(key);
      if (!prev || date < prev.firstDate) this.extrapolated.set(key, { label: chosen.label, from: chosen.valid_from, firstDate: date });
    }
    const usedKey = `${key}@${chosen.valid_from}`;
    if (!this.used.has(usedKey)) {
      this.used.set(usedKey, {
        key,
        value: chosen.value,
        status: chosen.status,
        validFrom: chosen.valid_from,
        sourceUrl: chosen.source_url,
        checkedOn: chosen.checked_on,
        forDate: date,
        note,
      });
    }
    if (chosen.status === 'wetsvoorstel' || chosen.status === 'voornemen') {
      const code = `parameter_voorstel:${key}`;
      if (!this.warnings.some((w) => w.code === code)) {
        this.warnings.push({ code, severity: 'info', message: `${chosen.label} is een ${chosen.status}, nog niet definitief.` });
      }
    }
    return chosen.value;
  }

  /** Een samenvattende waarschuwing voor alle doorgetrokken parameters (in plaats van een per parameter). */
  extrapolationWarning(): Warning | null {
    if (this.extrapolated.size === 0) return null;
    const keys = [...this.extrapolated.keys()];
    const first = [...this.extrapolated.values()].map((v) => v.firstDate).sort()[0];
    return {
      code: `parameter_doorgetrokken:${keys.join(',')}`,
      severity: 'waarschuwing',
      message: `Voor ${keys.length} ${keys.length === 1 ? 'parameter' : 'parameters'} is nog geen waarde vastgesteld vanaf ${first}; de laatst bekende waarde is doorgetrokken (${keys.join(', ')}). Zie het rekenrapport.`,
    };
  }

  num(key: string, date: string): number {
    const v = this.get(key, date);
    if (typeof v !== 'number') throw new Error(`Parameter ${key} is geen getal`);
    return v;
  }

  table(key: string, date: string): Array<[number, number]> {
    const v = this.get(key, date);
    return typeof v === 'string' ? (JSON.parse(v) as Array<[number, number]>) : (v as unknown as Array<[number, number]>);
  }

  localRule(municipalityCode: string, key: string): Record<string, unknown> | undefined {
    const set = this.lib.localRules.find((s) => s.cbs_code === municipalityCode);
    const rule = set?.rules.find((r) => r.key === key);
    if (rule && set) {
      const usedKey = `local:${municipalityCode}:${key}`;
      if (!this.used.has(usedKey)) {
        this.used.set(usedKey, {
          key: usedKey,
          value: rule,
          status: rule.status,
          validFrom: String(rule.valid_from ?? ''),
          sourceUrl: rule.source_url,
          checkedOn: rule.checked_on,
          forDate: '',
        });
      }
    }
    return rule;
  }
}
