import { useState } from 'react';
import type { DigitStat } from '../types/deriv';

interface DigitHistogramProps {
  stats: DigitStat[];
  selectedBarrier: number;
  currentLastDigit: number | null;
  windowSize: number;
  onSelectDigit?: (digit: number) => void;
}

export function DigitHistogram({
  stats,
  selectedBarrier,
  currentLastDigit,
  windowSize,
  onSelectDigit,
}: DigitHistogramProps) {
  const [hoveredDigit, setHoveredDigit] = useState<number | null>(null);

  const maxPct = Math.max(18, ...stats.map((s) => s.percentage));
  const baselineBottomPct = (10 / maxPct) * 100;

  const activeStat =
    hoveredDigit !== null
      ? stats.find((s) => s.digit === hoveredDigit)
      : currentLastDigit !== null
        ? stats.find((s) => s.digit === currentLastDigit)
        : stats[0];

  const underPct = stats
    .filter((s) => s.digit < selectedBarrier)
    .reduce((acc, s) => acc + s.percentage, 0);
  const equalPct = stats.find((s) => s.digit === selectedBarrier)?.percentage ?? 0;
  const overPct = stats
    .filter((s) => s.digit > selectedBarrier)
    .reduce((acc, s) => acc + s.percentage, 0);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Last-Digit Frequency Distribution
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Rolling {windowSize}-tick sample · Expected uniform baseline 10.0% · Barrier {selectedBarrier}
          </p>
        </div>

        <div className="flex items-center gap-5 text-xs font-mono tabular-nums">
          <span className="text-blue-600 dark:text-blue-400">
            Under {selectedBarrier}: {underPct.toFixed(1)}%
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Equal {selectedBarrier}: {equalPct.toFixed(1)}%
          </span>
          <span className="text-emerald-600 dark:text-emerald-400">
            Over {selectedBarrier}: {overPct.toFixed(1)}%
          </span>
        </div>
      </div>

      <div className="relative pt-8 pb-2">
        {/* 10% expected baseline reference line */}
        <div
          className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-slate-300 dark:border-slate-700 z-10"
          style={{ bottom: `calc(${baselineBottomPct * 0.72}% + 3.25rem)` }}
        >
          <span className="absolute -top-4 right-0 text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-900 pl-1.5">
            10.0% uniform
          </span>
        </div>

        <div className="grid grid-cols-10 gap-2 sm:gap-3 items-end h-48">
          {stats.map((stat) => {
            const heightPct = Math.max(4, (stat.percentage / maxPct) * 100);
            const isOver = stat.digit > selectedBarrier;
            const isUnder = stat.digit < selectedBarrier;
            const isCurrent = stat.digit === currentLastDigit;
            const isHovered = stat.digit === hoveredDigit;

            const barColor = isOver
              ? 'bg-emerald-500/85 hover:bg-emerald-500 dark:bg-emerald-500/75 dark:hover:bg-emerald-400'
              : isUnder
                ? 'bg-blue-600/85 hover:bg-blue-600 dark:bg-blue-500/75 dark:hover:bg-blue-400'
                : 'bg-slate-400/80 hover:bg-slate-500 dark:bg-slate-600 dark:hover:bg-slate-500';

            return (
              <button
                key={stat.digit}
                type="button"
                onMouseEnter={() => setHoveredDigit(stat.digit)}
                onMouseLeave={() => setHoveredDigit(null)}
                onClick={() => onSelectDigit?.(stat.digit)}
                className="group flex flex-col items-center h-full justify-end focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md"
                aria-label={`Digit ${stat.digit}: ${stat.percentage}% (${stat.count} hits, z-score ${stat.zScore})`}
              >
                <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mb-1.5">
                  {stat.percentage.toFixed(1)}%
                </span>

                <div className="w-full h-32 flex items-end justify-center px-0.5 sm:px-1">
                  <div
                    className={`w-full rounded-t-md transition-all duration-150 ${barColor} ${
                      isCurrent ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900' : ''
                    } ${isHovered ? 'opacity-100' : ''}`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>

                <div
                  className={`mt-2 w-full pt-1.5 border-t text-center font-mono tabular-nums text-xs font-semibold ${
                    isCurrent
                      ? 'border-slate-900 text-slate-900 dark:border-slate-100 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {stat.digit}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {activeStat && (
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Digit {activeStat.digit}
              {activeStat.digit === currentLastDigit ? ' (Latest)' : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span>Count: {activeStat.count}</span>
            <span aria-hidden="true">·</span>
            <span>
              Z-Score:{' '}
              <span
                className={
                  activeStat.zScore >= 1.5
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : activeStat.zScore <= -1.5
                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-slate-800 dark:text-slate-200'
                }
              >
                {activeStat.zScore > 0 ? '+' : ''}
                {activeStat.zScore.toFixed(2)}σ
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span>25-Tick Rate: {activeStat.trend25Pct.toFixed(1)}%</span>
            <span aria-hidden="true">·</span>
            <span>Last Seen: {activeStat.lastSeenAgo === 0 ? 'Current tick' : `${activeStat.lastSeenAgo} ticks ago`}</span>
          </div>
        </div>
      )}
    </section>
  );
}
