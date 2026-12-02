import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SearchHit, WebSearchProvider } from './web-search.provider';

const MINIMAX_SEARCH_URL = 'https://api.minimax.io/v1/coding_plan/search';
const TIMEOUT_MS = 20_000;

interface MinimaxResponse {
  organic?: { title?: string; link?: string; snippet?: string; date?: string }[];
  base_resp?: { status_code: number; status_msg: string };
}

@Injectable()
export class MinimaxSearchProvider implements WebSearchProvider {
  readonly id = 'minimax';
  readonly displayName = 'MiniMax Search';
  readonly envKey = 'MINIMAX_API_KEY';

  private log = new Logger(MinimaxSearchProvider.name);
  private key: string | null;

  constructor(config: ConfigService) {
    this.key = config.get<string>(this.envKey)?.trim() || null;
  }

  get enabled() {
    return !!this.key;
  }

  async search(query: string): Promise<SearchHit[]> {
    if (!this.key) throw new Error(`Chưa cấu hình ${this.envKey}`);
    const r = await fetch(MINIMAX_SEARCH_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) {
      const msg = `${this.displayName} ${r.status}`;
      this.log.warn(msg);
      throw new Error(msg);
    }
    const d = (await r.json()) as MinimaxResponse;
    if (d.base_resp && d.base_resp.status_code !== 0) {
      const msg = `${this.displayName}: ${d.base_resp.status_msg}`;
      this.log.warn(msg);
      throw new Error(msg);
    }
    return (d.organic ?? [])
      .filter((o) => o.link?.trim() && o.title?.trim())
      .map((o) => ({
        title: o.title!.trim(),
        url: o.link!.trim(),
        snippet: (o.snippet ?? '').trim(),
        date: o.date?.trim() || null,
      }));
  }
}
