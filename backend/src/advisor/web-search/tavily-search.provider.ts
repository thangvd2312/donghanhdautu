import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SearchHit, WebSearchProvider } from './web-search.provider';

const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
const TIMEOUT_MS = 20_000;

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
  published_date?: string | null;
}

interface TavilyErrorBody {
  detail?: string | { error?: string } | { msg?: string }[];
}

@Injectable()
export class TavilySearchProvider implements WebSearchProvider {
  readonly id = 'tavily';
  readonly displayName = 'Tavily Search';
  readonly envKey = 'TAVILY_API_KEY';

  private log = new Logger(TavilySearchProvider.name);
  private key: string | null;

  constructor(config: ConfigService) {
    this.key = config.get<string>(this.envKey)?.trim() || null;
  }

  get enabled() {
    return !!this.key;
  }

  async search(query: string): Promise<SearchHit[]> {
    if (!this.key) throw new Error(`Chưa cấu hình ${this.envKey}`);
    const r = await fetch(TAVILY_SEARCH_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        search_depth: 'basic',
        max_results: 10,
        include_published_date: true,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) {
      const detail = await this.readError(r);
      const msg = detail ? `${this.displayName} ${r.status}: ${detail}` : `${this.displayName} ${r.status}`;
      this.log.warn(msg);
      throw new Error(msg);
    }
    const d = (await r.json()) as { results?: TavilyResult[] };
    return (d.results ?? [])
      .filter((o) => o.url?.trim() && o.title?.trim())
      .map((o) => ({
        title: o.title!.trim(),
        url: o.url!.trim(),
        snippet: (o.content ?? '').trim(),
        date: o.published_date?.trim() || null,
      }));
  }

  private async readError(r: Response): Promise<string> {
    try {
      const body = (await r.json()) as TavilyErrorBody;
      if (typeof body.detail === 'string') return body.detail;
      if (Array.isArray(body.detail)) {
        return body.detail
          .map((item) => item.msg)
          .filter(Boolean)
          .join('; ');
      }
      if (body.detail && typeof body.detail.error === 'string') return body.detail.error;
    } catch {
      /* phản hồi lỗi không phải JSON */
    }
    return '';
  }
}
