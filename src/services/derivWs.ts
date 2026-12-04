import type { DerivConnectionStatus, RawTick } from '../types/deriv';
import { extractLastDigit } from '../utils/digitAnalytics';

interface DerivActiveSymbolRaw {
  symbol?: string;
  underlying_symbol?: string;
  display_name?: string;
  underlying_symbol_name?: string;
  pip?: number;
  pip_size?: number;
}

interface DerivTickMessage {
  msg_type?: string;
  error?: { message?: string; code?: string };
  subscription?: { id?: string };
  history?: {
    prices: number[];
    times: number[];
  };
  pip_size?: number;
  tick?: {
    epoch: number;
    quote: number;
    pip_size?: number;
    symbol: string;
    id?: string;
  };
  active_symbols?: DerivActiveSymbolRaw[];
  proposal?: {
    ask_price?: number;
    payout?: number;
    spot?: number;
  };
  echo_req?: {
    contract_type?: string;
    barrier?: string;
    proposal?: number;
    symbol?: string;
  };
}

export interface DerivStreamCallbacks {
  onStatusChange: (status: DerivConnectionStatus, message?: string) => void;
  onHistory: (symbol: string, ticks: RawTick[], pipSize: number) => void;
  onTick: (symbol: string, tick: RawTick) => void;
  onActiveSymbols?: (symbols: Array<{ symbol: string; displayName: string; pipSize: number }>) => void;
  onProposalQuote?: (symbol: string, key: string, netMultiplier: number) => void;
}

const PUBLIC_OPTIONS_WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

export class DerivStreamClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private currentSymbol = 'R_100';
  private customAppId = '';
  private currentPipSize = 2;
  private activeSubscriptionId: string | null = null;
  private lastQuote: number | null = null;
  private disposed = false;
  private callbacks: DerivStreamCallbacks;

  constructor(callbacks: DerivStreamCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(symbol: string, appId = '', fallbackPipSize = 2): void {
    this.disposed = false;
    this.currentSymbol = symbol;
    this.customAppId = appId.trim();
    this.currentPipSize = fallbackPipSize;
    this.activeSubscriptionId = null;
    this.lastQuote = null;
    this.clearTimers();

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }

    this.callbacks.onStatusChange(
      this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
      `Connecting to Deriv live feed (${this.currentSymbol})`,
    );

    // Use Deriv's live Options Public WS by default; allow custom App ID via legacy v3 if explicitly provided
    const useLegacyAppId = this.customAppId !== '' && this.customAppId !== '1089';
    const url = useLegacyAppId
      ? `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(this.customAppId)}`
      : PUBLIC_OPTIONS_WS_URL;

    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      if (this.disposed || this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.callbacks.onStatusChange('live', `Live stream active · ${this.currentSymbol}`);

      socket.send(JSON.stringify({ active_symbols: 'brief' }));
      this.subscribeSymbol(this.currentSymbol);

      this.pingTimer = window.setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ ping: 1 }));
        }
      }, 25000);
    };

    socket.onmessage = (event) => {
      if (this.disposed || this.ws !== socket) return;
      try {
        const data = JSON.parse(String(event.data)) as DerivTickMessage;
        if (data.error) {
          // Do not mark stream offline if optional metadata or proposal lookup fails
          if (
            data.msg_type === 'active_symbols' ||
            data.msg_type === 'forget' ||
            data.msg_type === 'proposal' ||
            data.echo_req?.proposal === 1
          ) {
            return;
          }
          this.callbacks.onStatusChange(
            'error',
            data.error.message || 'Deriv API returned an error.',
          );
          return;
        }

        if (data.msg_type === 'proposal' && data.proposal && data.echo_req) {
          const ask = Number(data.proposal.ask_price ?? 0);
          const payout = Number(data.proposal.payout ?? 0);
          const ct = data.echo_req.contract_type ?? '';
          const bar = data.echo_req.barrier ?? '';
          const sym = data.echo_req.symbol ?? this.currentSymbol;
          if (ask > 0 && payout > ask && bar !== '') {
            const dir = ct === 'DIGITOVER' ? 'OVER' : ct === 'DIGITUNDER' ? 'UNDER' : '';
            if (dir) {
              const netMult = Number(((payout - ask) / ask).toFixed(3));
              this.callbacks.onProposalQuote?.(sym, `${dir}_${bar}`, netMult);
            }
          }
        }

        if (data.msg_type === 'active_symbols' && Array.isArray(data.active_symbols)) {
          const parsedSymbols = data.active_symbols
            .map((s) => {
              const sym = s.underlying_symbol ?? s.symbol ?? '';
              const name = s.underlying_symbol_name ?? s.display_name ?? sym;
              const pipVal = s.pip_size ?? s.pip ?? 0.01;
              return {
                symbol: sym,
                displayName: name,
                pipSize: Math.max(0, Math.round(-Math.log10(pipVal || 0.01))),
              };
            })
            .filter((s) => s.symbol !== '');
          this.callbacks.onActiveSymbols?.(parsedSymbols);
        }

        if (data.msg_type === 'history' && data.history) {
          if (data.subscription?.id) {
            this.activeSubscriptionId = data.subscription.id;
          }
          const pipSize = typeof data.pip_size === 'number' ? data.pip_size : this.currentPipSize;
          this.currentPipSize = pipSize;
          const { prices, times } = data.history;
          const historyTicks: RawTick[] = [];

          for (let i = 0; i < prices.length; i += 1) {
            const quote = Number(prices[i]);
            const epoch = Number(times[i]);
            const prev = i > 0 ? Number(prices[i - 1]) : quote;
            const { formattedQuote, lastDigit } = extractLastDigit(quote, pipSize);
            historyTicks.push({
              epoch,
              quote,
              pipSize,
              formattedQuote,
              lastDigit,
              delta: Number((quote - prev).toFixed(pipSize)),
            });
          }

          if (historyTicks.length > 0) {
            this.lastQuote = historyTicks[historyTicks.length - 1].quote;
          }
          this.callbacks.onStatusChange('live', `Live stream active · ${this.currentSymbol}`);
          this.callbacks.onHistory(this.currentSymbol, historyTicks, pipSize);
        }

        if (data.msg_type === 'tick' && data.tick) {
          if (data.tick.symbol !== this.currentSymbol) return;
          if (data.subscription?.id) {
            this.activeSubscriptionId = data.subscription.id;
          }
          const pipSize =
            typeof data.tick.pip_size === 'number' ? data.tick.pip_size : this.currentPipSize;
          this.currentPipSize = pipSize;
          const quote = Number(data.tick.quote);
          const prev = this.lastQuote ?? quote;
          this.lastQuote = quote;
          const { formattedQuote, lastDigit } = extractLastDigit(quote, pipSize);

          const tick: RawTick = {
            epoch: Number(data.tick.epoch),
            quote,
            pipSize,
            formattedQuote,
            lastDigit,
            delta: Number((quote - prev).toFixed(pipSize)),
          };
          this.callbacks.onStatusChange('live', `Live stream active · ${this.currentSymbol}`);
          this.callbacks.onTick(this.currentSymbol, tick);
        }
      } catch {
        // ignore malformed frames
      }
    };

    socket.onerror = () => {
      if (this.disposed || this.ws !== socket) return;
      this.callbacks.onStatusChange(
        'error',
        'WebSocket connection to Deriv experienced a network error.',
      );
    };

    socket.onclose = () => {
      if (this.disposed || this.ws !== socket) return;
      this.clearTimers();
      this.scheduleReconnect();
    };
  }

  public switchSymbol(symbol: string, fallbackPipSize = 2): void {
    this.currentSymbol = symbol;
    this.currentPipSize = fallbackPipSize;
    this.lastQuote = null;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.activeSubscriptionId) {
        this.ws.send(JSON.stringify({ forget: this.activeSubscriptionId }));
        this.activeSubscriptionId = null;
      }
      this.subscribeSymbol(symbol);
    } else {
      this.connect(symbol, this.customAppId, fallbackPipSize);
    }
  }

  private subscribeSymbol(symbol: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        ticks_history: symbol,
        adjust_start_time: 1,
        count: 500,
        end: 'latest',
        style: 'ticks',
        subscribe: 1,
      }),
    );
  }

  public requestProposalQuotes(symbol: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pairs: Array<{ contractType: 'DIGITOVER' | 'DIGITUNDER'; barrier: number }> = [
      { contractType: 'DIGITOVER', barrier: 1 },
      { contractType: 'DIGITOVER', barrier: 2 },
      { contractType: 'DIGITOVER', barrier: 3 },
      { contractType: 'DIGITOVER', barrier: 4 },
      { contractType: 'DIGITOVER', barrier: 5 },
      { contractType: 'DIGITUNDER', barrier: 8 },
      { contractType: 'DIGITUNDER', barrier: 7 },
      { contractType: 'DIGITUNDER', barrier: 6 },
      { contractType: 'DIGITUNDER', barrier: 5 },
      { contractType: 'DIGITUNDER', barrier: 4 },
    ];
    for (const pair of pairs) {
      this.ws.send(
        JSON.stringify({
          proposal: 1,
          amount: 10,
          basis: 'stake',
          contract_type: pair.contractType,
          currency: 'USD',
          duration: 1,
          duration_unit: 't',
          symbol,
          barrier: String(pair.barrier),
        }),
      );
    }
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts += 1;
    const delay = Math.min(10000, 1200 * Math.pow(1.5, Math.min(5, this.reconnectAttempts)));
    this.callbacks.onStatusChange(
      'reconnecting',
      `Reconnecting to Deriv in ${Math.round(delay / 1000)}s...`,
    );
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.disposed) {
        this.connect(this.currentSymbol, this.customAppId, this.currentPipSize);
      }
    }, delay);
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  public disconnect(): void {
    this.disposed = true;
    this.clearTimers();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN && this.activeSubscriptionId) {
          this.ws.send(JSON.stringify({ forget: this.activeSubscriptionId }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.callbacks.onStatusChange('disconnected', 'Disconnected from Deriv feed');
  }
}
