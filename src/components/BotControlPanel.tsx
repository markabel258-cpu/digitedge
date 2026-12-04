import { useMemo, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Download,
  SlidersHorizontal,
  Zap,
  Trash2,
} from 'lucide-react';
import type {
  AiSignalResponse,
  BotBacktestResult,
  BotCandidateSignal,
  BotConfig,
  BotRunStatus,
  BotTrade,
  RawTick,
} from '../types/deriv';
import {
  BOT_STRATEGY_PRESETS,
  backtestBotStrategies,
  generateDerivBotXml,
} from '../utils/botEngine';

interface BotControlPanelProps {
  symbol: string;
  symbolName: string;
  ticks: RawTick[];
  windowSize: number;
  config: BotConfig;
  runStatus: BotRunStatus;
  trades: BotTrade[];
  latestEvaluation: BotCandidateSignal | null;
  nextStake: number;
  recoveryStep: number;
  liveQuotesCount: number;
  aiSignal: AiSignalResponse | null;
  onUpdateConfig: (patch: Partial<BotConfig>) => void;
  onToggleRun: () => void;
  onResetSession: () => void;
  onClearTrades: () => void;
  onSelectBarrier: (barrier: number) => void;
}

type TradeFilter = 'ALL' | 'WON' | 'LOST' | 'PENDING';

function formatRunStatusLabel(status: BotRunStatus): string {
  switch (status) {
    case 'running':
      return 'Running on Live Ticks';
    case 'stopped_tp':
      return 'Stopped · Take Profit Reached';
    case 'stopped_sl':
      return 'Stopped · Stop Loss Guard';
    case 'stopped_max':
      return 'Stopped · Max Trades Reached';
    default:
      return 'Standby';
  }
}

export function BotControlPanel({
  symbol,
  symbolName,
  ticks,
  windowSize,
  config,
  runStatus,
  trades,
  latestEvaluation,
  nextStake,
  recoveryStep,
  liveQuotesCount,
  aiSignal,
  onUpdateConfig,
  onToggleRun,
  onResetSession,
  onClearTrades,
  onSelectBarrier,
}: BotControlPanelProps) {
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('ALL');
  const [backtestResults, setBacktestResults] = useState<BotBacktestResult[] | null>(null);

  const isRunning = runStatus === 'running';

  const resolvedTrades = useMemo(
    () => trades.filter((t) => t.status !== 'PENDING'),
    [trades],
  );
  const wonTrades = useMemo(
    () => resolvedTrades.filter((t) => t.status === 'WON'),
    [resolvedTrades],
  );
  const lostTrades = useMemo(
    () => resolvedTrades.filter((t) => t.status === 'LOST'),
    [resolvedTrades],
  );

  const sessionPnl = useMemo(
    () => Number(resolvedTrades.reduce((acc, t) => acc + t.pnl, 0).toFixed(2)),
    [resolvedTrades],
  );

  const grossProfit = useMemo(
    () => wonTrades.reduce((acc, t) => acc + t.pnl, 0),
    [wonTrades],
  );
  const grossLoss = useMemo(
    () => lostTrades.reduce((acc, t) => acc + Math.abs(t.pnl), 0),
    [lostTrades],
  );
  const profitFactor =
    grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 9.99 : 0;

  const winRate =
    resolvedTrades.length > 0 ? (wonTrades.length / resolvedTrades.length) * 100 : 0;

  const equityPoints = useMemo(() => {
    const ordered = [...resolvedTrades].reverse();
    const pts = [0];
    for (const t of ordered) {
      pts.push(t.balanceAfter);
    }
    return pts;
  }, [resolvedTrades]);

  const maxDrawdown = useMemo(() => {
    let peak = 0;
    let maxDd = 0;
    for (const val of equityPoints) {
      if (val > peak) peak = val;
      const dd = peak - val;
      if (dd > maxDd) maxDd = dd;
    }
    return Number(maxDd.toFixed(2));
  }, [equityPoints]);

  const computedBacktest = useMemo(() => {
    if (backtestResults) return backtestResults;
    if (ticks.length < 60) return [];
    return backtestBotStrategies(ticks, config, windowSize, aiSignal);
  }, [backtestResults, ticks, config, windowSize, aiSignal]);

  const handleRunBacktest = () => {
    if (ticks.length < 40) return;
    const results = backtestBotStrategies(ticks, config, windowSize, aiSignal);
    setBacktestResults(results);
  };

  const handleApplyStrategy = (patch: Partial<BotConfig>) => {
    onUpdateConfig(patch);
  };

  const handleExportXml = () => {
    const dir = latestEvaluation?.direction ?? 'UNDER';
    const bar = latestEvaluation?.barrier ?? 7;
    const xml = generateDerivBotXml(symbol, dir, bar, config);
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `digitedge_${symbol}_${config.strategy}.xml`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportTradesCsv = () => {
    if (trades.length === 0) return;
    const header =
      'trade_no,utc_time,symbol,strategy,setup,stake,payout_mult,ev_pct,entry_digit,exit_digit,status,pnl,balance_after\n';
    const rows = trades
      .map(
        (t) =>
          `${t.tradeNumber},${t.createdAtIso.slice(11, 19)},${t.symbol},${t.strategy},${t.direction}_${t.barrier},${t.stake.toFixed(2)},${t.payoutMultiplier.toFixed(3)},${t.expectedValuePct.toFixed(2)},${t.entryDigit},${t.exitDigit ?? ''},${t.status},${t.pnl.toFixed(2)},${t.balanceAfter.toFixed(2)}`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `digitedge_bot_trades_${symbol}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const filteredTrades = trades.filter((t) => {
    if (tradeFilter === 'ALL') return true;
    return t.status === tradeFilter;
  });

  // SVG Equity Curve Geometry
  const svgWidth = 560;
  const svgHeight = 148;
  const padX = 12;
  const padY = 14;
  const minEq = Math.min(0, ...equityPoints);
  const maxEq = Math.max(0.5, ...equityPoints);
  const eqRange = Math.max(1, maxEq - minEq);

  const mapX = (idx: number) =>
    equityPoints.length <= 1
      ? padX
      : padX + (idx / (equityPoints.length - 1)) * (svgWidth - padX * 2);
  const mapY = (val: number) =>
    svgHeight - padY - ((val - minEq) / eqRange) * (svgHeight - padY * 2);

  const zeroY = mapY(0);
  const polylinePts = equityPoints
    .map((val, idx) => `${mapX(idx).toFixed(1)},${mapY(val).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Control Header & Session Metrics */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 text-balance">
              Quantitative Auto-Execution Bot
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {symbolName} ({symbol}) · {formatRunStatusLabel(runStatus)} ·{' '}
              {liveQuotesCount > 0 ? 'Live Deriv Proposal Payouts' : 'Calibrated 97.2% RTP Payouts'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleRun}
              disabled={!isRunning && ticks.length < 30}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isRunning
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {isRunning ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Bot</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Start Live Bot</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onResetSession}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Run</span>
            </button>

            <button
              type="button"
              onClick={handleExportXml}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Deriv XML</span>
            </button>
          </div>
        </div>

        {/* 4-Column Session KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-5">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Session Net P&amp;L</div>
            <div
              className={`mt-1 text-2xl font-mono font-semibold tabular-nums ${
                sessionPnl > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : sessionPnl < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {sessionPnl >= 0 ? '+' : '-'}${Math.abs(sessionPnl).toFixed(2)}
            </div>
            <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              TP +${config.takeProfit.toFixed(2)} · SL -${config.stopLoss.toFixed(2)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate &amp; Record</div>
            <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {resolvedTrades.length > 0 ? `${winRate.toFixed(1)}%` : '—'}
            </div>
            <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {wonTrades.length}W · {lostTrades.length}L · {resolvedTrades.length}/{config.maxTradesPerRun} trades
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Profit Factor &amp; Drawdown</div>
            <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {resolvedTrades.length > 0 ? profitFactor.toFixed(2) : '—'}
            </div>
            <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Max DD ${maxDrawdown.toFixed(2)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Queued Stake Sizing</div>
            <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              ${nextStake.toFixed(2)}
            </div>
            <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {config.stakeMode === 'flat'
                ? 'Flat Stake'
                : config.stakeMode === 'smart_recovery'
                  ? `Recovery Step ${recoveryStep}/${config.maxRecoverySteps}`
                  : `Compound Step ${recoveryStep}/${config.maxRecoverySteps}`}
            </div>
          </div>
        </div>
      </section>

      {/* Live Tick Gate + Equity Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Sub-ms Tick Gate Monitor */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Real-Time Tick Gate
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                &lt;1ms local scan
              </span>
            </div>

            {latestEvaluation ? (
              <div className="mt-4 space-y-4">
                <div className="flex items-baseline justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => onSelectBarrier(latestEvaluation.barrier)}
                    className={`text-2xl font-bold font-mono tabular-nums hover:underline cursor-pointer ${
                      latestEvaluation.direction === 'OVER'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {latestEvaluation.direction} {latestEvaluation.barrier}
                  </button>
                  <span
                    className={`text-xs font-mono font-semibold tabular-nums ${
                      latestEvaluation.shouldEnter
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {latestEvaluation.shouldEnter ? 'ENTRY ARMED' : 'FILTERING'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Est. Win</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {latestEvaluation.estWinProb.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Net Payout</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      +{(latestEvaluation.payoutMultiplier * 100).toFixed(0)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Expected EV</div>
                    <div
                      className={`text-sm font-semibold mt-0.5 ${
                        latestEvaluation.expectedValuePct >= config.minEdgePct
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {latestEvaluation.expectedValuePct >= 0 ? '+' : ''}
                      {latestEvaluation.expectedValuePct.toFixed(2)}%
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Loss Streak</div>
                    <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                      {latestEvaluation.currentLosingStreak} / {config.minLosingStreak} min
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Markov Bias</div>
                    <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                      {latestEvaluation.markovEdge >= 0 ? '+' : ''}
                      {latestEvaluation.markovEdge.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">25t Drift</div>
                    <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                      {latestEvaluation.recent25Edge >= 0 ? '+' : ''}
                      {latestEvaluation.recent25Edge.toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-400">
                Buffering 30 live Deriv ticks to initialize tick gate...
              </div>
            )}
          </div>

          {latestEvaluation && (
            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 font-mono">
              {latestEvaluation.reason}
            </div>
          )}
        </section>

        {/* Live Equity Curve */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Session Equity Curve
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Cumulative realized P&amp;L across {resolvedTrades.length} settled contracts
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              High ${Math.max(0, ...equityPoints).toFixed(2)} · Low ${Math.min(0, ...equityPoints).toFixed(2)}
            </span>
          </div>

          <div className="mt-4 w-full">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-36 overflow-visible"
              role="img"
              aria-label="Bot session equity curve"
            >
              <line
                x1={padX}
                x2={svgWidth - padX}
                y1={zeroY}
                y2={zeroY}
                stroke="currentColor"
                strokeDasharray="4 4"
                className="text-slate-300 dark:text-slate-700"
              />
              {equityPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.25"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylinePts}
                  className={
                    sessionPnl >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }
                />
              )}
              {equityPoints.map((val, idx) => (
                <circle
                  key={idx}
                  cx={mapX(idx)}
                  cy={mapY(val)}
                  r={idx === equityPoints.length - 1 ? 3.5 : 2}
                  fill="currentColor"
                  className={
                    val >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }
                />
              ))}
            </svg>
          </div>
        </section>
      </div>

      {/* 500-Tick Backtest & Strategy Optimizer */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              500-Tick Walk-Forward Strategy Optimizer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Zero-lookahead simulation on the live {ticks.length}-tick buffer using current stake &amp; payout curve
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleRunBacktest}
              disabled={ticks.length < 40}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Re-Run Backtest</span>
            </button>
            {computedBacktest.length > 0 && (
              <button
                type="button"
                onClick={() => handleApplyStrategy(computedBacktest[0].recommendedConfig)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Apply Top Strategy ({computedBacktest[0].label})
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto mt-2">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pr-4">Strategy</th>
                <th className="py-3 px-3 text-right">Trades</th>
                <th className="py-3 px-3 text-right">Win Rate</th>
                <th className="py-3 px-3 text-right">Avg EV</th>
                <th className="py-3 px-3 text-right">Profit Factor</th>
                <th className="py-3 px-3 text-right">Max DD</th>
                <th className="py-3 px-3 text-right">Sim Net P&amp;L</th>
                <th className="py-3 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {computedBacktest.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Waiting for at least 60 Deriv ticks to benchmark strategies...
                  </td>
                </tr>
              ) : (
                computedBacktest.map((row) => {
                  const isActive = config.strategy === row.strategy;
                  return (
                    <tr
                      key={row.strategy}
                      className={`h-11 ${
                        isActive
                          ? 'bg-slate-50 dark:bg-slate-800/60'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <td className="py-2 pr-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.label}
                          {isActive && (
                            <span className="ml-2 text-[11px] font-normal text-blue-600 dark:text-blue-400">
                              · Active
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md truncate">
                          {row.description}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.totalTrades} ({row.wins}W/{row.losses}L)
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {row.totalTrades > 0 ? `${row.winRate.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.totalTrades > 0 ? `+${row.avgEvPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {row.totalTrades > 0 ? row.profitFactor.toFixed(2) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        ${row.maxDrawdown.toFixed(2)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                          row.netPnl > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.netPnl < 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {row.netPnl >= 0 ? '+' : '-'}${Math.abs(row.netPnl).toFixed(2)}
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleApplyStrategy(row.recommendedConfig)}
                          className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          {isActive ? 'Selected' : 'Use'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Risk & Strategy Parameters */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Execution &amp; Risk Parameters
          </h2>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
          <div>
            <label
              htmlFor="bot-strategy"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Strategy Mode
            </label>
            <select
              id="bot-strategy"
              value={config.strategy}
              onChange={(e) => {
                const preset = BOT_STRATEGY_PRESETS.find((p) => p.id === e.target.value);
                onUpdateConfig({
                  strategy: e.target.value as BotConfig['strategy'],
                  ...(preset?.defaultConfig ?? {}),
                });
              }}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              {BOT_STRATEGY_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="bot-stake-mode"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Stake Sizing
            </label>
            <select
              id="bot-stake-mode"
              value={config.stakeMode}
              onChange={(e) =>
                onUpdateConfig({ stakeMode: e.target.value as BotConfig['stakeMode'] })
              }
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <option value="smart_recovery">Smart Recovery (Capped)</option>
              <option value="flat">Flat Stake (Safest)</option>
              <option value="anti_martingale">Anti-Martingale Compound</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="bot-base-stake"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Base Stake ($)
            </label>
            <input
              id="bot-base-stake"
              type="number"
              min={0.35}
              step={0.25}
              value={config.baseStake}
              onChange={(e) =>
                onUpdateConfig({ baseStake: Math.max(0.35, Number(e.target.value) || 0.35) })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-recovery-mult"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Recovery Factor (x)
            </label>
            <input
              id="bot-recovery-mult"
              type="number"
              min={1}
              max={3.5}
              step={0.05}
              value={config.recoveryFactor}
              onChange={(e) =>
                onUpdateConfig({
                  recoveryFactor: Math.max(1, Math.min(3.5, Number(e.target.value) || 1.5)),
                })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-recovery-cap"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Max Recovery Steps
            </label>
            <input
              id="bot-recovery-cap"
              type="number"
              min={1}
              max={6}
              step={1}
              value={config.maxRecoverySteps}
              onChange={(e) =>
                onUpdateConfig({
                  maxRecoverySteps: Math.max(1, Math.min(6, Math.round(Number(e.target.value) || 2))),
                })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-min-ev"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Min EV Gate (%)
            </label>
            <input
              id="bot-min-ev"
              type="number"
              min={-5}
              max={15}
              step={0.5}
              value={config.minEdgePct}
              onChange={(e) =>
                onUpdateConfig({ minEdgePct: Number(e.target.value) || 0 })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-min-streak"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Min Loss Streak
            </label>
            <input
              id="bot-min-streak"
              type="number"
              min={0}
              max={6}
              step={1}
              value={config.minLosingStreak}
              onChange={(e) =>
                onUpdateConfig({
                  minLosingStreak: Math.max(0, Math.min(6, Math.round(Number(e.target.value) || 0))),
                })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-tp"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Take Profit ($)
            </label>
            <input
              id="bot-tp"
              type="number"
              min={1}
              step={1}
              value={config.takeProfit}
              onChange={(e) =>
                onUpdateConfig({ takeProfit: Math.max(1, Number(e.target.value) || 10) })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-sl"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Stop Loss ($)
            </label>
            <input
              id="bot-sl"
              type="number"
              min={1}
              step={1}
              value={config.stopLoss}
              onChange={(e) =>
                onUpdateConfig({ stopLoss: Math.max(1, Number(e.target.value) || 10) })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bot-max-trades"
              className="block font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Max Trades / Run
            </label>
            <input
              id="bot-max-trades"
              type="number"
              min={5}
              max={200}
              step={5}
              value={config.maxTradesPerRun}
              onChange={(e) =>
                onUpdateConfig({
                  maxTradesPerRun: Math.max(5, Math.min(200, Math.round(Number(e.target.value) || 40))),
                })
              }
              className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Bot Execution Trade Log */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Bot Execution Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Real-time next-tick contract settlements · {trades.length} executed
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['ALL', 'WON', 'LOST', 'PENDING'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setTradeFilter(opt)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tradeFilter === opt
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {opt === 'ALL' ? 'All' : opt === 'WON' ? 'Won' : opt === 'LOST' ? 'Lost' : 'Pending'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportTradesCsv}
              disabled={trades.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={onClearTrades}
              disabled={trades.length === 0}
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
                <th className="py-3 pr-3">#</th>
                <th className="py-3 px-3">UTC</th>
                <th className="py-3 px-3">Contract</th>
                <th className="py-3 px-3 text-right">Stake</th>
                <th className="py-3 px-3 text-right">EV</th>
                <th className="py-3 px-3 text-right">Entry → Exit</th>
                <th className="py-3 px-3 text-right">Trade P&amp;L</th>
                <th className="py-3 pl-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {filteredTrades.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Press Start Live Bot to execute automated EV-gated contracts on incoming Deriv ticks.
                  </td>
                </tr>
              ) : (
                filteredTrades.map((t) => (
                  <tr key={t.id} className="h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {t.tradeNumber}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {t.createdAtIso.slice(11, 19)}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          t.direction === 'OVER'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }
                      >
                        {t.direction} {t.barrier}
                      </span>
                      <span className="ml-2 font-sans font-normal text-[11px] text-slate-500 dark:text-slate-400">
                        {t.symbol}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      ${t.stake.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      +{t.expectedValuePct.toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {t.entryDigit} → {t.exitDigit !== undefined ? t.exitDigit : '…'}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                        t.status === 'WON'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : t.status === 'LOST'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {t.status === 'PENDING'
                        ? 'Pending'
                        : `${t.pnl >= 0 ? '+' : '-'}$${Math.abs(t.pnl).toFixed(2)}`}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      ${t.balanceAfter.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
