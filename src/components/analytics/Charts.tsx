import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  WEEKDAYS,
  fmtInr,
  fmtNum,
  fmtSigned,
  fmtHourShort,
  fullShortDate,
} from './formatters';
import type { DailyPoint, HeatCell } from './types';

function useElementWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      if (entries[0]) setWidth(Math.floor(entries[0].contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

export const CARD_CLASS = 'p-3.5 rounded-xl bg-[#1C1A18] border border-[#3A352E]';
export const TD_CLASS = 'py-2 px-2 border-b border-[#3A352E] whitespace-nowrap text-[#F5F0E8]';
export const TD_RIGHT = `${TD_CLASS} text-right`;

export function DeltaBadge({
  value,
  goodWhen = 'up',
  unit = '%',
}: {
  value: number | null;
  goodWhen?: 'up' | 'down';
  unit?: string;
}) {
  if (value === null) return <b className="font-bold">—</b>;
  const isGood = goodWhen === 'up' ? value > 0 : value < 0;
  const cls = value === 0 ? '' : isGood ? 'ou-good' : 'ou-bad';
  return <b className={`font-bold tabular-nums ${cls}`}>{fmtSigned(value, unit)}</b>;
}

export function KpiCard({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <div className={CARD_CLASS}>
      <div className="text-xs font-semibold text-[#9A9184]">{label}</div>
      <div className="text-2xl font-black text-[#F5F0E8] tabular-nums mt-1 whitespace-nowrap">
        {value}
      </div>
      <div className="text-[11px] text-[#9A9184] mt-1 leading-snug ou-act">{children}</div>
    </div>
  );
}

export function SectionCard({
  id,
  title,
  sub,
  children,
}: {
  id: string;
  title: string;
  sub?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`${CARD_CLASS} p-4`}>
      <h3 className="text-base font-bold text-[#F5F0E8]">{title}</h3>
      {sub ? (
        <p className="text-xs text-[#9A9184] mt-0.5 mb-3 leading-relaxed">{sub}</p>
      ) : (
        <div className="mb-3" />
      )}
      {children}
    </section>
  );
}

export function ActionCard({
  icon,
  title,
  children,
}: {
  icon: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`${CARD_CLASS} flex gap-3 items-start`}>
      <span className="text-xl leading-none mt-0.5" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-sm font-bold text-[#F5F0E8]">{title}</div>
        <p className="text-xs text-[#9A9184] mt-1 leading-relaxed ou-act">{children}</p>
      </div>
    </div>
  );
}

export function BarList({
  rows,
}: {
  rows: Array<{ key: string; width: number; color: string; value: ReactNode; best?: boolean }>;
}) {
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r) => (
        <div
          key={r.key}
          className="grid grid-cols-[minmax(92px,auto)_1fr] gap-x-3 gap-y-1 items-center text-xs"
        >
          <span className={r.best ? 'font-bold ou-good' : 'text-[#F5F0E8]'}>{r.key}</span>
          <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--ou-grid)' }}>
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max(0, Math.min(100, r.width))}%`, background: r.color }}
            />
          </div>
          <span className="col-start-2 text-[#9A9184] tabular-nums ou-act">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function DataTable({
  head,
  minWidth = 0,
  children,
}: {
  head: Array<{ label: string; right?: boolean }>;
  minWidth?: number;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <table className="w-full text-xs tabular-nums border-collapse" style={{ minWidth }}>
        <thead>
          <tr>
            {head.map((col) => (
              <th
                key={col.label}
                className={`py-2 px-2 font-semibold text-[#9A9184] border-b border-[#3A352E] whitespace-nowrap ${
                  col.right ? 'text-right' : 'text-left'
                }`}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-[#9A9184] py-3">{children}</p>;
}

export function DailyRevenueChart({ rows }: { rows: DailyPoint[] }) {
  const [ref, width] = useElementWidth();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const height = 240;

  const maxRaw = Math.max(1, ...rows.map((r) => Math.max(r.revenue, r.prevRevenue)));
  const roughStep = (maxRaw * 1.05) / 4;
  const pow10 = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow10).find((v) => v >= roughStep) || roughStep;
  const topVal = Math.ceil((maxRaw * 1.05) / step) * step;
  const ticks = Array.from({ length: Math.round(topVal / step) + 1 }, (_, i) => i * step);

  const fmtTick = (v: number) => (v >= 1000 ? `₹${+(v / 1000).toFixed(1)}k` : `₹${v}`);
  const padLeft = Math.max(...ticks.map((t) => fmtTick(t).length)) * 7 + 12;
  const padRight = 14;

  const yPos = (val: number) => height - 26 - (val / topVal) * (height - 34);
  const xPos = (i: number) =>
    rows.length < 2
      ? (padLeft + width - padRight) / 2
      : padLeft + 4 + (i / (rows.length - 1)) * (width - padRight - padLeft - 4);

  const labelSlots = Math.max(2, Math.floor((width - padLeft) / 58));
  const labelStride = Math.ceil(rows.length / labelSlots);
  const showXLabel = (i: number) =>
    i === rows.length - 1
      ? i % labelStride === 0 || (rows.length - 1) % labelStride >= labelStride / 2
      : i % labelStride === 0;

  const buildPath = (getVal: (r: DailyPoint) => number) =>
    rows.map((r, i) => `${i ? 'L' : 'M'}${xPos(i).toFixed(1)},${yPos(getVal(r)).toFixed(1)}`).join('');

  const hovered = hoverIdx !== null ? rows[hoverIdx] : null;

  return (
    <div ref={ref} className="relative w-full" style={{ minHeight: height }}>
      {width > 0 && rows.length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Daily revenue compared with previous period"
          className="block overflow-visible"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padLeft} x2={width - padRight} y1={yPos(t)} y2={yPos(t)} style={{ stroke: 'var(--ou-grid)' }} />
              <text x={padLeft - 8} y={yPos(t)} dy="0.32em" textAnchor="end" className="ou-axis">
                {fmtTick(t)}
              </text>
            </g>
          ))}

          {rows.map((r, i) =>
            showXLabel(i) ? (
              <text
                key={r.date}
                x={xPos(i)}
                y={height - 6}
                textAnchor={i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'}
                className="ou-axis"
              >
                {fullShortDate(r.date, rows.length <= 7)}
              </text>
            ) : null
          )}

          <path
            d={buildPath((r) => r.prevRevenue)}
            fill="none"
            style={{ stroke: 'var(--ou-muted)', strokeWidth: 2, strokeDasharray: '5 4' }}
          />
          <path
            d={buildPath((r) => r.revenue)}
            fill="none"
            style={{ stroke: 'var(--ou-accent)', strokeWidth: 2.5 }}
          />

          {rows.map((r, i) => (
            <circle
              key={r.date}
              cx={xPos(i)}
              cy={yPos(r.revenue)}
              r={rows.length <= 14 ? 3.5 : 2.2}
              style={{ fill: 'var(--ou-accent)' }}
            />
          ))}

          {hoverIdx !== null && (
            <line
              x1={xPos(hoverIdx)}
              x2={xPos(hoverIdx)}
              y1={8}
              y2={height - 26}
              style={{ stroke: 'var(--ou-muted)' }}
            />
          )}

          <rect
            x={padLeft}
            y={0}
            width={Math.max(0, width - padLeft - padRight + 4)}
            height={height - 20}
            fill="transparent"
            onPointerMove={(e) => {
              const svg = e.currentTarget.ownerSVGElement;
              if (!svg) return;
              const relX = e.clientX - svg.getBoundingClientRect().left;
              let best = 0;
              rows.forEach((_, idx) => {
                if (Math.abs(xPos(idx) - relX) < Math.abs(xPos(best) - relX)) best = idx;
              });
              setHoverIdx(best);
            }}
            onPointerLeave={() => setHoverIdx(null)}
          />
        </svg>
      )}

      {hovered && hoverIdx !== null && (
        <div
          className="ou-tip absolute pointer-events-none"
          style={{
            left: Math.min(Math.max(0, xPos(hoverIdx) + 12), Math.max(0, width - 220)),
            top: Math.max(0, yPos(hovered.revenue) - 70),
          }}
        >
          <div>
            {fullShortDate(hovered.date)}: {fmtInr(hovered.revenue)} · {hovered.orders} orders
          </div>
          <span className="ou-tip-sub">
            {fullShortDate(hovered.prevDate)}: {fmtInr(hovered.prevRevenue)}
          </span>
        </div>
      )}
    </div>
  );
}

export function RushHourHeatmap({ rows, hours }: { rows: HeatCell[]; hours: number[] }) {
  const [ref, width] = useElementWidth();
  const [hover, setHover] = useState<{ x: number; y: number; cell: HeatCell } | null>(null);

  const padLeft = 38;
  const padTop = 4;
  const rowH = 26;
  const colW = hours.length ? (width - padLeft) / hours.length : 0;
  const height = padTop + rowH * 7 + 22;
  const maxOrders = Math.max(1, ...rows.map((r) => r.avgOrders));
  const tickStep = colW >= 26 ? 1 : colW >= 14 ? 2 : 3;

  return (
    <div ref={ref} className="relative w-full" style={{ minHeight: height }}>
      {width > 0 && hours.length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Average orders per hour by weekday"
          className="block overflow-visible"
        >
          {WEEKDAYS.map((wd, idx) => (
            <text key={wd} x={0} y={padTop + idx * rowH + rowH / 2} dy="0.32em" className="ou-axis">
              {wd}
            </text>
          ))}

          {hours.map((hr, idx) =>
            idx % tickStep === 0 ? (
              <text
                key={hr}
                x={padLeft + idx * colW + colW / 2}
                y={height - 4}
                textAnchor="middle"
                className="ou-axis"
              >
                {fmtHourShort(hr)}
              </text>
            ) : null
          )}

          {rows.map((cell) => {
            const cIdx = hours.indexOf(cell.hour);
            const rIdx = WEEKDAYS.indexOf(cell.weekday);
            const opacity = cell.avgOrders ? 0.1 + 0.9 * (cell.avgOrders / maxOrders) : 0.04;
            const x = padLeft + cIdx * colW;
            const y = padTop + rIdx * rowH;

            return (
              <g
                key={`${cell.weekday}-${cell.hour}`}
                onPointerMove={() => setHover({ x: x + colW / 2, y, cell })}
                onPointerLeave={() => setHover(null)}
              >
                <rect
                  x={x + 1}
                  y={y + 1}
                  width={Math.max(1, colW - 2)}
                  height={rowH - 2}
                  rx={3}
                  style={{ fill: 'var(--ou-accent)', fillOpacity: opacity }}
                />
                {colW >= 24 && cell.avgOrders >= 1 && (
                  <text
                    x={x + colW / 2}
                    y={y + rowH / 2}
                    dy="0.32em"
                    textAnchor="middle"
                    style={{
                      fontSize: 10,
                      fill: opacity > 0.55 ? 'var(--ou-on-accent)' : 'var(--ou-axis)',
                    }}
                  >
                    {Math.round(cell.avgOrders)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {hover && (
        <div
          className="ou-tip absolute pointer-events-none"
          style={{
            left: Math.min(hover.x + 12, Math.max(0, width - 210)),
            top: Math.max(0, hover.y - 52),
          }}
        >
          <div>
            {hover.cell.weekday} {fmtHourShort(hover.cell.hour)}–{fmtHourShort(hover.cell.hour + 1)}
          </div>
          <span className="ou-tip-sub">
            {fmtNum(hover.cell.avgOrders, 1)} orders · {fmtInr(hover.cell.avgRevenue)} on average
          </span>
        </div>
      )}
    </div>
  );
}