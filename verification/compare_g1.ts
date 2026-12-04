// Vergelijkt de rekenkern met het onafhankelijke Excel-model voor G1. Gebruik: node compare_g1.ts <excel-waarden.json>
import { readFileSync } from 'node:fs';
import { analyze } from '../packages/calc-core/src/analyze.ts';
import { loadLibrary, G1 } from '../packages/calc-core/test/fixtures.ts';
const xl = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const r = analyze(G1, loadLibrary());
const m = r.metrics;
const box3 = r.years.reduce((s, y) => s + (y.taxDetail.box3 ?? 0), 0);
const rows: Array<[string, number, number]> = [
  ['Eigen vermogen bij aankoop', m.requiredEquity, xl.equity],
  ['Totale winst na belasting', m.totalProfitAfterTax, xl.profit],
  ['Totaal box 3', box3, xl.box3],
  ['Maandcashflow jaar 1 voor belasting', m.monthlyCashflowYear1BeforeTax, xl.cf1],
  ['IRR per jaar (%)', m.irr! * 100, xl.irr * 100],
];
let ok = true;
for (const [k, a, b] of rows) {
  const d = a - b; const pass = Math.abs(d) < (k.startsWith('IRR') ? 0.0001 : 0.01);
  ok &&= pass;
  console.log(`${pass ? 'OK  ' : 'FOUT'} ${k.padEnd(38)} rekenkern ${a.toFixed(4).padStart(14)}  excel ${b.toFixed(4).padStart(14)}  verschil ${d.toFixed(6)}`);
}
process.exit(ok ? 0 : 1);
