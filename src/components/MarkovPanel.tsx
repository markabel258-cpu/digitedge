import { useState } from 'react';
import type { MarkovTransition } from '../types/deriv';

interface MarkovPanelProps {
  transitions: MarkovTransition[];
  currentLastDigit: number | null;
  onSelectBarrier: (barrier: number) => void;
}

export function MarkovPanel({
  transitions,
  currentLastDigit,
  onSelectBarrier,
}: MarkovPanelProps) {
  const [selectedTriggerDigit, setSelectedTriggerDigit] = useState<number | null>(null);

  const activeDigit = selectedTriggerDigit ?? currentLastDigit ?? 0;
  const activeTransition = transitions.find((t) => t.afterDigit === activeDigit) ?? transitions[0];

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Markov Conditional Transition Profile
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Empirical next-digit probabilities immediately following digit {activeDigit}
            {selectedTriggerDigit === null && currentLastDigit !== null ? ' (Current live digit)' : ''}
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setSelectedTriggerDigit(null)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedTriggerDigit === null
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Live ({currentLastDigit ?? '–'})
          </button>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedTriggerDigit(d)}
              className={`w-7 py-1 text-xs font-mono tabular-nums font-medium rounded-md transition-colors cursor-pointer ${
                selectedTriggerDigit === d
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {activeTransition && (
        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
            {activeTransition.nextDigitProbs.map((prob, nextDigit) => {
              const isHigh = prob >= 14;
              const isLow = prob <= 6;
              return (
                <div
                  key={nextDigit}
                  className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 text-center font-mono tabular-nums"
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    → {nextDigit}
                  </div>
                  <div
                    className={`mt-1 text-sm font-semibold ${
                      isHigh
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isLow
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {prob.toFixed(1)}%
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              Transitions observed after {activeTransition.afterDigit}:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeTransition.sampleCount}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onSelectBarrier(activeTransition.bestSetup.barrier)}
              className="font-mono tabular-nums text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
            >
              Strongest Post-{activeTransition.afterDigit} Setup:{' '}
              <span
                className={`font-semibold ${
                  activeTransition.bestSetup.direction === 'OVER'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-blue-600 dark:text-blue-400'
                }`}
              >
                {activeTransition.bestSetup.direction} {activeTransition.bestSetup.barrier}
              </span>{' '}
              ({activeTransition.bestSetup.hitRate.toFixed(1)}% vs{' '}
              {activeTransition.bestSetup.baseline}% base ·{' '}
              {activeTransition.bestSetup.edge >= 0 ? '+' : ''}
              {activeTransition.bestSetup.edge.toFixed(1)}%)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
