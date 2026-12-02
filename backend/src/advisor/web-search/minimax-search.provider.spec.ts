import type { ConfigService } from '@nestjs/config';
import { MinimaxSearchProvider } from './minimax-search.provider';

const provider = (key?: string) =>
  new MinimaxSearchProvider({
    get: (k: string) => (k === 'MINIMAX_API_KEY' ? key : undefined),
  } as unknown as ConfigService);

describe('MinimaxSearchProvider', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('bật khi có MINIMAX_API_KEY, tắt khi trống hoặc chỉ có khoảng trắng', async () => {
    expect(provider(undefined).enabled).toBe(false);
    expect(provider('   ').enabled).toBe(false);
    expect(provider('mm-abc').enabled).toBe(true);
    await expect(provider(undefined).search('FPT')).rejects.toThrow('Chưa cấu hình MINIMAX_API_KEY');
  });

  it('gọi API MiniMax đúng chuẩn và chuyển kết quả organic về SearchHit', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    global.fetch = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
        init: init ?? {},
      });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            base_resp: { status_code: 0, status_msg: 'success' },
            organic: [
              {
                title: '  KQKD FPT quý 3  ',
                link: 'https://cafef.vn/fpt-q3',
                snippet: '  Lợi nhuận tăng 20%. ',
                date: '2026-10-20',
              },
              { title: 'Không có link', link: '', snippet: 'bỏ qua' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }) as typeof fetch;

    const hits = await provider('  mm-secret  ').search('KQKD FPT');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.minimax.io/v1/coding_plan/search');
    expect(calls[0].init.headers).toEqual({
      Authorization: 'Bearer mm-secret',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ q: 'KQKD FPT' });
    expect(hits).toEqual([
      {
        title: 'KQKD FPT quý 3',
        url: 'https://cafef.vn/fpt-q3',
        snippet: 'Lợi nhuận tăng 20%.',
        date: '2026-10-20',
      },
    ]);
  });

  it('ném lỗi khi MiniMax trả HTTP lỗi hoặc base_resp khác 0', async () => {
    const p = provider('mm-expired');

    global.fetch = jest.fn(() => Promise.resolve(new Response('Unauthorized', { status: 401 }))) as typeof fetch;
    await expect(p.search('HPG')).rejects.toThrow('MiniMax Search 401');

    global.fetch = jest.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ base_resp: { status_code: 1004, status_msg: 'token expired' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ) as typeof fetch;
    await expect(p.search('HPG')).rejects.toThrow('MiniMax Search: token expired');
  });
});
