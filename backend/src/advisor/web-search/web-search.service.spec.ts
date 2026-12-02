import type { ConfigService } from '@nestjs/config';
import type { SearchHit, WebSearchProvider } from './web-search.provider';
import { WebSearchService } from './web-search.service';

function fakeProvider(id: string, displayName: string, envKey: string, enabled: boolean) {
  const queries: string[] = [];
  const p: WebSearchProvider = {
    id,
    displayName,
    envKey,
    enabled,
    search: (q: string): Promise<SearchHit[]> => {
      queries.push(q);
      return Promise.resolve([{ title: `${id}: ${q}`, url: `https://${id}.test`, snippet: 'ok', date: null }]);
    },
  };
  return { p, queries };
}

const config = (provider?: string) =>
  ({ get: (k: string) => (k === 'WEB_SEARCH_PROVIDER' ? provider : undefined) }) as unknown as ConfigService;

describe('WebSearchService', () => {
  it('tự chọn nhà cung cấp đầu tiên có key theo thứ tự ưu tiên khi không đặt WEB_SEARCH_PROVIDER', async () => {
    const tavily = fakeProvider('tavily', 'Tavily Search', 'TAVILY_API_KEY', true);
    const minimax = fakeProvider('minimax', 'MiniMax Search', 'MINIMAX_API_KEY', true);

    const svc = new WebSearchService(config(undefined), [tavily.p, minimax.p]);
    expect(svc.enabled).toBe(true);
    expect(svc.providerId).toBe('tavily');
    expect(svc.providerName).toBe('Tavily Search');

    const hits = await svc.search('FPT');
    expect(hits[0].title).toBe('tavily: FPT');
    expect(tavily.queries).toEqual(['FPT']);
    expect(minimax.queries).toEqual([]);
  });

  it('tự dùng nhà cung cấp tiếp theo nếu nhà cung cấp ưu tiên không có key', async () => {
    const tavily = fakeProvider('tavily', 'Tavily Search', 'TAVILY_API_KEY', false);
    const minimax = fakeProvider('minimax', 'MiniMax Search', 'MINIMAX_API_KEY', true);

    const svc = new WebSearchService(config(undefined), [tavily.p, minimax.p]);
    expect(svc.enabled).toBe(true);
    expect(svc.providerId).toBe('minimax');
    expect(svc.providerName).toBe('MiniMax Search');
    expect((await svc.search('HPG'))[0].title).toBe('minimax: HPG');
  });

  it('chuyển đổi nhà cung cấp bằng WEB_SEARCH_PROVIDER (không phân biệt hoa thường / khoảng trắng)', async () => {
    const tavily = fakeProvider('tavily', 'Tavily Search', 'TAVILY_API_KEY', true);
    const minimax = fakeProvider('minimax', 'MiniMax Search', 'MINIMAX_API_KEY', true);

    const svc = new WebSearchService(config('  MiniMax  '), [tavily.p, minimax.p]);
    expect(svc.enabled).toBe(true);
    expect(svc.providerId).toBe('minimax');
    expect(svc.providerName).toBe('MiniMax Search');
    await svc.search('VCB');
    expect(minimax.queries).toEqual(['VCB']);
    expect(tavily.queries).toEqual([]);
  });

  it('không tự rơi sang nhà cung cấp khác khi đã chỉ định WEB_SEARCH_PROVIDER nhưng thiếu key', async () => {
    const tavily = fakeProvider('tavily', 'Tavily Search', 'TAVILY_API_KEY', false);
    const minimax = fakeProvider('minimax', 'MiniMax Search', 'MINIMAX_API_KEY', true);

    const svc = new WebSearchService(config('tavily'), [tavily.p, minimax.p]);
    expect(svc.enabled).toBe(false);
    expect(svc.providerId).toBeNull();
    await expect(svc.search('FPT')).rejects.toThrow('Chưa cấu hình TAVILY_API_KEY');
  });

  it('tắt và báo rõ danh sách hợp lệ khi WEB_SEARCH_PROVIDER không khớp nhà cung cấp nào', async () => {
    const tavily = fakeProvider('tavily', 'Tavily Search', 'TAVILY_API_KEY', true);
    const minimax = fakeProvider('minimax', 'MiniMax Search', 'MINIMAX_API_KEY', true);

    const svc = new WebSearchService(config('brave'), [tavily.p, minimax.p]);
    expect(svc.enabled).toBe(false);
    await expect(svc.search('FPT')).rejects.toThrow(
      'WEB_SEARCH_PROVIDER "brave" không hợp lệ (chỉ hỗ trợ: tavily | minimax)',
    );
  });

  it('tắt và báo thiếu key khi không có nhà cung cấp nào được bật', async () => {
    const tavily = fakeProvider('tavily', 'Tavily Search', 'TAVILY_API_KEY', false);
    const minimax = fakeProvider('minimax', 'MiniMax Search', 'MINIMAX_API_KEY', false);

    const svc = new WebSearchService(config(undefined), [tavily.p, minimax.p]);
    expect(svc.enabled).toBe(false);
    expect(svc.providerName).toBe('Web Search');
    await expect(svc.search('FPT')).rejects.toThrow('Chưa cấu hình TAVILY_API_KEY hoặc MINIMAX_API_KEY');
  });
});
