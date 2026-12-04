import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { SignalLedgerEntry } from '../types/deriv';

interface SignalLedgerProps {
  entries: SignalLedgerEntry[];
  onClear: () => void;
}

type LedgerFilter = 'ALL' | 'WON' | 'LOST' | 'PENDING';

export function SignalLedger({ entries, onClear }: SignalLedgerProps) {
  const [filter, setFilter] = useState<LedgerFilter>('ALL');

  const wonCount = entries.filter((e) => e.status === 'WON').length;
  const lostCount = entries.filter((e) => e.status === 'LOST').length;
  const resolvedCount = wonCount + lostCount;
  const accuracy = resolvedCount > 0 ? (wonCount / resolvedCount) * 100 : 0;

  const filtered = entries.filter((entry) => {
    if (filter === 'ALL') return true;
    return entry.status === filter;
  });

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Live Signal Verification Ledger
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {entries.length} logged · {wonCount} won · {lostCount} lost ·{' '}
            {resolvedCount > 0 ? `${accuracy.toFixed(1)}% verified accuracy` : 'Awaiting resolution'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['ALL', 'WON', 'LOST', 'PENDING'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setFilter(opt)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === opt
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {opt === 'ALL'
                  ? 'All'
                  : opt === 'WON'
                    ? 'Won'
                    : opt === 'LOST'
                      ? 'Lost'
                      : 'Pending'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClear}
            disabled={entries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto mt-2">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 pr-3">Time (UTC)</th>
              <th className="py-3 px-3">Market</th>
              <th className="py-3 px-3">Signal</th>
              <th className="py-3 px-3">Pattern</th>
              <th className="py-3 px-3 text-right">Conf.</th>
              <th className="py-3 px-3 text-right">Entry Tick</th>
              <th className="py-3 px-3 text-right">Next Tick</th>
              <th className="py-3 pl-3 text-right">Outcome</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400">
                  No signals in this view yet. Run an AI scan to log and verify live next-tick signals.
                </td>
              </tr>
            ) : (
              filtered.map((entry) => (
                <tr key={entry.id} className="h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {entry.createdAtIso.slice(11, 19)}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {entry.symbol}
                  </td>
                  <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                    <span
                      className={
                        entry.direction === 'OVER'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-blue-600 dark:text-blue-400'
                      }
                    >
                      {entry.direction} {entry.barrier}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-slate-700 dark:text-slate-300 max-w-xs truncate">
                    {entry.patternName}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {entry.confidence.toFixed(0)}%
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {entry.entryQuote} ({entry.entryDigit})
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {entry.exitQuote !== undefined
                      ? `${entry.exitQuote} (${entry.exitDigit})`
                      : 'Awaiting tick'}
                  </td>
                  <td
                    className={`py-2 pl-3 text-right font-mono font-semibold whitespace-nowrap ${
                      entry.status === 'WON'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : entry.status === 'LOST'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {entry.status === 'WON'
                      ? 'Won'
                      : entry.status === 'LOST'
                        ? 'Lost'
                        : 'Pending'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
