import type { ConfigService } from '@nestjs/config';
import { TavilySearchProvider } from './tavily-search.provider';

const provider = (key?: string) =>
  new TavilySearchProvider({
    get: (k: string) => (k === 'TAVILY_API_KEY' ? key : undefined),
  } as unknown as ConfigService);

describe('TavilySearchProvider', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('bật khi có TAVILY_API_KEY, tắt khi trống hoặc chỉ có khoảng trắng', async () => {
    expect(provider(undefined).enabled).toBe(false);
    expect(provider('   ').enabled).toBe(false);
    expect(provider('tvly-abc').enabled).toBe(true);
    await expect(provider(undefined).search('FPT')).rejects.toThrow('Chưa cấu hình TAVILY_API_KEY');
  });

  it('gọi API Tavily đúng chuẩn và chuyển kết quả về SearchHit', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    global.fetch = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
        init: init ?? {},
      });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                title: '  Lãi suất điều hành NHNN  ',
                url: 'https://sbv.gov.vn/lai-suat',
                content: '  NHNN giữ nguyên lãi suất tái cấp vốn 4,5%/năm.  ',
                published_date: 'Thu, 16 Jul 2026 03:04:23 GMT',
              },
              {
                title: 'Bài không có ngày đăng',
                url: 'https://cafef.vn/bai-viet',
                content: 'Đoạn trích ngắn',
                published_date: null,
              },
              { title: '', url: 'https://example.com/no-title', content: 'bỏ qua' },
              { title: 'Thiếu URL', url: '   ', content: 'bỏ qua' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }) as typeof fetch;

    const hits = await provider('  tvly-secret-123  ').search('lãi suất điều hành NHNN');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.tavily.com/search');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({
      Authorization: 'Bearer tvly-secret-123',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      query: 'lãi suất điều hành NHNN',
      search_depth: 'basic',
      max_results: 10,
      include_published_date: true,
    });
    expect(hits).toEqual([
      {
        title: 'Lãi suất điều hành NHNN',
        url: 'https://sbv.gov.vn/lai-suat',
        snippet: 'NHNN giữ nguyên lãi suất tái cấp vốn 4,5%/năm.',
        date: 'Thu, 16 Jul 2026 03:04:23 GMT',
      },
      {
        title: 'Bài không có ngày đăng',
        url: 'https://cafef.vn/bai-viet',
        snippet: 'Đoạn trích ngắn',
        date: null,
      },
    ]);
  });

  it('ném lỗi kèm chi tiết khi Tavily trả lỗi JSON hoặc non-JSON', async () => {
    const p = provider('tvly-bad');

    global.fetch = jest.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ detail: { error: 'Unauthorized: missing or invalid API key.' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ) as typeof fetch;
    await expect(p.search('HPG')).rejects.toThrow('Tavily Search 401: Unauthorized: missing or invalid API key.');

    global.fetch = jest.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ detail: [{ msg: 'Field required' }] }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ) as typeof fetch;
    await expect(p.search('HPG')).rejects.toThrow('Tavily Search 400: Field required');

    global.fetch = jest.fn(() => Promise.resolve(new Response('Bad Gateway', { status: 502 }))) as typeof fetch;
    await expect(p.search('VN-Index')).rejects.toThrow('Tavily Search 502');
  });
});
