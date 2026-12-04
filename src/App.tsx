import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sun, Moon, Settings2, RotateCw, AlertCircle, Play, Square } from 'lucide-react';
import { DerivStreamClient } from './services/derivWs';
import {
  DERIV_MARKETS,
  computeBarrierMatrix,
  computeDigitStats,
  computeMarkovMatrix,
  isBarrierWin,
} from './utils/digitAnalytics';
import {
  DEFAULT_BOT_CONFIG,
  buildLocalQuantSignal,
  computeNextStake,
  evaluateTickForBot,
} from './utils/botEngine';
import type {
  AiSignalResponse,
  BotConfig,
  BotRunStatus,
  BotTrade,
  DerivConnectionStatus,
  DerivMarket,
  RawTick,
  SignalLedgerEntry,
} from './types/deriv';
import { AiSignalPanel } from './components/AiSignalPanel';
import { DigitHistogram } from './components/DigitHistogram';
import { LiveTickTape } from './components/LiveTickTape';
import { BarrierMatrix } from './components/BarrierMatrix';
import { MarkovPanel } from './components/MarkovPanel';
import { SignalLedger } from './components/SignalLedger';
import { BotControlPanel } from './components/BotControlPanel';

type WorkspaceTab = 'overview' | 'bot' | 'matrix' | 'tape' | 'ledger';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [isDark, setIsDark] = useState<boolean>(false);

  // Deriv live feed state
  const [markets, setMarkets] = useState<DerivMarket[]>(DERIV_MARKETS);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('R_100');
  const [appId, setAppId] = useState<string>('');
  const [draftAppId, setDraftAppId] = useState<string>('');
  const [showConnConfig, setShowConnConfig] = useState<boolean>(false);

  const [wsStatus, setWsStatus] = useState<DerivConnectionStatus>('connecting');
  const [wsMessage, setWsMessage] = useState<string>('Initializing Deriv WebSocket...');
  const [ticks, setTicks] = useState<RawTick[]>([]);
  const [pipSize, setPipSize] = useState<number>(2);

  // Quantitative workspace controls
  const [selectedBarrier, setSelectedBarrier] = useState<number>(5);
  const [windowSize, setWindowSize] = useState<number>(250);
  const [autoScanInterval, setAutoScanInterval] = useState<0 | 5 | 10 | 15>(0);

  // AI Signal state
  const [aiSignal, setAiSignal] = useState<AiSignalResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [ledger, setLedger] = useState<SignalLedgerEntry[]>([]);

  // Quantitative Bot state
  const [botConfig, setBotConfig] = useState<BotConfig>(DEFAULT_BOT_CONFIG);
  const [botRunStatus, setBotRunStatus] = useState<BotRunStatus>('idle');
  const [botTrades, setBotTrades] = useState<BotTrade[]>([]);
  const [nextStake, setNextStake] = useState<number>(DEFAULT_BOT_CONFIG.baseStake);
  const [recoveryStep, setRecoveryStep] = useState<number>(0);
  const [liveQuotesBySymbol, setLiveQuotesBySymbol] = useState<Record<string, Record<string, number>>>({});

  const clientRef = useRef<DerivStreamClient | null>(null);
  const ticksRef = useRef<RawTick[]>([]);
  const selectedSymbolRef = useRef<string>(selectedSymbol);
  const selectedBarrierRef = useRef<number>(selectedBarrier);
  const windowSizeRef = useRef<number>(windowSize);
  const hasAutoScannedSymbolRef = useRef<string | null>(null);
  const ticksSinceLastScanRef = useRef<number>(0);
  const autoScanIntervalRef = useRef<0 | 5 | 10 | 15>(autoScanInterval);
  const isAnalyzingRef = useRef<boolean>(isAnalyzing);
  const aiSignalRef = useRef<AiSignalResponse | null>(aiSignal);

  const botConfigRef = useRef<BotConfig>(botConfig);
  const botRunStatusRef = useRef<BotRunStatus>(botRunStatus);
  const botTradesRef = useRef<BotTrade[]>(botTrades);
  const botBalanceRef = useRef<number>(0);
  const botLastWonRef = useRef<boolean | null>(null);
  const botRecoveryStepRef = useRef<number>(0);
  const botNextStakeRef = useRef<number>(DEFAULT_BOT_CONFIG.baseStake);
  const botCooldownRef = useRef<number>(0);
  const liveQuotesRef = useRef<Record<string, number>>({});

  selectedSymbolRef.current = selectedSymbol;
  selectedBarrierRef.current = selectedBarrier;
  windowSizeRef.current = windowSize;
  autoScanIntervalRef.current = autoScanInterval;
  isAnalyzingRef.current = isAnalyzing;
  aiSignalRef.current = aiSignal;
  botConfigRef.current = botConfig;
  botRunStatusRef.current = botRunStatus;
  botTradesRef.current = botTrades;
  liveQuotesRef.current = liveQuotesBySymbol[selectedSymbol] ?? {};

  const activeMarket = useMemo(
    () => markets.find((m) => m.symbol === selectedSymbol) ?? DERIV_MARKETS[0],
    [markets, selectedSymbol],
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Derived quantitative analytics from real Deriv ticks
  const digitStats = useMemo(() => computeDigitStats(ticks, windowSize), [ticks, windowSize]);
  const barrierMatrix = useMemo(() => computeBarrierMatrix(ticks, windowSize), [ticks, windowSize]);
  const markovMatrix = useMemo(() => computeMarkovMatrix(ticks), [ticks]);

  const latestTick = ticks.length > 0 ? ticks[ticks.length - 1] : null;
  const currentLastDigit = latestTick ? latestTick.lastDigit : null;
  const topBarrier = barrierMatrix.length > 0 ? barrierMatrix[0] : null;

  const activeLiveQuotes = useMemo(
    () => liveQuotesBySymbol[selectedSymbol] ?? {},
    [liveQuotesBySymbol, selectedSymbol],
  );
  const liveQuotesCount = Object.keys(activeLiveQuotes).length;

  const latestBotEvaluation = useMemo(
    () => evaluateTickForBot(ticks, botConfig, windowSize, aiSignal, activeLiveQuotes),
    [ticks, botConfig, windowSize, aiSignal, activeLiveQuotes],
  );

  const runAiAnalysis = useCallback(async (overrideTicks?: RawTick[]) => {
    const liveTicks = overrideTicks ?? ticksRef.current;
    if (liveTicks.length < 15 || isAnalyzingRef.current) return;

    const currentSym = selectedSymbolRef.current;
    const marketMeta = DERIV_MARKETS.find((m) => m.symbol === currentSym) ?? DERIV_MARKETS[0];
    const winSize = windowSizeRef.current;
    const barrier = selectedBarrierRef.current;

    const stats = computeDigitStats(liveTicks, winSize);
    const matrix = computeBarrierMatrix(liveTicks, winSize);
    const markov = computeMarkovMatrix(liveTicks);
    const lastTick = liveTicks[liveTicks.length - 1];
    const currentMarkov = markov.find((m) => m.afterDigit === lastTick.lastDigit);

    setIsAnalyzing(true);
    setAiError(null);
    ticksSinceLastScanRef.current = 0;

    try {
      const response = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: currentSym,
          symbolName: marketMeta.displayName,
          pipSize: lastTick.pipSize,
          windowSize: Math.min(winSize, liveTicks.length),
          selectedBarrier: barrier,
          currentLastDigit: lastTick.lastDigit,
          recentTicks: liveTicks.slice(-120).map((t) => ({
            epoch: t.epoch,
            formattedQuote: t.formattedQuote,
            lastDigit: t.lastDigit,
          })),
          digitStats: stats,
          topBarrierSetups: matrix.slice(0, 8),
          markovForCurrentDigit: currentMarkov,
        }),
      });

      const rawText = await response.text();
      const contentType = response.headers.get('content-type') ?? '';
      const looksLikeHtml =
        rawText.trimStart().startsWith('<') || contentType.includes('text/html');

      let result: AiSignalResponse;
      if (looksLikeHtml) {
        // Backend API was bypassed (e.g. static preview or restarting server);
        // synthesize signal deterministically from real live Deriv tick analytics.
        result = buildLocalQuantSignal(
          stats,
          matrix,
          currentMarkov,
          lastTick.lastDigit,
          lastTick.epoch,
          Math.min(winSize, liveTicks.length),
        );
      } else {
        let payload: unknown = null;
        try {
          payload = JSON.parse(rawText);
        } catch {
          throw new Error(
            `AI endpoint returned an unreadable response (HTTP ${response.status}).`,
          );
        }
        if (!response.ok) {
          const errMsg =
            payload && typeof payload === 'object' && 'error' in payload
              ? String((payload as { error?: unknown }).error ?? '')
              : '';
          throw new Error(errMsg || `Server responded with status ${response.status}`);
        }
        result = payload as AiSignalResponse;
      }

      setAiSignal(result);
      setSelectedBarrier(result.primarySignal.barrier);

      const newEntry: SignalLedgerEntry = {
        id: `${currentSym}-${lastTick.epoch}-${Date.now()}`,
        symbol: currentSym,
        symbolName: marketMeta.displayName,
        createdAtIso: new Date().toISOString(),
        entryEpoch: lastTick.epoch,
        entryQuote: lastTick.formattedQuote,
        entryDigit: lastTick.lastDigit,
        direction: result.primarySignal.direction,
        barrier: result.primarySignal.barrier,
        confidence: result.primarySignal.confidence,
        patternName: result.primarySignal.patternName,
        empiricalWinRate: result.primarySignal.empiricalWinRate,
        rationale: result.primarySignal.rationale,
        status: 'PENDING',
      };

      setLedger((prev) => [newEntry, ...prev].slice(0, 100));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI pattern analysis service.';
      setAiError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  }, []);

  // Connect & manage Deriv WebSocket stream
  useEffect(() => {
    const client = new DerivStreamClient({
      onStatusChange: (status, message) => {
        setWsStatus(status);
        if (message) setWsMessage(message);
      },
      onActiveSymbols: (symbols) => {
        setMarkets((prev) =>
          prev.map((m) => {
            const match = symbols.find((s) => s.symbol === m.symbol);
            return match
              ? { ...m, displayName: match.displayName, defaultPipSize: match.pipSize }
              : m;
          }),
        );
      },
      onProposalQuote: (symbol, key, netMultiplier) => {
        setLiveQuotesBySymbol((prev) => ({
          ...prev,
          [symbol]: {
            ...(prev[symbol] ?? {}),
            [key]: netMultiplier,
          },
        }));
      },
      onHistory: (symbol, historyTicks, resolvedPip) => {
        if (symbol !== selectedSymbolRef.current) return;
        ticksRef.current = historyTicks;
        setTicks(historyTicks);
        setPipSize(resolvedPip);

        client.requestProposalQuotes(symbol);

        if (hasAutoScannedSymbolRef.current !== symbol && historyTicks.length >= 20) {
          hasAutoScannedSymbolRef.current = symbol;
          void runAiAnalysis(historyTicks);
        }
      },
      onTick: (symbol, tick) => {
        if (symbol !== selectedSymbolRef.current) return;
        const nextTicks = [...ticksRef.current.slice(-499), tick];
        ticksRef.current = nextTicks;
        setTicks(nextTicks);
        setPipSize(tick.pipSize);

        // Verify any pending signal on this symbol with the incoming live tick
        setLedger((prev) =>
          prev.map((entry) => {
            if (
              entry.status === 'PENDING' &&
              entry.symbol === symbol &&
              tick.epoch > entry.entryEpoch
            ) {
              const won = isBarrierWin(tick.lastDigit, entry.direction, entry.barrier);
              return {
                ...entry,
                status: won ? 'WON' : 'LOST',
                exitEpoch: tick.epoch,
                exitQuote: tick.formattedQuote,
                exitDigit: tick.lastDigit,
              };
            }
            return entry;
          }),
        );

        // 1. Settle any pending Bot trade on this incoming live tick
        const currentTrades = botTradesRef.current;
        const hasPending = currentTrades.some(
          (t) => t.status === 'PENDING' && t.symbol === symbol && tick.epoch > t.entryEpoch,
        );

        let updatedTrades = currentTrades;
        let nextRunStatus = botRunStatusRef.current;

        if (hasPending) {
          const cfg = botConfigRef.current;
          updatedTrades = currentTrades.map((t) => {
            if (t.status === 'PENDING' && t.symbol === symbol && tick.epoch > t.entryEpoch) {
              const won = isBarrierWin(tick.lastDigit, t.direction, t.barrier);
              const pnl = won
                ? Number((t.stake * t.payoutMultiplier).toFixed(2))
                : -t.stake;
              const newBalance = Number((botBalanceRef.current + pnl).toFixed(2));
              botBalanceRef.current = newBalance;
              botLastWonRef.current = won;

              const stakeCalc = computeNextStake(
                cfg,
                won,
                botRecoveryStepRef.current,
                t.stake,
              );
              botRecoveryStepRef.current = stakeCalc.nextStep;
              botNextStakeRef.current = stakeCalc.stake;
              setRecoveryStep(stakeCalc.nextStep);
              setNextStake(stakeCalc.stake);

              if (!won && cfg.cooldownTicksAfterLoss > 0) {
                botCooldownRef.current = cfg.cooldownTicksAfterLoss;
              }

              return {
                ...t,
                status: won ? ('WON' as const) : ('LOST' as const),
                exitEpoch: tick.epoch,
                exitQuote: tick.formattedQuote,
                exitDigit: tick.lastDigit,
                pnl,
                balanceAfter: newBalance,
              };
            }
            return t;
          });

          const settledCount = updatedTrades.filter((t) => t.status !== 'PENDING').length;
          if (botBalanceRef.current >= cfg.takeProfit) {
            nextRunStatus = 'stopped_tp';
          } else if (botBalanceRef.current <= -cfg.stopLoss) {
            nextRunStatus = 'stopped_sl';
          } else if (settledCount >= cfg.maxTradesPerRun) {
            nextRunStatus = 'stopped_max';
          }

          if (nextRunStatus !== botRunStatusRef.current) {
            botRunStatusRef.current = nextRunStatus;
            setBotRunStatus(nextRunStatus);
          }
        }

        // 2. Evaluate new Bot entry on this live tick in <1ms if running
        const stillPending = updatedTrades.some(
          (t) => t.status === 'PENDING' && t.symbol === symbol,
        );
        if (nextRunStatus === 'running' && !stillPending) {
          if (botCooldownRef.current > 0) {
            botCooldownRef.current -= 1;
          } else {
            const cfg = botConfigRef.current;
            const evalSignal = evaluateTickForBot(
              nextTicks,
              cfg,
              windowSizeRef.current,
              aiSignalRef.current,
              liveQuotesRef.current,
            );
            if (evalSignal && evalSignal.shouldEnter) {
              const tradeNumber = updatedTrades.length + 1;
              const stake = Math.max(0.35, botNextStakeRef.current);
              const newTrade: BotTrade = {
                id: `bot-${symbol}-${tick.epoch}-${Date.now()}`,
                tradeNumber,
                symbol,
                strategy: cfg.strategy,
                createdAtIso: new Date().toISOString(),
                entryEpoch: tick.epoch,
                entryQuote: tick.formattedQuote,
                entryDigit: tick.lastDigit,
                direction: evalSignal.direction,
                barrier: evalSignal.barrier,
                stake,
                payoutMultiplier: evalSignal.payoutMultiplier,
                expectedValuePct: evalSignal.expectedValuePct,
                estWinProb: evalSignal.estWinProb,
                reason: evalSignal.reason,
                status: 'PENDING',
                pnl: 0,
                balanceAfter: botBalanceRef.current,
                recoveryStep: botRecoveryStepRef.current,
              };
              updatedTrades = [newTrade, ...updatedTrades].slice(0, 200);
            }
          }
        }

        if (updatedTrades !== currentTrades) {
          botTradesRef.current = updatedTrades;
          setBotTrades(updatedTrades);
        }

        ticksSinceLastScanRef.current += 1;
        const interval = autoScanIntervalRef.current;
        if (interval > 0 && ticksSinceLastScanRef.current >= interval && !isAnalyzingRef.current) {
          void runAiAnalysis(nextTicks);
        }
      },
    });

    clientRef.current = client;
    client.connect(selectedSymbolRef.current, appId, activeMarket.defaultPipSize);

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appId, runAiAnalysis]);

  const handleMarketChange = (newSymbol: string) => {
    if (newSymbol === selectedSymbol) return;
    const market = markets.find((m) => m.symbol === newSymbol);
    if (botRunStatusRef.current === 'running') {
      botRunStatusRef.current = 'idle';
      setBotRunStatus('idle');
    }
    setSelectedSymbol(newSymbol);
    setTicks([]);
    ticksRef.current = [];
    setAiSignal(null);
    setAiError(null);
    hasAutoScannedSymbolRef.current = null;
    ticksSinceLastScanRef.current = 0;
    clientRef.current?.switchSymbol(newSymbol, market?.defaultPipSize ?? 2);
  };

  const handleReconnect = () => {
    clientRef.current?.connect(selectedSymbol, appId, activeMarket.defaultPipSize);
  };

  const handleApplyAppId = () => {
    const cleaned = draftAppId.trim();
    setAppId(cleaned);
    setDraftAppId(cleaned);
    setShowConnConfig(false);
  };

  const handleUpdateBotConfig = (patch: Partial<BotConfig>) => {
    setBotConfig((prev) => {
      const next = { ...prev, ...patch };
      if (patch.baseStake !== undefined && botRecoveryStepRef.current === 0) {
        const cleanBase = Math.max(0.35, Number(patch.baseStake.toFixed(2)));
        botNextStakeRef.current = cleanBase;
        setNextStake(cleanBase);
      }
      return next;
    });
  };

  const handleToggleBotRun = () => {
    if (botRunStatus === 'running') {
      botRunStatusRef.current = 'idle';
      setBotRunStatus('idle');
      return;
    }
    if (ticks.length < 30) return;
    if (botRunStatus !== 'idle') {
      // Starting fresh after hitting TP/SL/Max Trades
      botBalanceRef.current = 0;
      botLastWonRef.current = null;
      botRecoveryStepRef.current = 0;
      botNextStakeRef.current = botConfig.baseStake;
      botCooldownRef.current = 0;
      botTradesRef.current = [];
      setBotTrades([]);
      setRecoveryStep(0);
      setNextStake(botConfig.baseStake);
    }
    botRunStatusRef.current = 'running';
    setBotRunStatus('running');
  };

  const handleResetBotSession = () => {
    botRunStatusRef.current = 'idle';
    botBalanceRef.current = 0;
    botLastWonRef.current = null;
    botRecoveryStepRef.current = 0;
    botNextStakeRef.current = botConfig.baseStake;
    botCooldownRef.current = 0;
    botTradesRef.current = [];
    setBotRunStatus('idle');
    setBotTrades([]);
    setRecoveryStep(0);
    setNextStake(botConfig.baseStake);
  };

  const handleCycleAutoScan = () => {
    setAutoScanInterval((prev) => {
      if (prev === 0) return 5;
      if (prev === 5) return 10;
      if (prev === 10) return 15;
      return 0;
    });
  };

  const resolvedSignals = ledger.filter((l) => l.status !== 'PENDING');
  const wonSignals = ledger.filter((l) => l.status === 'WON').length;
  const botSessionPnl = Number(
    botTrades
      .filter((t) => t.status !== 'PENDING')
      .reduce((acc, t) => acc + t.pnl, 0)
      .toFixed(2),
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: Strict 3 zones separated by gap-8 */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand wordmark */}
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            DigitEdge
          </a>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'bot', label: 'Auto Bot' },
                { id: 'matrix', label: 'Pattern Matrix' },
                { id: 'tape', label: 'Live Tape' },
                { id: 'ledger', label: 'Signal Ledger' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-slate-900 text-slate-900 dark:border-white dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void runAiAnalysis()}
              disabled={isAnalyzing || ticks.length < 15}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAnalyzing ? 'Scanning...' : 'Run AI Scan'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Mobile Navigation Fallback */}
        <div className="flex md:hidden items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'bot', label: 'Auto Bot' },
              { id: 'matrix', label: 'Matrix' },
              { id: 'tape', label: 'Tape' },
              { id: 'ledger', label: 'Ledger' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Workspace Toolbar */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            {/* Market & Live Feed Readout */}
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label htmlFor="deriv-market" className="sr-only">
                  Deriv Synthetic Market
                </label>
                <select
                  id="deriv-market"
                  value={selectedSymbol}
                  onChange={(e) => handleMarketChange(e.target.value)}
                  className="px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  {markets.map((m) => (
                    <option key={m.symbol} value={m.symbol}>
                      {m.displayName} ({m.symbol})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    wsStatus === 'live'
                      ? 'bg-emerald-500'
                      : wsStatus === 'error' || wsStatus === 'disconnected'
                        ? 'bg-red-500'
                        : 'bg-amber-500'
                  }`}
                />
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {wsStatus === 'live'
                    ? 'Deriv Live Feed'
                    : wsStatus === 'connecting'
                      ? 'Connecting'
                      : wsStatus === 'reconnecting'
                        ? 'Reconnecting'
                        : 'Disconnected'}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                  {latestTick ? latestTick.formattedQuote : '—'}
                </span>
                {latestTick && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Digit {latestTick.lastDigit} · {pipSize}dp
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Barrier, Window, Auto-Scan & Theme Controls */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Focus Barrier */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap">
                  Barrier
                </span>
                <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setSelectedBarrier(b)}
                      className={`w-7 h-7 text-xs font-mono tabular-nums font-medium rounded-md transition-colors cursor-pointer ${
                        selectedBarrier === b
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sample Window */}
              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                {[50, 100, 250, 500].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWindowSize(w)}
                    className={`px-2.5 py-1 text-xs font-mono tabular-nums font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      windowSize === w
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {w}t
                  </button>
                ))}
              </div>

              {/* Auto Scan */}
              <button
                type="button"
                onClick={handleCycleAutoScan}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autoScanInterval > 0
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:border-blue-500 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
                title="Cycle AI auto-scan speed (Off, 5t, 10t, 15t)"
              >
                {autoScanInterval > 0 ? `Auto-Scan: ${autoScanInterval}t` : 'Auto-Scan: Off'}
              </button>

              {/* Deriv App ID Config */}
              <button
                type="button"
                onClick={() => setShowConnConfig((v) => !v)}
                aria-label="Configure Deriv WebSocket App ID"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Settings2 className="w-4 h-4" />
              </button>

              {/* Light / Dark Mode Switch */}
              <button
                type="button"
                onClick={() => setIsDark((v) => !v)}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Optional Deriv App ID Drawer */}
          {showConnConfig && (
            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Deriv WebSocket Endpoint:{' '}
                <span className="font-mono text-slate-900 dark:text-slate-200">
                  {appId && appId !== '1089'
                    ? `wss://ws.derivws.com/websockets/v3?app_id=${appId}`
                    : 'wss://api.derivws.com/trading/v1/options/ws/public'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="deriv-appid" className="text-xs text-slate-600 dark:text-slate-400">
                  Custom App ID (optional)
                </label>
                <input
                  id="deriv-appid"
                  type="text"
                  value={draftAppId}
                  onChange={(e) => setDraftAppId(e.target.value)}
                  placeholder="Public WS"
                  className="w-28 px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleApplyAppId}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 cursor-pointer"
                >
                  Connect
                </button>
              </div>
            </div>
          )}

          {/* Deriv Connection Error Banner */}
          {(wsStatus === 'error' || wsStatus === 'disconnected') && (
            <div
              role="alert"
              className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{wsMessage}</span>
              </div>
              <button
                type="button"
                onClick={handleReconnect}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded-md border border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Reconnect Deriv</span>
              </button>
            </div>
          )}
        </section>

        {/* Tab Views */}
        {activeTab === 'overview' && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-6">
                <AiSignalPanel
                  symbolName={activeMarket.displayName}
                  symbol={selectedSymbol}
                  tickCount={ticks.length}
                  isAnalyzing={isAnalyzing}
                  error={aiError}
                  signal={aiSignal}
                  topBarrier={topBarrier}
                  onRunScan={() => void runAiAnalysis()}
                  onSelectBarrier={setSelectedBarrier}
                />

                <DigitHistogram
                  stats={digitStats}
                  selectedBarrier={selectedBarrier}
                  currentLastDigit={currentLastDigit}
                  windowSize={Math.min(windowSize, ticks.length || windowSize)}
                  onSelectDigit={setSelectedBarrier}
                />
              </div>

              <div className="lg:col-span-5">
                <LiveTickTape
                  ticks={ticks}
                  symbol={selectedSymbol}
                  selectedBarrier={selectedBarrier}
                  compact
                />
              </div>
            </div>

            {/* Quick Auto-Bot Status & Fast Run Strip */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Quantitative Tick Bot
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {botRunStatus === 'running' ? 'Running (<1ms/tick)' : 'Standby'}
                </span>
                {latestBotEvaluation && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      Gate: {latestBotEvaluation.direction} {latestBotEvaluation.barrier} (EV{' '}
                      {latestBotEvaluation.expectedValuePct >= 0 ? '+' : ''}
                      {latestBotEvaluation.expectedValuePct.toFixed(1)}%)
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    botSessionPnl > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : botSessionPnl < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Session {botSessionPnl >= 0 ? '+' : '-'}${Math.abs(botSessionPnl).toFixed(2)}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleToggleBotRun}
                  disabled={botRunStatus !== 'running' && ticks.length < 30}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    botRunStatus === 'running'
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  {botRunStatus === 'running' ? (
                    <>
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop Bot</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Start Fast Bot</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('bot')}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Optimize &amp; Backtest
                </button>
              </div>
            </section>

            <BarrierMatrix
              matrix={barrierMatrix}
              selectedBarrier={selectedBarrier}
              windowSize={Math.min(windowSize, ticks.length || windowSize)}
              onSelectBarrier={setSelectedBarrier}
            />

            <MarkovPanel
              transitions={markovMatrix}
              currentLastDigit={currentLastDigit}
              onSelectBarrier={setSelectedBarrier}
            />

            <SignalLedger entries={ledger} onClear={() => setLedger([])} />
          </>
        )}

        {activeTab === 'bot' && (
          <BotControlPanel
            symbol={selectedSymbol}
            symbolName={activeMarket.displayName}
            ticks={ticks}
            windowSize={windowSize}
            config={botConfig}
            runStatus={botRunStatus}
            trades={botTrades}
            latestEvaluation={latestBotEvaluation}
            nextStake={nextStake}
            recoveryStep={recoveryStep}
            liveQuotesCount={liveQuotesCount}
            aiSignal={aiSignal}
            onUpdateConfig={handleUpdateBotConfig}
            onToggleRun={handleToggleBotRun}
            onResetSession={handleResetBotSession}
            onClearTrades={() => {
              botTradesRef.current = [];
              setBotTrades([]);
            }}
            onSelectBarrier={setSelectedBarrier}
          />
        )}

        {activeTab === 'matrix' && (
          <div className="space-y-6">
            <BarrierMatrix
              matrix={barrierMatrix}
              selectedBarrier={selectedBarrier}
              windowSize={Math.min(windowSize, ticks.length || windowSize)}
              onSelectBarrier={setSelectedBarrier}
            />
            <MarkovPanel
              transitions={markovMatrix}
              currentLastDigit={currentLastDigit}
              onSelectBarrier={setSelectedBarrier}
            />
            <DigitHistogram
              stats={digitStats}
              selectedBarrier={selectedBarrier}
              currentLastDigit={currentLastDigit}
              windowSize={Math.min(windowSize, ticks.length || windowSize)}
              onSelectDigit={setSelectedBarrier}
            />
          </div>
        )}

        {activeTab === 'tape' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7">
              <LiveTickTape
                ticks={ticks}
                symbol={selectedSymbol}
                selectedBarrier={selectedBarrier}
                compact={false}
              />
            </div>
            <div className="lg:col-span-5">
              <DigitHistogram
                stats={digitStats}
                selectedBarrier={selectedBarrier}
                currentLastDigit={currentLastDigit}
                windowSize={Math.min(windowSize, ticks.length || windowSize)}
                onSelectDigit={setSelectedBarrier}
              />
            </div>
          </div>
        )}

        {activeTab === 'ledger' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500 dark:text-slate-400">Logged Signals</div>
                <div className="mt-1 text-2xl font-mono font-semibold tabular-nums">
                  {ledger.length}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500 dark:text-slate-400">Verified Wins</div>
                <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {wonSignals}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500 dark:text-slate-400">Verified Losses</div>
                <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                  {resolvedSignals.length - wonSignals}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500 dark:text-slate-400">Session Accuracy</div>
                <div className="mt-1 text-2xl font-mono font-semibold tabular-nums">
                  {resolvedSignals.length > 0
                    ? `${((wonSignals / resolvedSignals.length) * 100).toFixed(1)}%`
                    : '—'}
                </div>
              </div>
            </div>

            <SignalLedger entries={ledger} onClear={() => setLedger([])} />
          </div>
        )}
      </main>
    </div>
  );
}
