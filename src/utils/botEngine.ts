import type {
  AiSignalResponse,
  BarrierEdge,
  BotBacktestResult,
  BotCandidateSignal,
  BotConfig,
  BotStrategyId,
  DigitStat,
  MarkovTransition,
  RawTick,
  SignalDirection,
} from '../types/deriv';
import {
  computeBarrierMatrix,
  computeMarkovMatrix,
  getBaselineProb,
  isBarrierWin,
} from './digitAnalytics';

export function buildLocalQuantSignal(
  stats: DigitStat[],
  matrix: BarrierEdge[],
  markov: MarkovTransition | undefined,
  currentDigit: number,
  epoch: number,
  windowSize: number,
): AiSignalResponse {
  const leader = matrix[0] ?? {
    direction: 'UNDER' as const,
    barrier: 7,
    baselineProb: 70,
    winRate25: 70,
    winRate100: 70,
    winRateWindow: 70,
    edgeDelta: 0,
    currentLosingStreak: 0,
    maxLosingStreak: 2,
    patternLabel: 'Balanced',
    score: 50,
  };
  const runnerUp = matrix.find(
    (m) => m.direction !== leader.direction || m.barrier !== leader.barrier,
  ) ?? leader;

  const sortedByZ = [...stats].sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));
  const extremeDigit = sortedByZ[0];
  const markovEdge = markov ? markov.bestSetup.edge : 0;

  const calibratedConf = Math.min(
    94,
    Math.max(54, Math.round(leader.baselineProb * 0.65 + Math.max(0, leader.edgeDelta) * 1.4 + leader.currentLosingStreak * 4)),
  );
  const secConf = Math.min(
    92,
    Math.max(52, Math.round(runnerUp.baselineProb * 0.65 + Math.max(0, runnerUp.edgeDelta) * 1.2 + runnerUp.currentLosingStreak * 3)),
  );

  const regime =
    leader.currentLosingStreak >= 2
      ? 'Mean-Reverting'
      : Math.abs(leader.edgeDelta) >= 6
        ? 'Clustered'
        : leader.winRate25 - leader.baselineProb >= 6
          ? 'High Momentum'
          : 'Uniform / Low Edge';

  return {
    primarySignal: {
      direction: leader.direction,
      barrier: leader.barrier,
      confidence: calibratedConf,
      patternName: leader.patternLabel,
      empiricalWinRate: leader.winRateWindow,
      baselineWinRate: leader.baselineProb,
      edgeDelta: leader.edgeDelta,
      rationale: `${leader.direction} ${leader.barrier} leads the ${windowSize}-tick matrix at ${leader.winRateWindow.toFixed(1)}% vs ${leader.baselineProb.toFixed(0)}% baseline (${leader.edgeDelta >= 0 ? '+' : ''}${leader.edgeDelta.toFixed(1)}% edge) with a 25-tick hit rate of ${leader.winRate25.toFixed(1)}%.${extremeDigit ? ` Digit ${extremeDigit.digit} shows ${extremeDigit.zScore >= 0 ? '+' : ''}${extremeDigit.zScore.toFixed(2)}σ deviation.` : ''}${markov ? ` Post-${currentDigit} Markov strongest setup is ${markov.bestSetup.direction} ${markov.bestSetup.barrier} (${markovEdge >= 0 ? '+' : ''}${markovEdge.toFixed(1)}%).` : ''}`,
      triggerCondition:
        leader.currentLosingStreak > 0
          ? `Active ${leader.currentLosingStreak}-tick losing-zone streak; enter on next tick.`
          : `Enter on next tick following digit ${currentDigit} while 25t rate stays above ${leader.baselineProb.toFixed(0)}%.`,
      riskWarning:
        'Synthesized by local quantitative engine from live Deriv ticks; enforce stop-loss and max recovery caps.',
    },
    secondarySignal: {
      direction: runnerUp.direction,
      barrier: runnerUp.barrier,
      confidence: secConf,
      patternName: runnerUp.patternLabel,
      empiricalWinRate: runnerUp.winRateWindow,
      rationale: `${runnerUp.direction} ${runnerUp.barrier} holds ${runnerUp.winRateWindow.toFixed(1)}% over ${windowSize} ticks (${runnerUp.winRate25.toFixed(1)}% over last 25 ticks).`,
    },
    marketRegime: regime,
    regimeSummary: `Local Quant Synthesis · ${windowSize}t window · ${leader.patternLabel}`,
    generatedAtEpoch: epoch,
    model: 'Local Quantitative Engine',
  };
}

export interface StrategyPresetMeta {
  id: BotStrategyId;
  label: string;
  tagline: string;
  targetSetups: string;
  defaultConfig: Partial<BotConfig>;
}

export const BOT_STRATEGY_PRESETS: StrategyPresetMeta[] = [
  {
    id: 'precision_sniper',
    label: 'Precision Sniper',
    tagline: 'High win-rate (70–80% base) streak exhaustion entries with fast recovery.',
    targetSetups: 'OVER 1–2 · UNDER 7–8',
    defaultConfig: {
      minEdgePct: 1.5,
      minLosingStreak: 2,
      recoveryFactor: 1.85,
      maxRecoverySteps: 2,
      cooldownTicksAfterLoss: 1,
    },
  },
  {
    id: 'balanced_edge',
    label: 'Balanced Edge',
    tagline: 'Optimal risk-adjusted payouts (+40% to +63% ROI) gated by positive EV & Markov bias.',
    targetSetups: 'OVER 2–3 · UNDER 6–7',
    defaultConfig: {
      minEdgePct: 2.2,
      minLosingStreak: 2,
      recoveryFactor: 1.65,
      maxRecoverySteps: 2,
      cooldownTicksAfterLoss: 1,
    },
  },
  {
    id: 'momentum_reversion',
    label: 'High-Yield Reversion',
    tagline: 'Targets +95% to +144% payouts on 3+ tick losing-zone exhaustion & Markov spike.',
    targetSetups: 'OVER 4–5 · UNDER 4–5',
    defaultConfig: {
      minEdgePct: 3.0,
      minLosingStreak: 3,
      recoveryFactor: 1.35,
      maxRecoverySteps: 3,
      cooldownTicksAfterLoss: 1,
    },
  },
  {
    id: 'ai_fused',
    label: 'AI-Fused Adaptive',
    tagline: 'Follows Gemini active signal barrier & pauses automatically in Uniform / Low Edge regimes.',
    targetSetups: 'Active AI Signal',
    defaultConfig: {
      minEdgePct: 1.0,
      minLosingStreak: 1,
      recoveryFactor: 1.6,
      maxRecoverySteps: 2,
      cooldownTicksAfterLoss: 1,
    },
  },
];

export const DEFAULT_BOT_CONFIG: BotConfig = {
  strategy: 'balanced_edge',
  baseStake: 1.0,
  stakeMode: 'smart_recovery',
  recoveryFactor: 1.65,
  maxRecoverySteps: 2,
  minEdgePct: 2.2,
  minLosingStreak: 2,
  cooldownTicksAfterLoss: 1,
  takeProfit: 10.0,
  stopLoss: 12.0,
  maxTradesPerRun: 40,
};

/**
 * Calibrated Deriv Synthetic Digits Over/Under net profit multiplier per 1.00 stake.
 * Includes standard ~2-3% Deriv broker house spread so EV gates remain realistic.
 */
export function getCalibratedPayoutMultiplier(
  direction: SignalDirection,
  barrier: number,
  liveQuotes?: Record<string, number>,
): number {
  const key = `${direction}_${barrier}`;
  if (liveQuotes && typeof liveQuotes[key] === 'number' && liveQuotes[key] > 0.05) {
    return liveQuotes[key];
  }

  const baseProb = getBaselineProb(direction, barrier);
  if (baseProb <= 0 || baseProb >= 100) return 0.1;

  // Deriv standard ~97.2% return-to-player pricing on 1-tick digit contracts
  const rtp = 0.972;
  const grossReturn = (100 / baseProb) * rtp;
  return Number(Math.max(0.08, grossReturn - 1).toFixed(3));
}

function getAllowedSetupsForStrategy(strategy: BotStrategyId): Array<{ direction: SignalDirection; barrier: number }> {
  if (strategy === 'precision_sniper') {
    return [
      { direction: 'OVER', barrier: 1 },
      { direction: 'OVER', barrier: 2 },
      { direction: 'UNDER', barrier: 8 },
      { direction: 'UNDER', barrier: 7 },
    ];
  }
  if (strategy === 'balanced_edge') {
    return [
      { direction: 'OVER', barrier: 2 },
      { direction: 'OVER', barrier: 3 },
      { direction: 'UNDER', barrier: 7 },
      { direction: 'UNDER', barrier: 6 },
    ];
  }
  if (strategy === 'momentum_reversion') {
    return [
      { direction: 'OVER', barrier: 4 },
      { direction: 'OVER', barrier: 5 },
      { direction: 'UNDER', barrier: 5 },
      { direction: 'UNDER', barrier: 4 },
    ];
  }
  // ai_fused fallback candidates if AI signal hasn't resolved yet
  return [
    { direction: 'OVER', barrier: 2 },
    { direction: 'OVER', barrier: 3 },
    { direction: 'UNDER', barrier: 7 },
    { direction: 'UNDER', barrier: 6 },
  ];
}

/**
 * Evaluates the current tick history in <1ms to produce an actionable, EV-gated bot decision.
 * Uses strictly historical ticks up to the latest tick (zero lookahead).
 */
export function evaluateTickForBot(
  ticks: RawTick[],
  config: BotConfig,
  windowSize: number,
  aiSignal: AiSignalResponse | null,
  liveQuotes?: Record<string, number>,
): BotCandidateSignal | null {
  if (ticks.length < 30) return null;

  const latestTick = ticks[ticks.length - 1];
  const matrix = computeBarrierMatrix(ticks, Math.min(windowSize, ticks.length));
  const markovAll = computeMarkovMatrix(ticks.slice(-Math.max(150, windowSize)));
  const currentMarkov = markovAll.find((m) => m.afterDigit === latestTick.lastDigit);

  // If AI-Fused mode is active and Gemini detected a Uniform / Low Edge regime, hold fire
  if (
    config.strategy === 'ai_fused' &&
    aiSignal &&
    aiSignal.marketRegime.toLowerCase().includes('uniform')
  ) {
    const p = aiSignal.primarySignal;
    const mult = getCalibratedPayoutMultiplier(p.direction, p.barrier, liveQuotes);
    return {
      direction: p.direction,
      barrier: p.barrier,
      baselineProb: getBaselineProb(p.direction, p.barrier),
      payoutMultiplier: mult,
      estWinProb: getBaselineProb(p.direction, p.barrier),
      expectedValuePct: -2.8,
      currentLosingStreak: 0,
      markovEdge: 0,
      windowEdge: 0,
      recent25Edge: 0,
      reason: 'Paused: AI regime flagged Uniform / Low Edge',
      shouldEnter: false,
    };
  }

  let candidateSetups = getAllowedSetupsForStrategy(config.strategy);
  if (config.strategy === 'ai_fused' && aiSignal) {
    candidateSetups = [
      { direction: aiSignal.primarySignal.direction, barrier: aiSignal.primarySignal.barrier },
      { direction: aiSignal.secondarySignal.direction, barrier: aiSignal.secondarySignal.barrier },
    ];
  }

  let bestCandidate: BotCandidateSignal | null = null;
  let bestRankScore = -Infinity;

  for (const setup of candidateSetups) {
    const edgeRow = matrix.find(
      (m) => m.direction === setup.direction && m.barrier === setup.barrier,
    );
    const baselineProb = getBaselineProb(setup.direction, setup.barrier);
    const payoutMultiplier = getCalibratedPayoutMultiplier(setup.direction, setup.barrier, liveQuotes);

    const currentLosingStreak = edgeRow ? edgeRow.currentLosingStreak : 0;
    const windowEdge = edgeRow ? edgeRow.edgeDelta : 0;
    const recent25Edge = edgeRow ? Number((edgeRow.winRate25 - baselineProb).toFixed(1)) : 0;

    // Conditional Markov hit rate following the current live last digit
    let markovHitRate = baselineProb;
    if (currentMarkov && currentMarkov.sampleCount >= 8) {
      let winPctSum = 0;
      for (let d = 0; d <= 9; d += 1) {
        if (isBarrierWin(d, setup.direction, setup.barrier)) {
          winPctSum += currentMarkov.nextDigitProbs[d] ?? 10;
        }
      }
      markovHitRate = winPctSum;
    }
    const markovEdge = Number((markovHitRate - baselineProb).toFixed(1));

    // Streak mean-reversion boost based on rarity of consecutive losses
    const loseProb = Math.max(0.05, 1 - baselineProb / 100);
    const streakRarity = currentLosingStreak > 0 ? 1 - Math.pow(loseProb, currentLosingStreak) : 0;
    const streakBoost =
      currentLosingStreak >= config.minLosingStreak
        ? Math.min(7.5, streakRarity * 6.5)
        : 0;

    // Dampened, anti-overfit probability estimate
    const rawShift =
      windowEdge * 0.25 +
      recent25Edge * 0.28 +
      markovEdge * 0.32 +
      streakBoost;
    const clampedShift = Math.max(-8, Math.min(11, rawShift));
    const estWinProb = Number(
      Math.max(5, Math.min(95, baselineProb + clampedShift)).toFixed(1),
    );

    const pWin = estWinProb / 100;
    const expectedValuePct = Number(
      ((pWin * payoutMultiplier - (1 - pWin)) * 100).toFixed(2),
    );

    const streakOk = currentLosingStreak >= config.minLosingStreak;
    const evOk = expectedValuePct >= config.minEdgePct;
    const markovOk = markovEdge >= -2.5;
    const shouldEnter = streakOk && evOk && markovOk;

    // Rank by EV and whether entry criteria are met
    const rankScore = (shouldEnter ? 100 : 0) + expectedValuePct * 3 + currentLosingStreak * 1.5;

    if (rankScore > bestRankScore) {
      bestRankScore = rankScore;
      let reason = '';
      if (shouldEnter) {
        reason = `${setup.direction} ${setup.barrier} · Streak ${currentLosingStreak} · Markov ${markovEdge >= 0 ? '+' : ''}${markovEdge.toFixed(1)}% · EV +${expectedValuePct.toFixed(1)}%`;
      } else if (!streakOk) {
        reason = `Waiting for ${config.minLosingStreak}+ loss streak on ${setup.direction} ${setup.barrier} (now ${currentLosingStreak})`;
      } else if (!evOk) {
        reason = `EV ${expectedValuePct >= 0 ? '+' : ''}${expectedValuePct.toFixed(1)}% below +${config.minEdgePct.toFixed(1)}% gate on ${setup.direction} ${setup.barrier}`;
      } else {
        reason = `Post-${latestTick.lastDigit} Markov unfavorable (${markovEdge.toFixed(1)}%)`;
      }

      bestCandidate = {
        direction: setup.direction,
        barrier: setup.barrier,
        baselineProb,
        payoutMultiplier,
        estWinProb,
        expectedValuePct,
        currentLosingStreak,
        markovEdge,
        windowEdge,
        recent25Edge,
        reason,
        shouldEnter,
      };
    }
  }

  return bestCandidate;
}

export function computeNextStake(
  config: BotConfig,
  lastTradeWon: boolean | null,
  currentRecoveryStep: number,
  previousStake: number,
): { stake: number; nextStep: number } {
  const base = Math.max(0.35, Number(config.baseStake.toFixed(2)));
  if (lastTradeWon === null) {
    return { stake: base, nextStep: 0 };
  }

  if (config.stakeMode === 'flat') {
    return { stake: base, nextStep: 0 };
  }

  if (config.stakeMode === 'smart_recovery') {
    if (lastTradeWon) {
      return { stake: base, nextStep: 0 };
    }
    const nextStep = currentRecoveryStep + 1;
    if (nextStep > config.maxRecoverySteps) {
      // Cap hit: reset cleanly to base stake to protect bankroll
      return { stake: base, nextStep: 0 };
    }
    const multiplied = Number((previousStake * config.recoveryFactor).toFixed(2));
    return { stake: Math.max(base, multiplied), nextStep };
  }

  // anti_martingale: press winners up to maxRecoverySteps, reset on loss
  if (!lastTradeWon) {
    return { stake: base, nextStep: 0 };
  }
  const nextStep = currentRecoveryStep + 1;
  if (nextStep > config.maxRecoverySteps) {
    return { stake: base, nextStep: 0 };
  }
  const pressed = Number((previousStake * 1.35).toFixed(2));
  return { stake: Math.max(base, pressed), nextStep };
}

/**
 * Walk-forward zero-lookahead backtest across the live buffered Deriv ticks.
 * Evaluates all quantitative presets in milliseconds so the trader can pick the
 * highest-performing strategy for the current market regime.
 */
export function backtestBotStrategies(
  ticks: RawTick[],
  baseConfig: BotConfig,
  windowSize: number,
  aiSignal: AiSignalResponse | null,
  liveQuotes?: Record<string, number>,
): BotBacktestResult[] {
  const warmup = Math.min(80, Math.max(35, Math.floor(ticks.length * 0.25)));
  const presets = BOT_STRATEGY_PRESETS;

  return presets
    .map((preset) => {
      const cfg: BotConfig = {
        ...baseConfig,
        ...preset.defaultConfig,
        strategy: preset.id,
      };

      let equity = 0;
      let peakEquity = 0;
      let maxDrawdown = 0;
      let wins = 0;
      let losses = 0;
      let grossProfit = 0;
      let grossLoss = 0;
      let evSum = 0;

      let recoveryStep = 0;
      let currentStake = cfg.baseStake;
      let lastWon: boolean | null = null;
      let cooldown = 0;
      const equityCurve: number[] = [0];

      if (ticks.length > warmup + 5) {
        for (let i = warmup; i < ticks.length - 1; i += 1) {
          if (cooldown > 0) {
            cooldown -= 1;
            continue;
          }

          const historySlice = ticks.slice(Math.max(0, i - windowSize), i + 1);
          const evalResult = evaluateTickForBot(
            historySlice,
            cfg,
            windowSize,
            aiSignal,
            liveQuotes,
          );

          if (!evalResult || !evalResult.shouldEnter) continue;

          const stakeInfo = computeNextStake(cfg, lastWon, recoveryStep, currentStake);
          const tradeStake = stakeInfo.stake;
          recoveryStep = stakeInfo.nextStep;
          currentStake = tradeStake;

          const nextTick = ticks[i + 1];
          const won = isBarrierWin(nextTick.lastDigit, evalResult.direction, evalResult.barrier);
          const pnl = won
            ? Number((tradeStake * evalResult.payoutMultiplier).toFixed(2))
            : -tradeStake;

          equity = Number((equity + pnl).toFixed(2));
          if (equity > peakEquity) peakEquity = equity;
          const dd = Number((peakEquity - equity).toFixed(2));
          if (dd > maxDrawdown) maxDrawdown = dd;

          if (won) {
            wins += 1;
            grossProfit += pnl;
            lastWon = true;
          } else {
            losses += 1;
            grossLoss += tradeStake;
            lastWon = false;
            cooldown = cfg.cooldownTicksAfterLoss;
          }

          evSum += evalResult.expectedValuePct;
          equityCurve.push(equity);
        }
      }

      const totalTrades = wins + losses;
      const winRate = totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0;
      const profitFactor =
        grossLoss > 0
          ? Number((grossProfit / grossLoss).toFixed(2))
          : grossProfit > 0
            ? 9.99
            : 0;

      return {
        strategy: preset.id,
        label: preset.label,
        description: preset.tagline,
        totalTrades,
        wins,
        losses,
        winRate,
        netPnl: equity,
        profitFactor,
        maxDrawdown,
        avgEvPct: totalTrades > 0 ? Number((evSum / totalTrades).toFixed(2)) : 0,
        equityCurve,
        recommendedConfig: {
          strategy: preset.id,
          ...preset.defaultConfig,
        },
      };
    })
    .sort((a, b) => {
      if (b.netPnl !== a.netPnl) return b.netPnl - a.netPnl;
      return b.profitFactor - a.profitFactor;
    });
}

/**
 * Generates an importable Deriv DBot Blockly XML strategy pre-configured with
 * DigitEdge's quantitative barrier, stake, take-profit, stop-loss, and smart recovery rules.
 */
export function generateDerivBotXml(
  symbol: string,
  direction: SignalDirection,
  barrier: number,
  config: BotConfig,
): string {
  const contractType = direction === 'OVER' ? 'DIGITOVER' : 'DIGITUNDER';
  const tradeType = direction === 'OVER' ? 'overunder' : 'overunder';
  const recoveryMult =
    config.stakeMode === 'smart_recovery' ? config.recoveryFactor.toFixed(2) : '1';

  return `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>
    <variable id="stake_var">Stake</variable>
    <variable id="base_stake_var">Base Stake</variable>
    <variable id="loss_step_var">Recovery Step</variable>
    <variable id="profit_var">Session Profit</variable>
  </variables>
  <block type="trade_definition" id="digitedge_root" deletable="false" x="0" y="0">
    <statement name="TRADE_OPTIONS">
      <block type="trade_definition_market" id="market_block" deletable="false" movable="false">
        <field name="MARKET_LIST">synthetic_index</field>
        <field name="SUBMARKET_LIST">random_index</field>
        <field name="SYMBOL_LIST">${symbol}</field>
        <next>
          <block type="trade_definition_tradetype" id="tradetype_block" deletable="false" movable="false">
            <field name="TRADETYPECAT_LIST">digits</field>
            <field name="TRADETYPE_LIST">${tradeType}</field>
            <next>
              <block type="trade_definition_contracttype" id="contract_block" deletable="false" movable="false">
                <field name="TYPE_LIST">${contractType}</field>
                <next>
                  <block type="trade_definition_candleinterval" id="interval_block" deletable="false" movable="false">
                    <field name="CANDLEINTERVAL_LIST">60</field>
                    <next>
                      <block type="trade_definition_restartbuysell" id="restart_block" deletable="false" movable="false">
                        <field name="TIME_MACHINE_ENABLED">FALSE</field>
                        <next>
                          <block type="trade_definition_restartonerror" id="error_block" deletable="false" movable="false">
                            <field name="RESTARTONERROR">TRUE</field>
                          </block>
                        </next>
                      </block>
                    </next>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </next>
      </block>
    </statement>
    <statement name="INITIALIZATION">
      <block type="variables_set" id="init_base">
        <field name="VAR" id="base_stake_var">Base Stake</field>
        <value name="VALUE">
          <block type="math_number"><field name="NUM">${config.baseStake.toFixed(2)}</field></block>
        </value>
        <next>
          <block type="variables_set" id="init_stake">
            <field name="VAR" id="stake_var">Stake</field>
            <value name="VALUE">
              <block type="variables_get"><field name="VAR" id="base_stake_var">Base Stake</field></block>
            </value>
            <next>
              <block type="variables_set" id="init_step">
                <field name="VAR" id="loss_step_var">Recovery Step</field>
                <value name="VALUE">
                  <block type="math_number"><field name="NUM">0</field></block>
                </value>
              </block>
            </next>
          </block>
        </next>
      </block>
    </statement>
    <statement name="SUBMARKET">
      <block type="trade_definition_tradeoptions" id="trade_opts">
        <mutation xmlns="http://www.w3.org/1999/xhtml" has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
        <field name="DURATIONTYPE_LIST">t</field>
        <value name="DURATION">
          <shadow type="math_number"><field name="NUM">1</field></shadow>
        </value>
        <value name="AMOUNT">
          <shadow type="math_number"><field name="NUM">${config.baseStake.toFixed(2)}</field></shadow>
          <block type="variables_get"><field name="VAR" id="stake_var">Stake</field></block>
        </value>
        <value name="PREDICTION">
          <shadow type="math_number"><field name="NUM">${barrier}</field></shadow>
        </value>
      </block>
    </statement>
  </block>
  <block type="before_purchase" id="before_buy" deletable="false" x="0" y="540">
    <statement name="BEFOREPURCHASE_STACK">
      <block type="purchase" id="exec_purchase">
        <field name="PURCHASE_LIST">${contractType}</field>
      </block>
    </statement>
  </block>
  <block type="after_purchase" id="after_buy" deletable="false" x="0" y="700">
    <statement name="AFTERPURCHASE_STACK">
      <block type="controls_if" id="check_win">
        <mutation else="1"></mutation>
        <value name="IF0">
          <block type="contract_check_result" id="is_win">
            <field name="CHECK_RESULT">win</field>
          </block>
        </value>
        <statement name="DO0">
          <block type="variables_set" id="reset_stake_win">
            <field name="VAR" id="stake_var">Stake</field>
            <value name="VALUE">
              <block type="variables_get"><field name="VAR" id="base_stake_var">Base Stake</field></block>
            </value>
            <next>
              <block type="variables_set" id="reset_step_win">
                <field name="VAR" id="loss_step_var">Recovery Step</field>
                <value name="VALUE">
                  <block type="math_number"><field name="NUM">0</field></block>
                </value>
              </block>
            </next>
          </block>
        </statement>
        <statement name="ELSE">
          <block type="variables_set" id="inc_step_loss">
            <field name="VAR" id="loss_step_var">Recovery Step</field>
            <value name="VALUE">
              <block type="math_arithmetic">
                <field name="OP">ADD</field>
                <value name="A"><block type="variables_get"><field name="VAR" id="loss_step_var">Recovery Step</field></block></value>
                <value name="B"><block type="math_number"><field name="NUM">1</field></block></value>
              </block>
            </value>
            <next>
              <block type="controls_if" id="cap_recovery">
                <mutation else="1"></mutation>
                <value name="IF0">
                  <block type="logic_compare">
                    <field name="OP">LTE</field>
                    <value name="A"><block type="variables_get"><field name="VAR" id="loss_step_var">Recovery Step</field></block></value>
                    <value name="B"><block type="math_number"><field name="NUM">${config.maxRecoverySteps}</field></block></value>
                  </block>
                </value>
                <statement name="DO0">
                  <block type="variables_set" id="mult_stake">
                    <field name="VAR" id="stake_var">Stake</field>
                    <value name="VALUE">
                      <block type="math_arithmetic">
                        <field name="OP">MULTIPLY</field>
                        <value name="A"><block type="variables_get"><field name="VAR" id="stake_var">Stake</field></block></value>
                        <value name="B"><block type="math_number"><field name="NUM">${recoveryMult}</field></block></value>
                      </block>
                    </value>
                  </block>
                </statement>
                <statement name="ELSE">
                  <block type="variables_set" id="cap_reset_stake">
                    <field name="VAR" id="stake_var">Stake</field>
                    <value name="VALUE">
                      <block type="variables_get"><field name="VAR" id="base_stake_var">Base Stake</field></block>
                    </value>
                    <next>
                      <block type="variables_set" id="cap_reset_step">
                        <field name="VAR" id="loss_step_var">Recovery Step</field>
                        <value name="VALUE"><block type="math_number"><field name="NUM">0</field></block></value>
                      </block>
                    </next>
                  </block>
                </statement>
              </block>
            </next>
          </block>
        </statement>
        <next>
          <block type="controls_if" id="tp_sl_guard">
            <mutation elseif="1" else="1"></mutation>
            <value name="IF0">
              <block type="logic_compare">
                <field name="OP">GTE</field>
                <value name="A"><block type="total_profit" id="tp_val"></block></value>
                <value name="B"><block type="math_number"><field name="NUM">${config.takeProfit.toFixed(2)}</field></block></value>
              </block>
            </value>
            <statement name="DO0">
              <block type="notify" id="notify_tp"><field name="NOTIFICATION_TYPE">success</field><field name="NOTIFICATION_SOUND">earned-money</field><value name="MESSAGE"><shadow type="text"><field name="TEXT">DigitEdge Take Profit Reached</field></shadow></value></block>
            </statement>
            <value name="IF1">
              <block type="logic_compare">
                <field name="OP">LTE</field>
                <value name="A"><block type="total_profit" id="sl_val"></block></value>
                <value name="B"><block type="math_number"><field name="NUM">-${config.stopLoss.toFixed(2)}</field></block></value>
              </block>
            </value>
            <statement name="DO1">
              <block type="notify" id="notify_sl"><field name="NOTIFICATION_TYPE">error</field><field name="NOTIFICATION_SOUND">error</field><value name="MESSAGE"><shadow type="text"><field name="TEXT">DigitEdge Stop Loss Triggered</field></shadow></value></block>
            </statement>
            <statement name="ELSE">
              <block type="trade_again" id="loop_again"></block>
            </statement>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>`;
}
