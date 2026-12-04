import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface AnalyzeRequestBody {
  symbol: string;
  symbolName: string;
  pipSize: number;
  windowSize: number;
  selectedBarrier: number;
  currentLastDigit: number;
  recentTicks: Array<{
    epoch: number;
    formattedQuote: string;
    lastDigit: number;
  }>;
  digitStats: Array<{
    digit: number;
    count: number;
    percentage: number;
    zScore: number;
    lastSeenAgo: number;
    trend25Pct: number;
  }>;
  topBarrierSetups: Array<{
    direction: 'OVER' | 'UNDER';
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
  }>;
  markovForCurrentDigit?: {
    afterDigit: number;
    sampleCount: number;
    nextDigitProbs: number[];
    bestSetup: {
      direction: 'OVER' | 'UNDER';
      barrier: number;
      hitRate: number;
      baseline: number;
      edge: number;
    };
  };
}

const analysisResponseSchema = {
  type: Type.OBJECT,
  properties: {
    primarySignal: {
      type: Type.OBJECT,
      properties: {
        direction: {
          type: Type.STRING,
          description: 'Must be strictly OVER or UNDER.',
        },
        barrier: {
          type: Type.INTEGER,
          description: 'Target digit barrier from 0 to 9.',
        },
        confidence: {
          type: Type.NUMBER,
          description: 'Calibrated signal strength percentage from 50 to 96 based strictly on observed statistical edge.',
        },
        patternName: {
          type: Type.STRING,
          description: 'Concise quantitative pattern name, e.g. High-Zone Streak Exhaustion or Post-Digit Markov Bias.',
        },
        empiricalWinRate: {
          type: Type.NUMBER,
          description: 'Observed win rate percentage from the provided data for this barrier setup.',
        },
        baselineWinRate: {
          type: Type.NUMBER,
          description: 'Theoretical uniform baseline percentage for this barrier (e.g. 70 for Under 7 or Over 2).',
        },
        edgeDelta: {
          type: Type.NUMBER,
          description: 'Percentage point difference between empirical/conditional win rate and baseline.',
        },
        rationale: {
          type: Type.STRING,
          description: '2-3 crisp sentences citing exact digits, frequencies, z-scores, streaks, or Markov percentages from the input.',
        },
        triggerCondition: {
          type: Type.STRING,
          description: 'Specific entry condition observed on the latest ticks (e.g. Enter on next tick after 3 consecutive digits >= 7).',
        },
        riskWarning: {
          type: Type.STRING,
          description: 'Concise risk caveat noting variance or sample limitations.',
        },
      },
      required: [
        'direction',
        'barrier',
        'confidence',
        'patternName',
        'empiricalWinRate',
        'baselineWinRate',
        'edgeDelta',
        'rationale',
        'triggerCondition',
        'riskWarning',
      ],
    },
    secondarySignal: {
      type: Type.OBJECT,
      properties: {
        direction: {
          type: Type.STRING,
          description: 'Must be strictly OVER or UNDER.',
        },
        barrier: {
          type: Type.INTEGER,
          description: 'Alternative barrier digit 0-9.',
        },
        confidence: {
          type: Type.NUMBER,
          description: 'Signal strength percentage 50-95.',
        },
        patternName: {
          type: Type.STRING,
        },
        empiricalWinRate: {
          type: Type.NUMBER,
        },
        rationale: {
          type: Type.STRING,
        },
      },
      required: [
        'direction',
        'barrier',
        'confidence',
        'patternName',
        'empiricalWinRate',
        'rationale',
      ],
    },
    marketRegime: {
      type: Type.STRING,
      description: 'One of: Mean-Reverting, Clustered, High Momentum, Uniform / Low Edge.',
    },
    regimeSummary: {
      type: Type.STRING,
      description: 'One-sentence summary of the live tick distribution regime.',
    },
  },
  required: ['primarySignal', 'secondarySignal', 'marketRegime', 'regimeSummary'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/ai/analyze', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured in the server environment. Set it in Settings > Secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const body = req.body as Partial<AnalyzeRequestBody>;
    if (!body || !Array.isArray(body.recentTicks) || body.recentTicks.length < 15) {
      res.status(400).json({
        error: 'At least 15 live Deriv ticks are required for AI pattern analysis.',
        code: 'INSUFFICIENT_DATA',
      });
      return;
    }

    const last50Digits = body.recentTicks.slice(-60).map((t) => t.lastDigit).join(', ');
    const latestTick = body.recentTicks[body.recentTicks.length - 1];

    const prompt = `Analyze this live Deriv synthetic index tick stream for Digits Over/Under high-probability patterns.

Market: ${body.symbolName ?? body.symbol} (${body.symbol})
Pip Size: ${body.pipSize}
Sample Window: ${body.windowSize} ticks
User Focus Barrier: ${body.selectedBarrier}
Latest Tick Quote: ${latestTick.formattedQuote} (Last Digit: ${latestTick.lastDigit}, Epoch: ${latestTick.epoch})

Chronological Last 60 Digits (oldest -> newest):
[${last50Digits}]

Digit Distribution (0-9 across ${body.windowSize} ticks):
${JSON.stringify(body.digitStats)}

Top Quantitative Barrier Setups (computed directly from live Deriv ticks):
${JSON.stringify(body.topBarrierSetups)}

Markov Conditional Transitions following Current Digit (${body.currentLastDigit}):
${JSON.stringify(body.markovForCurrentDigit ?? null)}

Instructions:
1. Evaluate valid Deriv Over/Under barriers:
   - OVER B wins if next tick's last digit > B (valid B: 0 to 8; e.g. OVER 1 = 80% baseline, OVER 2 = 70% baseline, OVER 4 = 50% baseline).
   - UNDER B wins if next tick's last digit < B (valid B: 1 to 9; e.g. UNDER 8 = 80% baseline, UNDER 7 = 70% baseline, UNDER 5 = 50% baseline).
2. Identify the highest-probability actionable setup by combining:
   - Losing streak exhaustion (mean reversion after consecutive ticks in the losing zone)
   - Multi-window hit rate edge (25-tick vs 100-tick vs full window vs theoretical baseline)
   - Conditional Markov transition probabilities immediately following digit ${body.currentLastDigit}
   - Digit z-score clustering or cold-digit rebound pressure.
3. Ground EVERY metric you mention strictly in the numbers provided above. Never invent or alter frequencies, quotes, or percentages.
4. Keep rationale concise, quantitative, and trader-ready.`;

    const callGeminiWithModel = async (model: string, withThinkingLow: boolean) => {
      return ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a quantitative financial microstructure analyst specializing in Deriv synthetic index last-digit Over/Under probability distributions, Markov transitions, and streak mean-reversion. Respond strictly in JSON matching the schema. Be objective and data-grounded.',
          responseMimeType: 'application/json',
          responseSchema: analysisResponseSchema,
          ...(withThinkingLow ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        },
      });
    };

    try {
      let response;
      let usedModelLabel = 'Gemini 4 Flash';
      let lastErr: unknown = null;

      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          response = await callGeminiWithModel('gemini-4-hydrogen', true);
          break;
        } catch (err: unknown) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : '';
          const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE');
          if (!isTransient) throw err;
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }

      if (!response) {
        try {
          response = await callGeminiWithModel('gemini-3.1-flash-lite', false);
          usedModelLabel = 'Gemini Flash Lite';
        } catch {
          throw lastErr ?? new Error('AI service is temporarily unavailable due to high demand.');
        }
      }

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'AI model returned an empty analysis payload.',
          code: 'EMPTY_RESPONSE',
        });
        return;
      }

      const parsed = JSON.parse(rawText);
      const normalizeDir = (d: string): 'OVER' | 'UNDER' =>
        String(d).toUpperCase().includes('UNDER') ? 'UNDER' : 'OVER';

      const clampBarrier = (dir: 'OVER' | 'UNDER', b: number): number => {
        const rounded = Math.round(Number(b));
        if (dir === 'OVER') return Math.max(0, Math.min(8, rounded));
        return Math.max(1, Math.min(9, rounded));
      };

      const pDir = normalizeDir(parsed.primarySignal.direction);
      const pBarrier = clampBarrier(pDir, parsed.primarySignal.barrier);
      const sDir = normalizeDir(parsed.secondarySignal.direction);
      const sBarrier = clampBarrier(sDir, parsed.secondarySignal.barrier);

      res.json({
        primarySignal: {
          ...parsed.primarySignal,
          direction: pDir,
          barrier: pBarrier,
        },
        secondarySignal: {
          ...parsed.secondarySignal,
          direction: sDir,
          barrier: sBarrier,
        },
        marketRegime: parsed.marketRegime,
        regimeSummary: parsed.regimeSummary,
        generatedAtEpoch: latestTick.epoch,
        model: usedModelLabel,
      });
    } catch (err: unknown) {
      const rawMessage = err instanceof Error ? err.message : 'Unknown error calling Gemini API';
      let cleanMessage = rawMessage;
      try {
        const parsedErr = JSON.parse(rawMessage);
        if (parsedErr?.error?.message) cleanMessage = parsedErr.error.message;
      } catch {
        // keep rawMessage
      }
      const status =
        rawMessage.includes('403') || rawMessage.includes('PERMISSION_DENIED')
          ? 403
          : rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')
            ? 429
            : rawMessage.includes('400') || rawMessage.includes('API_KEY_INVALID')
              ? 400
              : rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')
                ? 503
                : 500;
      res.status(status).json({
        error: cleanMessage,
        code: 'GEMINI_API_ERROR',
      });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'Requested API endpoint was not found.',
      code: 'API_NOT_FOUND',
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: (err?: unknown) => void) => {
    if (req.path.startsWith('/api/')) {
      const message = err instanceof Error ? err.message : 'Unexpected server request error.';
      res.status(400).json({
        error: message,
        code: 'API_REQUEST_ERROR',
      });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DigitEdge server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DigitEdge server:', err);
  process.exit(1);
});
