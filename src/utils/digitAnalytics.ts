import type {
  BarrierEdge,
  DerivMarket,
  DigitStat,
  MarkovTransition,
  RawTick,
  SignalDirection,
} from '../types/deriv';

export const DERIV_MARKETS: DerivMarket[] = [
  { symbol: 'R_100', displayName: 'Volatility 100 Index', category: 'Standard Volatility', defaultPipSize: 2 },
  { symbol: 'R_75', displayName: 'Volatility 75 Index', category: 'Standard Volatility', defaultPipSize: 4 },
  { symbol: 'R_50', displayName: 'Volatility 50 Index', category: 'Standard Volatility', defaultPipSize: 4 },
  { symbol: 'R_25', displayName: 'Volatility 25 Index', category: 'Standard Volatility', defaultPipSize: 3 },
  { symbol: 'R_10', displayName: 'Volatility 10 Index', category: 'Standard Volatility', defaultPipSize: 3 },
  { symbol: '1HZ100V', displayName: 'Volatility 100 (1s) Index', category: '1-Second Volatility', defaultPipSize: 2 },
  { symbol: '1HZ75V', displayName: 'Volatility 75 (1s) Index', category: '1-Second Volatility', defaultPipSize: 2 },
  { symbol: '1HZ50V', displayName: 'Volatility 50 (1s) Index', category: '1-Second Volatility', defaultPipSize: 2 },
  { symbol: '1HZ25V', displayName: 'Volatility 25 (1s) Index', category: '1-Second Volatility', defaultPipSize: 2 },
  { symbol: '1HZ10V', displayName: 'Volatility 10 (1s) Index', category: '1-Second Volatility', defaultPipSize: 2 },
];

export function extractLastDigit(quote: number, pipSize: number): { formattedQuote: string; lastDigit: number } {
  const safePip = Math.max(0, Math.min(8, Math.round(pipSize)));
  const formattedQuote = quote.toFixed(safePip);
  const lastChar = formattedQuote.charAt(formattedQuote.length - 1);
  const digit = Number.parseInt(lastChar, 10);
  return {
    formattedQuote,
    lastDigit: Number.isNaN(digit) ? 0 : digit,
  };
}

export function isBarrierWin(digit: number, direction: SignalDirection, barrier: number): boolean {
  return direction === 'OVER' ? digit > barrier : digit < barrier;
}

export function getBaselineProb(direction: SignalDirection, barrier: number): number {
  if (direction === 'OVER') {
    return Math.max(0, Math.min(100, (9 - barrier) * 10));
  }
  return Math.max(0, Math.min(100, barrier * 10));
}

export function computeDigitStats(ticks: RawTick[], windowSize: number): DigitStat[] {
  const slice = ticks.slice(-windowSize);
  const n = slice.length;
  const recent25 = ticks.slice(-25);
  const n25 = recent25.length;

  const counts = new Array<number>(10).fill(0);
  const counts25 = new Array<number>(10).fill(0);

  for (const t of slice) {
    counts[t.lastDigit] += 1;
  }
  for (const t of recent25) {
    counts25[t.lastDigit] += 1;
  }

  const expectedCount = n * 0.1;
  const stdDev = n > 0 ? Math.sqrt(n * 0.1 * 0.9) : 1;

  return Array.from({ length: 10 }, (_, digit) => {
    let lastSeenAgo = n;
    for (let i = slice.length - 1; i >= 0; i -= 1) {
      if (slice[i].lastDigit === digit) {
        lastSeenAgo = slice.length - 1 - i;
        break;
      }
    }

    const count = counts[digit];
    const percentage = n > 0 ? (count / n) * 100 : 0;
    const zScore = n > 0 && stdDev > 0 ? (count - expectedCount) / stdDev : 0;
    const trend25Pct = n25 > 0 ? (counts25[digit] / n25) * 100 : 0;

    return {
      digit,
      count,
      percentage: Number(percentage.toFixed(1)),
      zScore: Number(zScore.toFixed(2)),
      lastSeenAgo,
      trend25Pct: Number(trend25Pct.toFixed(1)),
    };
  });
}

function calcWinRate(ticks: RawTick[], direction: SignalDirection, barrier: number): number {
  if (ticks.length === 0) return 0;
  let wins = 0;
  for (const t of ticks) {
    if (isBarrierWin(t.lastDigit, direction, barrier)) wins += 1;
  }
  return Number(((wins / ticks.length) * 100).toFixed(1));
}

export function computeBarrierMatrix(ticks: RawTick[], windowSize: number): BarrierEdge[] {
  const windowSlice = ticks.slice(-windowSize);
  const slice100 = ticks.slice(-100);
  const slice25 = ticks.slice(-25);

  const setups: Array<{ direction: SignalDirection; barrier: number }> = [];
  for (let b = 1; b <= 7; b += 1) {
    setups.push({ direction: 'OVER', barrier: b });
  }
  for (let b = 2; b <= 8; b += 1) {
    setups.push({ direction: 'UNDER', barrier: b });
  }

  const results: BarrierEdge[] = setups.map(({ direction, barrier }) => {
    const baselineProb = getBaselineProb(direction, barrier);
    const winRateWindow = calcWinRate(windowSlice, direction, barrier);
    const winRate100 = calcWinRate(slice100, direction, barrier);
    const winRate25 = calcWinRate(slice25, direction, barrier);
    const edgeDelta = Number((winRateWindow - baselineProb).toFixed(1));

    let currentLosingStreak = 0;
    for (let i = windowSlice.length - 1; i >= 0; i -= 1) {
      if (!isBarrierWin(windowSlice[i].lastDigit, direction, barrier)) {
        currentLosingStreak += 1;
      } else {
        break;
      }
    }

    let maxLosingStreak = 0;
    let runningLoss = 0;
    for (const t of windowSlice) {
      if (!isBarrierWin(t.lastDigit, direction, barrier)) {
        runningLoss += 1;
        if (runningLoss > maxLosingStreak) maxLosingStreak = runningLoss;
      } else {
        runningLoss = 0;
      }
    }

    const loseProb = Math.max(0.05, 1 - baselineProb / 100);
    const streakRarity = currentLosingStreak > 0 ? 1 - Math.pow(loseProb, currentLosingStreak) : 0;

    let patternLabel = 'Balanced';
    if (currentLosingStreak >= 2 && streakRarity >= 0.85) {
      patternLabel = 'Streak Exhaustion';
    } else if (winRate25 - baselineProb >= 7 && winRate100 - baselineProb >= 2) {
      patternLabel = 'Momentum Cluster';
    } else if (winRate100 - baselineProb <= -5 && winRate25 > winRate100 + 4) {
      patternLabel = 'Mean Reversion';
    } else if (Math.abs(edgeDelta) >= 5) {
      patternLabel = edgeDelta > 0 ? 'Positive Drift' : 'Suppressed Zone';
    }

    // Score prioritizes actionable probability + statistical edge + exhaustion pressure
    const momentumComponent = (winRate25 - baselineProb) * 1.15 + edgeDelta * 0.9;
    const streakBonus = currentLosingStreak >= 2 ? Math.min(18, streakRarity * 16) : 0;
    const rawScore = baselineProb * 0.55 + Math.max(-15, Math.min(25, momentumComponent)) + streakBonus;

    return {
      id: `${direction}_${barrier}`,
      direction,
      barrier,
      baselineProb,
      winRate25,
      winRate100,
      winRateWindow,
      edgeDelta,
      currentLosingStreak,
      maxLosingStreak,
      patternLabel,
      score: Number(Math.max(0, Math.min(99, rawScore)).toFixed(1)),
    };
  });

  return results.sort((a, b) => b.score - a.score);
}

export function computeMarkovMatrix(ticks: RawTick[]): MarkovTransition[] {
  const transitions = Array.from({ length: 10 }, () => new Array<number>(10).fill(0));
  const totals = new Array<number>(10).fill(0);

  for (let i = 0; i < ticks.length - 1; i += 1) {
    const curr = ticks[i].lastDigit;
    const next = ticks[i + 1].lastDigit;
    transitions[curr][next] += 1;
    totals[curr] += 1;
  }

  return Array.from({ length: 10 }, (_, afterDigit) => {
    const sampleCount = totals[afterDigit];
    const nextDigitProbs = transitions[afterDigit].map((cnt) =>
      sampleCount > 0 ? Number(((cnt / sampleCount) * 100).toFixed(1)) : 10.0,
    );

    let bestSetup: MarkovTransition['bestSetup'] = {
      direction: 'UNDER',
      barrier: 7,
      hitRate: 70,
      baseline: 70,
      edge: 0,
    };
    let bestWeightedEdge = -Infinity;

    const candidates: Array<{ direction: SignalDirection; barrier: number }> = [
      { direction: 'OVER', barrier: 1 },
      { direction: 'OVER', barrier: 2 },
      { direction: 'OVER', barrier: 3 },
      { direction: 'OVER', barrier: 4 },
      { direction: 'OVER', barrier: 5 },
      { direction: 'UNDER', barrier: 4 },
      { direction: 'UNDER', barrier: 5 },
      { direction: 'UNDER', barrier: 6 },
      { direction: 'UNDER', barrier: 7 },
      { direction: 'UNDER', barrier: 8 },
    ];

    for (const c of candidates) {
      let winCount = 0;
      for (let d = 0; d <= 9; d += 1) {
        if (isBarrierWin(d, c.direction, c.barrier)) {
          winCount += transitions[afterDigit][d];
        }
      }
      const baseline = getBaselineProb(c.direction, c.barrier);
      const hitRate = sampleCount > 0 ? Number(((winCount / sampleCount) * 100).toFixed(1)) : baseline;
      const edge = Number((hitRate - baseline).toFixed(1));
      const weighted = edge + (baseline >= 70 ? 2 : 0);
      if (weighted > bestWeightedEdge) {
        bestWeightedEdge = weighted;
        bestSetup = {
          direction: c.direction,
          barrier: c.barrier,
          hitRate,
          baseline,
          edge,
        };
      }
    }

    return {
      afterDigit,
      sampleCount,
      nextDigitProbs,
      bestSetup,
    };
  });
}
