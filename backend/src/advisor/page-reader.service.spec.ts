import { PageReaderService } from './page-reader.service';

describe('PageReaderService', () => {
  const reader = new PageReaderService();
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('chặn URL không hợp lệ, giao thức lạ và địa chỉ nội bộ (SSRF)', async () => {
    await expect(reader.read('khong-phai-url')).rejects.toThrow('URL không hợp lệ');
    await expect(reader.read('file:///etc/passwd')).rejects.toThrow('Chỉ hỗ trợ http/https');
    await expect(reader.read('http://localhost:3000/api')).rejects.toThrow('Không được truy cập địa chỉ nội bộ');
    await expect(reader.read('http://127.0.0.1/secret')).rejects.toThrow('Không được truy cập địa chỉ nội bộ');
    await expect(reader.read('http://169.254.169.254/latest/meta-data')).rejects.toThrow(
      'Không được truy cập địa chỉ nội bộ',
    );
    await expect(reader.read('http://service.internal/metrics')).rejects.toThrow('Không được truy cập địa chỉ nội bộ');
  });

  it('từ chối phản hồi không phải HTML hoặc trang quá lớn', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve(new Response('{"a":1}', { status: 200, headers: { 'Content-Type': 'application/json' } })),
    ) as typeof fetch;
    await expect(reader.read('https://example.com/data.json')).rejects.toThrow('Trang không phải HTML');

    global.fetch = jest.fn(() =>
      Promise.resolve(
        new Response('<html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html', 'Content-Length': String(4 * 1024 * 1024) },
        }),
      ),
    ) as typeof fetch;
    await expect(reader.read('https://example.com/huge')).rejects.toThrow('Trang quá lớn');
  });

  it('rút nội dung chính, tiêu đề, siteName và ngày đăng từ HTML', async () => {
    const bodyText =
      'Ngân hàng Nhà nước giữ ổn định lãi suất điều hành trong quý 4 năm 2026 để hỗ trợ tăng trưởng. '.repeat(5);
    const html = `<!doctype html>
      <html>
        <head>
          <title>Lãi suất điều hành quý 4</title>
          <meta property="og:site_name" content="VnExpress" />
          <meta property="article:published_time" content="2026-11-15T08:00:00+07:00" />
        </head>
        <body>
          <nav>Trang chủ | Chứng khoán | Kinh doanh</nav>
          <article><h1>Lãi suất điều hành quý 4</h1><p>${bodyText}</p></article>
        </body>
      </html>`;
    global.fetch = jest.fn(() =>
      Promise.resolve(new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })),
    ) as typeof fetch;

    const page = await reader.read('https://vnexpress.net/lai-suat');
    expect(page.url).toBe('https://vnexpress.net/lai-suat');
    expect(page.title).toContain('Lãi suất điều hành quý 4');
    expect(page.siteName).toBe('VnExpress');
    expect(page.publishedAt).toBe('2026-11-15T08:00:00+07:00');
    expect(page.text).toContain('Ngân hàng Nhà nước giữ ổn định lãi suất điều hành');
    expect(page.truncated).toBe(false);
  });

  it('cắt nội dung quá 8.000 ký tự và đánh dấu truncated = true', async () => {
    const longText = 'Nội dung báo cáo tài chính doanh nghiệp niêm yết. '.repeat(250);
    const html = `<html><head><title>Bài dài</title></head><body><article><p>${longText}</p></article></body></html>`;
    global.fetch = jest.fn(() =>
      Promise.resolve(new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } })),
    ) as typeof fetch;

    const page = await reader.read('https://cafef.vn/bai-dai');
    expect(page.text.length).toBe(8000);
    expect(page.truncated).toBe(true);
  });
});
