import { RefreshCw, AlertTriangle, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import type { AiSignalResponse, BarrierEdge } from '../types/deriv';

interface AiSignalPanelProps {
  symbolName: string;
  symbol: string;
  tickCount: number;
  isAnalyzing: boolean;
  error: string | null;
  signal: AiSignalResponse | null;
  topBarrier: BarrierEdge | null;
  onRunScan: () => void;
  onSelectBarrier: (barrier: number) => void;
}

export function AiSignalPanel({
  symbolName,
  symbol,
  tickCount,
  isAnalyzing,
  error,
  signal,
  topBarrier,
  onRunScan,
  onSelectBarrier,
}: AiSignalPanelProps) {
  const primary = signal?.primarySignal;
  const secondary = signal?.secondarySignal;
  const isOver = primary?.direction === 'OVER';

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 text-balance">
            AI Pattern Signal Synthesis
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {symbolName} ({symbol}) · {tickCount} live ticks buffered
            {signal ? ` · ${signal.marketRegime}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onRunScan}
          disabled={isAnalyzing || tickCount < 15}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
          <span>{isAnalyzing ? 'Analyzing Ticks...' : 'Analyze Live Feed'}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 p-4 rounded-lg border border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30 flex items-start justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-red-900 dark:text-red-200">
                AI analysis request failed
              </p>
              <p className="text-xs text-red-700 dark:text-red-300 mt-1">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRunScan}
            className="px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 border border-red-300 dark:border-red-800 rounded-md hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {isAnalyzing && !signal && (
        <div className="mt-6 space-y-4 animate-pulse">
          <div className="flex items-baseline justify-between gap-4">
            <div className="h-10 w-44 bg-slate-200 dark:bg-slate-800 rounded-md" />
            <div className="h-8 w-28 bg-slate-200 dark:bg-slate-800 rounded-md" />
          </div>
          <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-16 w-full bg-slate-100 dark:bg-slate-800/70 rounded-md" />
        </div>
      )}

      {!isAnalyzing && !signal && !error && (
        <div className="mt-6 py-8 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {tickCount < 15
              ? 'Waiting for Deriv live tick history stream...'
              : 'Live tick buffer ready for quantitative AI pattern detection.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
            {topBarrier
              ? `Current quantitative leader: ${topBarrier.direction} ${topBarrier.barrier} (${topBarrier.winRateWindow}% observed vs ${topBarrier.baselineProb}% baseline).`
              : 'Connecting to Deriv WebSocket API to collect raw quote ticks.'}
          </p>
        </div>
      )}

      {signal && primary && (
        <div className="mt-6">
          {/* Primary Signal Hero Row */}
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Primary High-Probability Signal · {primary.patternName}
              </div>
              <div className="mt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSelectBarrier(primary.barrier)}
                  className={`inline-flex items-center gap-2 text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight cursor-pointer hover:opacity-85 transition-opacity ${
                    isOver
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-blue-600 dark:text-blue-400'
                  }`}
                  title="Focus chart on this barrier digit"
                >
                  {isOver ? (
                    <ArrowUpRight className="w-7 h-7 shrink-0" />
                  ) : (
                    <ArrowDownRight className="w-7 h-7 shrink-0" />
                  )}
                  <span>
                    {primary.direction} {primary.barrier}
                  </span>
                </button>
              </div>
              <p className="mt-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                Trigger: {primary.triggerCondition}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-6 text-right font-mono tabular-nums">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Confidence</div>
                <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {primary.confidence.toFixed(0)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Observed</div>
                <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {primary.empiricalWinRate.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Edge vs Base</div>
                <div
                  className={`text-2xl font-semibold mt-1 ${
                    primary.edgeDelta >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {primary.edgeDelta >= 0 ? '+' : ''}
                  {primary.edgeDelta.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {primary.rationale}
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Risk Note: {primary.riskWarning}
            </p>
          </div>

          {/* Secondary Setup Row */}
          {secondary && (
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-slate-500 dark:text-slate-400">
                    Secondary Setup
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() => onSelectBarrier(secondary.barrier)}
                    className={`font-mono font-semibold tabular-nums hover:underline cursor-pointer ${
                      secondary.direction === 'OVER'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {secondary.direction} {secondary.barrier}
                  </button>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {secondary.confidence.toFixed(0)}% conf / {secondary.empiricalWinRate.toFixed(1)}% obs
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-600 dark:text-slate-400">{secondary.patternName}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {secondary.rationale}
                </p>
              </div>
              <div className="text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                {signal.regimeSummary}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
