import { useState } from 'react';
import type { BarrierEdge } from '../types/deriv';

interface BarrierMatrixProps {
  matrix: BarrierEdge[];
  selectedBarrier: number;
  windowSize: number;
  onSelectBarrier: (barrier: number) => void;
}

type DirectionFilter = 'ALL' | 'OVER' | 'UNDER';

export function BarrierMatrix({
  matrix,
  selectedBarrier,
  windowSize,
  onSelectBarrier,
}: BarrierMatrixProps) {
  const [filter, setFilter] = useState<DirectionFilter>('ALL');

  const filtered = matrix.filter((row) => {
    if (filter === 'ALL') return true;
    return row.direction === filter;
  });

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Over / Under Barrier Edge Matrix
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Empirical hit rates across 25, 100, and {windowSize}-tick rolling windows · Click any setup to focus barrier
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['ALL', 'OVER', 'UNDER'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setFilter(opt)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === opt
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {opt === 'ALL' ? 'All Barriers' : opt === 'OVER' ? 'Over Only' : 'Under Only'}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto mt-2">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 pr-4">Contract Setup</th>
              <th className="py-3 px-3 text-right">Baseline</th>
              <th className="py-3 px-3 text-right">25-Tick</th>
              <th className="py-3 px-3 text-right">100-Tick</th>
              <th className="py-3 px-3 text-right">{windowSize}-Tick</th>
              <th className="py-3 px-3 text-right">Edge Δ</th>
              <th className="py-3 px-3 text-right">Loss Streak</th>
              <th className="py-3 pl-4">Pattern Signal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">
                  Collecting ticks to populate barrier edge matrix...
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const isSelected = row.barrier === selectedBarrier;
                const isOver = row.direction === 'OVER';

                return (
                  <tr
                    key={row.id}
                    onClick={() => onSelectBarrier(row.barrier)}
                    className={`h-10 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-slate-50 dark:bg-slate-800/70'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2 pr-4 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          isOver
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }
                      >
                        {row.direction} {row.barrier}
                      </span>
                      {isSelected && (
                        <span className="ml-2 text-[11px] font-sans font-normal text-slate-500 dark:text-slate-400">
                          · Focused
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {row.baselineProb.toFixed(0)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {row.winRate25.toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {row.winRate100.toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {row.winRateWindow.toFixed(1)}%
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                        row.edgeDelta > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : row.edgeDelta < -3
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {row.edgeDelta > 0 ? '+' : ''}
                      {row.edgeDelta.toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      <span
                        className={
                          row.currentLosingStreak >= 2
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : ''
                        }
                      >
                        {row.currentLosingStreak}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">
                        {' '}
                        / {row.maxLosingStreak} max
                      </span>
                    </td>
                    <td className="py-2 pl-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {row.patternLabel}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
