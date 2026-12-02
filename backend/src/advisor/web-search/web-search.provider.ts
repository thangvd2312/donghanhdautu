export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  date: string | null;
}

/**
 * Strategy / Adapter chung cho các dịch vụ tìm kiếm web (Tavily, MiniMax, ...).
 * Thêm nhà cung cấp mới: cài đặt interface này và đăng ký trong AdvisorModule (WEB_SEARCH_PROVIDERS).
 */
export interface WebSearchProvider {
  readonly id: string;
  readonly displayName: string;
  readonly envKey: string;
  readonly enabled: boolean;
  search(query: string): Promise<SearchHit[]>;
}

export const WEB_SEARCH_PROVIDERS = Symbol('WEB_SEARCH_PROVIDERS');
