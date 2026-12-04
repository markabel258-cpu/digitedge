import { Download } from 'lucide-react';
import type { RawTick } from '../types/deriv';

interface LiveTickTapeProps {
  ticks: RawTick[];
  symbol: string;
  selectedBarrier: number;
  compact?: boolean;
}

function formatUtcTime(epoch: number): string {
  const date = new Date(epoch * 1000);
  return date.toISOString().slice(11, 19);
}

export function LiveTickTape({
  ticks,
  symbol,
  selectedBarrier,
  compact = true,
}: LiveTickTapeProps) {
  const ribbonTicks = ticks.slice(-30);
  const tableTicks = ticks.slice(compact ? -14 : -60).reverse();

  const handleExportCsv = () => {
    if (ticks.length === 0) return;
    const header = 'epoch,utc_time,symbol,quote,last_digit,delta\n';
    const rows = ticks
      .map(
        (t) =>
          `${t.epoch},${formatUtcTime(t.epoch)},${symbol},${t.formattedQuote},${t.lastDigit},${t.delta}`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `deriv_${symbol}_ticks.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Raw Deriv Tick Stream
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Last 30 digits · Barrier {selectedBarrier}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={ticks.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Live Digit Sequence Ribbon */}
      <div className="py-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap gap-1.5 font-mono tabular-nums">
          {ribbonTicks.length === 0 ? (
            <span className="text-xs text-slate-400 dark:text-slate-500">
              Awaiting ticks from Deriv WebSocket...
            </span>
          ) : (
            ribbonTicks.map((t, idx) => {
              const isLatest = idx === ribbonTicks.length - 1;
              const isOver = t.lastDigit > selectedBarrier;
              const isUnder = t.lastDigit < selectedBarrier;

              const cellClass = isOver
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70'
                : isUnder
                  ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70'
                  : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

              return (
                <span
                  key={`${t.epoch}-${idx}`}
                  title={`${formatUtcTime(t.epoch)} · ${t.formattedQuote}`}
                  className={`w-7 h-7 inline-flex items-center justify-center rounded-md border text-xs font-semibold ${cellClass} ${
                    isLatest ? 'ring-2 ring-slate-900 dark:ring-white' : ''
                  }`}
                >
                  {t.lastDigit}
                </span>
              );
            })
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/80 inline-block" />
            <span>Over (&gt;{selectedBarrier})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-600/80 inline-block" />
            <span>Under (&lt;{selectedBarrier})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-400/80 inline-block" />
            <span>Equal (={selectedBarrier})</span>
          </span>
        </div>
      </div>

      {/* Raw Quote Tape Table */}
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <th className="py-2 pr-3">UTC</th>
              <th className="py-2 px-2 text-right">Raw Quote</th>
              <th className="py-2 px-2 text-right">Digit</th>
              <th className="py-2 pl-2 text-right">Zone</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums text-xs">
            {tableTicks.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-slate-400 font-sans">
                  No raw ticks received yet.
                </td>
              </tr>
            ) : (
              tableTicks.map((tick, idx) => {
                const quotePrefix = tick.formattedQuote.slice(0, -1);
                const quoteLast = tick.formattedQuote.slice(-1);
                const zone =
                  tick.lastDigit > selectedBarrier
                    ? 'OVER'
                    : tick.lastDigit < selectedBarrier
                      ? 'UNDER'
                      : 'EQUAL';

                return (
                  <tr
                    key={`${tick.epoch}-${idx}`}
                    className="h-9 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-1.5 pr-3 text-slate-500 dark:text-slate-400">
                      {formatUtcTime(tick.epoch)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                      <span>{quotePrefix}</span>
                      <span className="font-bold text-slate-900 dark:text-white underline decoration-slate-400 dark:decoration-slate-500 underline-offset-2">
                        {quoteLast}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                      {tick.lastDigit}
                    </td>
                    <td
                      className={`py-1.5 pl-2 text-right font-medium ${
                        zone === 'OVER'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : zone === 'UNDER'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {zone}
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
