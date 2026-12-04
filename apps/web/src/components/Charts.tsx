import { useState } from 'react';
import { euro, pct } from '../lib/format.ts';

const SERIES_1 = '#257de0'; // categorisch slot 1 (blauw)
const SERIES_2 = '#f47230'; // categorisch slot 2 (oranje)
const GRID = '#e6e6e6';
const AXIS = '#999999';
const TEXT2 = '#666666';

interface Tip {
  x: number;
  y: number;
  lines: string[];
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
      {tip.lines.map((l, i) => (
        <div key={i} className={i === 0 ? 'chart-tip-head' : ''}>
          {l}
        </div>
      ))}
    </div>
  );
}

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 1) ?? raw;
  const start = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** Kasstroom uit exploitatie per jaar (na rente, aflossing en belasting), staven rond nul. */
export function YearlyCashflowChart({ data }: { data: Array<{ year: number; value: number }> }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const W = 640, H = 240, L = 64, R = 12, T = 12, B = 28;
  const vals = data.map((d) => d.value);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const y = (v: number) => T + ((hi - v) / (hi - lo || 1)) * (H - T - B);
  const band = (W - L - R) / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(28, band * 0.6));
  return (
    <div className="chart" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Kasstroom uit exploitatie per jaar">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={TEXT2}>
              {euro(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = L + band * i + band / 2;
          const y0 = y(0), y1 = y(d.value);
          const top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
          return (
            <g key={d.year}>
              <rect
                x={cx - bw / 2}
                y={top}
                width={bw}
                height={h}
                rx={Math.min(4, bw / 4)}
                fill={SERIES_1}
              />
              <rect
                x={cx - band / 2}
                y={T}
                width={band}
                height={H - T - B}
                fill="transparent"
                onMouseMove={(e) => {
                  const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                  setTip({ x: e.clientX - box.left + 12, y: e.clientY - box.top - 10, lines: [String(d.year), euro(d.value)] });
                }}
              />
              {data.length <= 15 || i % 2 === 0 ? (
                <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fill={TEXT2}>
                  {d.year}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}

/** Tornado: verandering van de IRR per variabele bij een ongunstige en een gunstige stap. */
export function TornadoChart({ base, rows }: { base: number | null; rows: Array<{ variable: string; step: string; low: number | null; high: number | null }> }) {
  const [tip, setTip] = useState<Tip | null>(null);
  if (base === null) return <p className="muted">Geen IRR beschikbaar voor deze berekening.</p>;
  const deltas = rows.map((r) => ({ ...r, dl: r.low === null ? 0 : r.low - base, dh: r.high === null ? 0 : r.high - base }));
  deltas.sort((a, b) => Math.max(Math.abs(b.dl), Math.abs(b.dh)) - Math.max(Math.abs(a.dl), Math.abs(a.dh)));
  const ext = Math.max(0.001, ...deltas.flatMap((d) => [Math.abs(d.dl), Math.abs(d.dh)]));
  const W = 640, L = 150, R = 70, rowH = 34, T = 8;
  const H = T + deltas.length * rowH + 24;
  const mid = L + (W - L - R) / 2;
  const sx = (d: number) => mid + (d / ext) * ((W - L - R) / 2);
  return (
    <div className="chart" onMouseLeave={() => setTip(null)}>
      <div className="legend">
        <span><i style={{ background: SERIES_2 }} /> Ongunstige stap</span>
        <span><i style={{ background: SERIES_1 }} /> Gunstige stap</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gevoeligheid van de IRR per variabele">
        <line x1={mid} x2={mid} y1={T} y2={H - 20} stroke={AXIS} />
        <text x={mid} y={H - 6} textAnchor="middle" fontSize={11} fill={TEXT2}>
          Basis-IRR {pct(base)}
        </text>
        {deltas.map((d, i) => {
          const yc = T + i * rowH + rowH / 2;
          const bar = (v: number, color: string, key: string) => {
            const x0 = Math.min(sx(0), sx(v)), w = Math.max(1, Math.abs(sx(v) - sx(0)));
            return <rect key={key} x={x0} y={yc - 9} width={w} height={18} rx={3} fill={color} stroke="#ffffff" strokeWidth={1} />;
          };
          return (
            <g
              key={d.variable}
              onMouseMove={(e) => {
                const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setTip({
                  x: e.clientX - box.left + 12,
                  y: e.clientY - box.top - 10,
                  lines: [`${d.variable} (${d.step})`, `Ongunstig: IRR ${pct(d.low)}`, `Gunstig: IRR ${pct(d.high)}`],
                });
              }}
            >
              <rect x={0} y={yc - rowH / 2} width={W} height={rowH} fill="transparent" />
              <text x={L - 8} y={yc + 4} textAnchor="end" fontSize={12} fill="#191919">
                {d.variable}
              </text>
              {bar(d.dl, SERIES_2, 'l')}
              {bar(d.dh, SERIES_1, 'h')}
              <text x={W - R + 6} y={yc + 4} fontSize={11} fill={TEXT2}>
                ±{pct(Math.max(Math.abs(d.dl), Math.abs(d.dh)))}
              </text>
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}
