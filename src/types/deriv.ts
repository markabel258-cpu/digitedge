export type VolatilityCategory = 'Standard Volatility' | '1-Second Volatility';

export interface DerivMarket {
  symbol: string;
  displayName: string;
  category: VolatilityCategory;
  defaultPipSize: number;
}

export interface RawTick {
  epoch: number;
  quote: number;
  pipSize: number;
  formattedQuote: string;
  lastDigit: number;
  delta: number;
}

export interface DigitStat {
  digit: number;
  count: number;
  percentage: number;
  zScore: number;
  lastSeenAgo: number;
  trend25Pct: number;
}

export type SignalDirection = 'OVER' | 'UNDER';

export interface BarrierEdge {
  id: string;
  direction: SignalDirection;
  barrier: number;
  baselineProb: number;
  winRate25: number;
  winRate100: number;
  winRateWindow: number;
  edgeDelta: number;
  currentLosingStreak: number;
  maxLosingStreak: number;
  patternLabel: string;
  score: number;
}

export interface MarkovTransition {
  afterDigit: number;
  sampleCount: number;
  nextDigitProbs: number[];
  bestSetup: {
    direction: SignalDirection;
    barrier: number;
    hitRate: number;
    baseline: number;
    edge: number;
  };
}

export interface AiPrimarySignal {
  direction: SignalDirection;
  barrier: number;
  confidence: number;
  patternName: string;
  empiricalWinRate: number;
  baselineWinRate: number;
  edgeDelta: number;
  rationale: string;
  triggerCondition: string;
  riskWarning: string;
}

export interface AiSecondarySignal {
  direction: SignalDirection;
  barrier: number;
  confidence: number;
  patternName: string;
  empiricalWinRate: number;
  rationale: string;
}

export interface AiSignalResponse {
  primarySignal: AiPrimarySignal;
  secondarySignal: AiSecondarySignal;
  marketRegime: string;
  regimeSummary: string;
  generatedAtEpoch: number;
  model: string;
}

export interface SignalLedgerEntry {
  id: string;
  symbol: string;
  symbolName: string;
  createdAtIso: string;
  entryEpoch: number;
  entryQuote: string;
  entryDigit: number;
  direction: SignalDirection;
  barrier: number;
  confidence: number;
  patternName: string;
  empiricalWinRate: number;
  rationale: string;
  status: 'PENDING' | 'WON' | 'LOST';
  exitEpoch?: number;
  exitQuote?: string;
  exitDigit?: number;
}

export type DerivConnectionStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'error'
  | 'disconnected';

export type BotStrategyId =
  | 'precision_sniper'
  | 'balanced_edge'
  | 'momentum_reversion'
  | 'ai_fused';

export type StakeMode = 'flat' | 'smart_recovery' | 'anti_martingale';

export type BotRunStatus = 'idle' | 'running' | 'stopped_tp' | 'stopped_sl' | 'stopped_max';

export interface BotConfig {
  strategy: BotStrategyId;
  baseStake: number;
  stakeMode: StakeMode;
  recoveryFactor: number;
  maxRecoverySteps: number;
  minEdgePct: number;
  minLosingStreak: number;
  cooldownTicksAfterLoss: number;
  takeProfit: number;
  stopLoss: number;
  maxTradesPerRun: number;
}

export interface BotCandidateSignal {
  direction: SignalDirection;
  barrier: number;
  baselineProb: number;
  payoutMultiplier: number;
  estWinProb: number;
  expectedValuePct: number;
  currentLosingStreak: number;
  markovEdge: number;
  windowEdge: number;
  recent25Edge: number;
  reason: string;
  shouldEnter: boolean;
}

export interface BotTrade {
  id: string;
  tradeNumber: number;
  symbol: string;
  strategy: BotStrategyId;
  createdAtIso: string;
  entryEpoch: number;
  entryQuote: string;
  entryDigit: number;
  direction: SignalDirection;
  barrier: number;
  stake: number;
  payoutMultiplier: number;
  expectedValuePct: number;
  estWinProb: number;
  reason: string;
  status: 'PENDING' | 'WON' | 'LOST';
  exitEpoch?: number;
  exitQuote?: string;
  exitDigit?: number;
  pnl: number;
  balanceAfter: number;
  recoveryStep: number;
}

export interface BotBacktestResult {
  strategy: BotStrategyId;
  label: string;
  description: string;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
  avgEvPct: number;
  equityCurve: number[];
  recommendedConfig: Partial<BotConfig>;
}

