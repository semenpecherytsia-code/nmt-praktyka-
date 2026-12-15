import { useEffect, useMemo, useRef, useState } from 'react';
import { TrendingDown, TrendingUp, Users } from 'lucide-react';
import type { ResultRow } from '../cloud/cloud';
import { plural } from './format';

interface Props {
  /** Спроби з урахуванням фільтра тесту й пошуку. */
  rows: ResultRow[];
  /** Назва обраного тесту або «Усі тести». */
  scope: string;
  /** Оформлення: помаранчеве або бежево-коричневе. */
  variant?: 'orange' | 'beige';
}

const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
const MONTHS_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
const MONTHS_IN = ['січні', 'лютому', 'березні', 'квітні', 'травні', 'червні', 'липні', 'серпні', 'вересні', 'жовтні', 'листопаді', 'грудні'];
const MAX_MONTHS = 6;

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r1 = (x: number) => Math.round(x * 10) / 10;
const num = (x: number) => String(r1(x)).replace('.', ',').replace('-', '−');
const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${num(Math.abs(x))}`;

/** Рік і місяць за київським часом: 2026*12 + 11 → грудень 2026. */
const kyivMonth = (() => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit' });
  return (iso: string) => {
    const parts = f.formatToParts(new Date(iso));
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    return y * 12 + (m - 1);
  };
})();

interface Month { key: number; nmt: number | null; percent: number | null; attempts: number; students: number }

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Плавно «накручує» число від попереднього значення до нового. */
function useCountUp(target: number | null, ms = 1100) {
  const [v, setV] = useState<number | null>(target === null ? null : reduced() ? target : 0);
  const from = useRef(0);
  useEffect(() => {
    if (target === null) { setV(null); return; }
    if (reduced()) { setV(target); return; }
    const start = performance.now(); const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      setV(a + (target - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); };
  }, [target, ms]);
  return v;
}

function Counter({ value, format, ms }: { value: number | null; format: (x: number) => string; ms?: number }) {
  const v = useCountUp(value, ms);
  return <>{v === null ? '—' : format(v)}</>;
}

export function growthData(rows: ResultRow[]) {
  const by = new Map<number, ResultRow[]>();
  for (const r of rows) {
    const k = kyivMonth(r.finished_at);
    const list = by.get(k);
    if (list) list.push(r); else by.set(k, [r]);
  }
  const keys = [...by.keys()].sort((a, b) => a - b);
  if (!keys.length) return null;
  const last = keys[keys.length - 1];
  const first = Math.max(keys[0], last - MAX_MONTHS + 1);
  const months: Month[] = [];
  for (let k = first; k <= last; k++) {
    const rs = by.get(k) ?? [];
    months.push({
      key: k,
      nmt: avg(rs.map((r) => r.nmt_score).filter((x): x is number => x !== null)),
      percent: avg(rs.map((r) => Number(r.percent))),
      attempts: rs.length,
      students: new Set(rs.map((r) => r.user_id)).size,
    });
  }
  const withNmt = months.filter((m) => m.nmt !== null);
  const cur = withNmt[withNmt.length - 1] ?? months[months.length - 1];
  const prev = withNmt.length > 1 ? withNmt[withNmt.length - 2] : null;

  // Особистий прогрес: учні, які проходили той самий тест кілька разів — перша спроба проти останньої.
  const chains = new Map<string, ResultRow[]>();
  for (const r of rows) {
    if (r.nmt_score === null) continue;
    const k = `${r.user_id}|${r.simulation_id}`;
    const list = chains.get(k);
    if (list) list.push(r); else chains.set(k, [r]);
  }
  const gains: number[] = [];
  const people = new Set<string>();
  for (const [k, list] of chains) {
    if (list.length < 2) continue;
    list.sort((a, b) => new Date(a.finished_at).getTime() - new Date(b.finished_at).getTime());
    gains.push(list[list.length - 1].nmt_score! - list[0].nmt_score!);
    people.add(k.split('|')[0]);
  }
  return { months, cur, prev, repeatGain: avg(gains), repeatStudents: people.size };
}

/** Яке оформлення показувати в адмінці. */
export const GROWTH_VARIANT: 'orange' | 'beige' = 'beige';

/** Великий банер над картками «Результатів»: середній бал за цей місяць, приріст до минулого і графік по місяцях. */
export function GrowthHero({ rows, scope, variant = GROWTH_VARIANT }: Props) {
  const d = useMemo(() => growthData(rows), [rows]);
  if (!d) return null;
  const { months, cur, prev, repeatGain, repeatStudents } = d;
  const mi = (k: number) => k % 12;
  const delta = prev && cur.nmt !== null && prev.nmt !== null ? cur.nmt - prev.nmt : null;
  const deltaPct = delta !== null && prev?.nmt ? (delta / prev.nmt) * 100 : null;
  const deltaPp = prev && cur.percent !== null && prev.percent !== null ? cur.percent - prev.percent : null;
  const up = delta === null || delta >= 0;
  const year = Math.floor(cur.key / 12);
  const int = (x: number) => String(Math.round(x));

  return (
    <section className={`growth growth--${variant}`} aria-label="Приріст середнього бала НМТ">
      <span className="growth__orb growth__orb--a" aria-hidden />
      <span className="growth__orb growth__orb--b" aria-hidden />
      <div className="growth__main">
        <p className="growth__eyebrow"><span className="growth__live" aria-hidden />Середній бал НМТ · {MONTHS[mi(cur.key)]} {year}<span className="growth__scope"> · {scope}</span></p>
        <p className="growth__score">
          <span className="growth__value tabular"><Counter value={cur.nmt} format={num} ms={1400} /></span>
          <span className="growth__max">/ 200</span>
        </p>
        {delta !== null && prev ? (
          <>
            <p className={`growth__delta${up ? '' : ' is-down'}`}>
              <span className="growth__delta-icon">{up ? <TrendingUp size={18} aria-hidden /> : <TrendingDown size={18} aria-hidden />}</span>
              <strong className="tabular"><Counter value={delta} format={signed} ms={1400} /> {plural(Math.round(Math.abs(delta)), ['бал', 'бали', 'балів'])}</strong>
              <span>за місяць</span>
              {deltaPct !== null && <span className="growth__delta-pct tabular">{signed(deltaPct)} %</span>}
            </p>
            <p className="growth__compare">
              У {MONTHS_IN[mi(prev.key)]} було <strong className="tabular">{num(prev.nmt!)}</strong>, у {MONTHS_IN[mi(cur.key)]} — <strong className="tabular">{num(cur.nmt!)}</strong>
            </p>
          </>
        ) : (
          <p className="growth__compare">Приріст з’явиться, коли будуть результати за два місяці.</p>
        )}
      </div>

      <Chart months={months} curKey={cur.key} />

      <dl className="growth__kpis">
        <div style={{ animationDelay: '.35s' }}>
          <dt>Минулий місяць</dt>
          <dd className="tabular"><Counter value={prev?.nmt ?? null} format={num} /><small>{prev ? `${MONTHS[mi(prev.key)]} · ${prev.attempts} ${plural(prev.attempts, ['спроба', 'спроби', 'спроб'])}` : 'немає даних'}</small></dd>
        </div>
        <div style={{ animationDelay: '.45s' }}>
          <dt>Середній відсоток</dt>
          <dd className="tabular"><Counter value={cur.percent} format={(x) => `${num(x)} %`} />
            {deltaPp !== null && <small className={deltaPp >= 0 ? 'is-up' : 'is-down'}>{signed(deltaPp)} п. п.</small>}</dd>
        </div>
        <div style={{ animationDelay: '.55s' }}>
          <dt>Спроб цього місяця</dt>
          <dd className="tabular"><Counter value={cur.attempts} format={int} /><small>{cur.students} {plural(cur.students, ['учень', 'учні', 'учнів'])}</small></dd>
        </div>
        <div style={{ animationDelay: '.65s' }}>
          <dt><Users size={14} aria-hidden /> Повторні спроби</dt>
          <dd className="tabular"><Counter value={repeatGain} format={signed} />
            <small>{repeatGain === null ? 'ще немає' : `бала в середньому · ${repeatStudents} ${plural(repeatStudents, ['учень', 'учні', 'учнів'])}`}</small></dd>
        </div>
      </dl>
    </section>
  );
}

function Chart({ months, curKey }: { months: Month[]; curKey: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 420; const H = 200; const padX = 40; const top = 40; const bottom = 30;
  const vals = months.map((m) => m.nmt).filter((x): x is number => x !== null);
  if (!vals.length) return null;
  const lo = Math.max(100, Math.floor((Math.min(...vals) - 12) / 10) * 10);
  const hi = Math.min(200, Math.ceil((Math.max(...vals) + 8) / 10) * 10);
  const span = Math.max(hi - lo, 10);
  const step = months.length > 1 ? (W - padX * 2) / (months.length - 1) : 0;
  const x = (i: number) => (months.length > 1 ? padX + i * step : W / 2);
  const y = (v: number) => top + (1 - (v - lo) / span) * (H - top - bottom);
  const pts = months.map((m, i) => (m.nmt === null ? null : { i, x: x(i), y: y(m.nmt), m }))
    .filter((p): p is { i: number; x: number; y: number; m: Month } => p !== null);
  // Плавна крива (монотонна кубічна інтерполяція спрощено — через середини сегментів).
  let line = '';
  pts.forEach((p, j) => {
    if (!j) { line = `M${p.x.toFixed(1)},${p.y.toFixed(1)}`; return; }
    const q = pts[j - 1]; const cx = (q.x + p.x) / 2;
    line += ` C${cx.toFixed(1)},${q.y.toFixed(1)} ${cx.toFixed(1)},${p.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  });
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1].x.toFixed(1)},${H - bottom} L${pts[0].x.toFixed(1)},${H - bottom} Z` : '';
  const grid = [lo, lo + span / 2, hi];
  const hp = hover === null ? null : pts.find((p) => p.i === hover) ?? null;

  return (
    <figure className="growth__chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Середній бал по місяцях: ${pts.map((p) => `${MONTHS[p.m.key % 12]} ${num(p.m.nmt!)}`).join(', ')}`}>
        <defs>
          <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="growth__stop-a" />
            <stop offset="100%" className="growth__stop-b" />
          </linearGradient>
        </defs>
        {grid.map((g) => <line key={g} x1={6} x2={W - 6} y1={y(g)} y2={y(g)} className="growth__grid" />)}
        {area && <path d={area} fill="url(#growthFill)" className="growth__area" />}
        {pts.length > 1 && <path d={line} pathLength={1} className="growth__line" />}
        {hp && <line x1={hp.x} x2={hp.x} y1={top - 8} y2={H - bottom} className="growth__cursor" />}
        {pts.map((p, j) => {
          const isCur = p.m.key === curKey;
          const on = hover === p.i;
          return (
            <g key={p.m.key} className="growth__pt" style={{ animationDelay: `${0.5 + j * 0.18}s` }}>
              {isCur && <circle cx={p.x} cy={p.y} r={14} className="growth__halo" />}
              <circle cx={p.x} cy={p.y} r={isCur || on ? 7 : 5} className={isCur ? 'growth__dot is-cur' : 'growth__dot'} />
              {!on && <text x={p.x} y={p.y - (isCur ? 20 : 14)} textAnchor="middle" className={isCur || on ? 'growth__val is-cur' : 'growth__val'}>{num(p.m.nmt!)}</text>}
            </g>
          );
        })}
        {months.map((m, i) => (
          <text key={m.key} x={x(i)} y={H - 8} textAnchor="middle" className={m.key === curKey ? 'growth__month is-cur' : 'growth__month'}>{MONTHS_SHORT[m.key % 12]}</text>
        ))}
        {months.map((m, i) => (
          <rect key={`h${m.key}`} x={x(i) - (months.length > 1 ? step / 2 : W / 2)} y={0} width={months.length > 1 ? step : W} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hp && (
        <div className="growth__tip" style={{ left: `${(hp.x / W) * 100}%`, top: `${(hp.y / H) * 100}%` }}>
          <strong>{MONTHS[hp.m.key % 12]}</strong>
          <span>{num(hp.m.nmt!)} балів · {hp.m.attempts} {plural(hp.m.attempts, ['спроба', 'спроби', 'спроб'])}</span>
        </div>
      )}
    </figure>
  );
}
