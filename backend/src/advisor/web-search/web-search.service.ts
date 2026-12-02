import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WEB_SEARCH_PROVIDERS } from './web-search.provider';
import type { SearchHit, WebSearchProvider } from './web-search.provider';

/**
 * Điều phối tìm kiếm web theo Strategy pattern:
 *  - Nếu đặt WEB_SEARCH_PROVIDER: chọn đúng nhà cung cấp đã đăng ký (không tự rơi sang nguồn khác nếu thiếu key).
 *  - Nếu bỏ trống: tự chọn nhà cung cấp đầu tiên có key theo thứ tự đăng ký trong AdvisorModule.
 */
@Injectable()
export class WebSearchService {
  private log = new Logger(WebSearchService.name);
  private readonly active: WebSearchProvider | null;
  private readonly disabledReason: string | null;

  constructor(config: ConfigService, @Inject(WEB_SEARCH_PROVIDERS) providers: readonly WebSearchProvider[]) {
    const byId = new Map(providers.map((p) => [p.id, p]));
    const requested = config.get<string>('WEB_SEARCH_PROVIDER')?.trim().toLowerCase() || null;

    if (requested) {
      const chosen = byId.get(requested);
      if (!chosen) {
        const supported = providers.map((p) => p.id).join(' | ');
        this.active = null;
        this.disabledReason = `WEB_SEARCH_PROVIDER "${requested}" không hợp lệ (chỉ hỗ trợ: ${supported})`;
        this.log.warn(this.disabledReason);
      } else if (!chosen.enabled) {
        this.active = null;
        this.disabledReason = `Chưa cấu hình ${chosen.envKey}`;
      } else {
        this.active = chosen;
        this.disabledReason = null;
      }
      return;
    }

    const firstEnabled = providers.find((p) => p.enabled) ?? null;
    this.active = firstEnabled;
    this.disabledReason = firstEnabled ? null : `Chưa cấu hình ${providers.map((p) => p.envKey).join(' hoặc ')}`;
  }

  get enabled() {
    return !!this.active;
  }

  get providerId() {
    return this.active?.id ?? null;
  }

  get providerName() {
    return this.active?.displayName ?? 'Web Search';
  }

  async search(query: string): Promise<SearchHit[]> {
    if (!this.active) throw new Error(this.disabledReason ?? 'Chưa cấu hình dịch vụ tìm kiếm web');
    return this.active.search(query);
  }
}
