import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import WebSocket from 'ws';
import { CryptoQuote } from '../types';
import type { Candle } from './vietcap/history.adapter';

const WS_URL = 'wss://stream.binance.com:9443/ws/!miniTicker@arr';
const REST = 'https://api.binance.com/api/v3';
/**
 * Binance đẩy !miniTicker@arr khoảng mỗi giây. Im lặng lâu hơn mức này = kết nối chết lặng: mạng đứt rồi có lại nhưng
 * socket vẫn "ESTABLISHED", không có sự kiện close nên không bao giờ tự kết nối lại (sự cố 2026-11-27: giá đứng 7 giờ).
 */
export const WS_STALE_MS = 60_000;
const WS_WATCHDOG_MS = 15_000;

/** Các coin hiển thị trên bảng giá mặc định */
export const FEATURED_COINS = [
  'BTC',
  'ETH',
  'BNB',
  'SOL',
  'XRP',
  'DOGE',
  'ADA',
  'TRX',
  'TON',
  'AVAX',
  'LINK',
  'SUI',
  'DOT',
  'LTC',
  'NEAR',
  'SHIB',
].map((c) => `${c}USDT`);

/**
 * Giữ giá realtime của mọi cặp USDT trên Binance qua websocket.
 * Có REST làm phương án dự phòng khi websocket bị chặn/mất kết nối.
 */
@Injectable()
export class BinanceProvider implements OnModuleDestroy {
  private log = new Logger(BinanceProvider.name);
  private ws: WebSocket | null = null;
  private stopped = false;
  private watchdog: NodeJS.Timeout | null = null;
  /** Lần cuối websocket mở hoặc nhận tin nhắn (chỉ websocket, không tính REST) */
  private wsAliveAt = 0;
  readonly quotes = new Map<string, CryptoQuote>();
  /** Lần cuối nhận được giá (websocket hoặc REST) */
  lastMessageAt: Date | null = null;
  onUpdate: (changed: CryptoQuote[]) => void = () => {};

  async start() {
    await this.refreshRest();
    this.connect();
    this.watchdog = setInterval(() => this.checkStalled(), WS_WATCHDOG_MS);
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.watchdog) clearInterval(this.watchdog);
    this.ws?.close();
  }

  /**
   * Websocket im lặng quá WS_STALE_MS thì cắt hẳn (terminate, không chờ bắt tay đóng); sự kiện close sẽ kết nối lại.
   * Lấy giá REST ngay để bảng giá không đứng trong lúc chờ. Trả true khi đã cắt.
   */
  checkStalled(now = Date.now()): boolean {
    if (this.stopped || !this.ws || now - this.wsAliveAt <= WS_STALE_MS) return false;
    this.log.warn(`Binance websocket im lặng ${Math.round((now - this.wsAliveAt) / 1000)}s, cắt và kết nối lại`);
    this.wsAliveAt = now; // không cắt lặp lại trong lúc đang chờ kết nối lại
    this.ws.terminate();
    void this.refreshRest();
    return true;
  }

  private connect() {
    // handshakeTimeout: bắt tay treo (mạng chập chờn) thì báo lỗi + close để vòng thử lại chạy tiếp
    const ws = new WebSocket(WS_URL, { handshakeTimeout: 15_000 });
    this.ws = ws;
    this.wsAliveAt = Date.now();
    ws.on('open', () => {
      this.wsAliveAt = Date.now();
      this.log.log('Đã kết nối Binance websocket');
    });
    ws.on('message', (raw) => {
      this.wsAliveAt = Date.now();
      try {
        // binaryType mặc định của ws là nodebuffer
        const arr = JSON.parse((raw as Buffer).toString()) as BinanceMini[];
        const changed: CryptoQuote[] = [];
        for (const m of arr) {
          if (!m.s.endsWith('USDT')) continue;
          const q = toQuote(m.s, +m.c, +m.o, +m.h, +m.l, +m.q, m.E);
          this.quotes.set(m.s, q);
          changed.push(q);
        }
        if (changed.length) {
          this.lastMessageAt = new Date();
          this.onUpdate(changed);
        }
      } catch (e) {
        this.log.warn(`Lỗi parse Binance: ${(e as Error).message}`);
      }
    });
    ws.on('close', () => {
      if (this.stopped) return;
      this.log.warn('Mất kết nối Binance, thử lại sau 5s');
      setTimeout(() => this.connect(), 5000);
    });
    ws.on('error', (e) => this.log.warn(`Binance ws: ${e.message}`));
  }

  /**
   * Lấy giá 24h qua REST. Mặc định các coin hiển thị mặc định; worker (không giữ websocket) truyền thêm các cặp người dùng đang theo dõi.
   * Một cặp không tồn tại làm Binance từ chối cả lô, nên lỗi thì thử lại chỉ với danh sách mặc định.
   */
  async refreshRest(extra: string[] = []) {
    const wanted = [...new Set([...FEATURED_COINS, ...extra])];
    try {
      const rows = await this.ticker24h(wanted).catch((e: Error) => {
        if (wanted.length === FEATURED_COINS.length) throw e;
        this.log.warn(`Binance REST (${wanted.length} cặp): ${e.message}, thử lại với danh sách mặc định`);
        return this.ticker24h(FEATURED_COINS);
      });
      for (const t of rows) {
        this.quotes.set(
          t.symbol,
          toQuote(t.symbol, +t.lastPrice, +t.openPrice, +t.highPrice, +t.lowPrice, +t.quoteVolume, t.closeTime),
        );
      }
      if (rows.length) this.lastMessageAt = new Date();
    } catch (e) {
      this.log.warn(`Binance REST: ${(e as Error).message}`);
    }
  }

  private async ticker24h(symbols: string[]) {
    const r = await fetch(`${REST}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`, {
      signal: AbortSignal.timeout(15000),
    });
    const rows = (await r.json()) as unknown;
    if (!r.ok || !Array.isArray(rows)) throw new Error(`HTTP ${r.status}`);
    return rows as {
      symbol: string;
      lastPrice: string;
      openPrice: string;
      highPrice: string;
      lowPrice: string;
      quoteVolume: string;
      closeTime: number;
    }[];
  }

  async history(symbol: string, days: number): Promise<Candle[]> {
    const r = await fetch(`${REST}/klines?symbol=${symbol}&interval=1d&limit=${Math.min(days, 1000)}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`Binance ${r.status}: không có cặp ${symbol}`);
    const rows = (await r.json()) as (string | number)[][];
    return rows.map((k) => ({
      time: Math.floor(Number(k[0]) / 1000),
      open: +k[1],
      high: +k[2],
      low: +k[3],
      close: +k[4],
      volume: +k[7],
    }));
  }
}

function toQuote(
  symbol: string,
  price: number,
  open: number,
  high: number,
  low: number,
  quoteVolume: number,
  time: number,
): CryptoQuote {
  return {
    symbol,
    base: symbol.replace(/USDT$/, ''),
    price,
    open24h: open,
    changePct: open ? ((price - open) / open) * 100 : 0,
    high,
    low,
    quoteVolume,
    time,
  };
}

interface BinanceMini {
  E: number;
  s: string;
  c: string;
  o: string;
  h: string;
  l: string;
  q: string;
}
