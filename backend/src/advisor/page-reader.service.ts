import { Readability } from '@mozilla/readability';
import { Injectable } from '@nestjs/common';
import { JSDOM, VirtualConsole } from 'jsdom';
import { isIP } from 'net';

interface PageContent {
  url: string;
  title: string;
  siteName: string | null;
  publishedAt: string | null;
  /** Nội dung chính đã bỏ menu/quảng cáo, cắt tối đa MAX_CHARS */
  text: string;
  truncated: boolean;
}

const MAX_CHARS = 8000;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

/** Tải trang web công cộng và rút phần nội dung chính bằng Readability (chặn truy cập địa chỉ nội bộ). */
@Injectable()
export class PageReaderService {
  async read(rawUrl: string): Promise<PageContent> {
    const url = this.assertPublicUrl(rawUrl);
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) throw new Error(`Không tải được trang (HTTP ${r.status})`);
    const type = r.headers.get('content-type') ?? '';
    if (!/html|xml/.test(type)) throw new Error(`Trang không phải HTML (${type.split(';')[0]})`);
    const len = Number(r.headers.get('content-length') ?? 0);
    if (len > MAX_HTML_BYTES) throw new Error('Trang quá lớn');
    const html = (await r.text()).slice(0, MAX_HTML_BYTES);

    // Tắt log lỗi CSS/JS của jsdom — trang báo thường có nhiều stylesheet lạ
    const finalUrl = r.url || url;
    const virtualConsole = new VirtualConsole();
    const dom = new JSDOM(html, { url: finalUrl, virtualConsole });
    const doc = dom.window.document;
    const meta = (sel: string) => doc.querySelector(sel)?.getAttribute('content') ?? null;
    const publishedAt =
      meta('meta[property="article:published_time"]') ??
      meta('meta[name="pubdate"]') ??
      meta('meta[itemprop="datePublished"]') ??
      meta('meta[name="date"]');
    const article = new Readability(doc).parse();
    dom.window.close();

    const text = (article?.textContent ?? doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) throw new Error('Không rút được nội dung từ trang');
    return {
      url: finalUrl,
      title: article?.title || doc.title || url,
      siteName: article?.siteName ?? meta('meta[property="og:site_name"]'),
      publishedAt,
      text: text.slice(0, MAX_CHARS),
      truncated: text.length > MAX_CHARS,
    };
  }

  /** Chỉ cho phép http(s) tới host công cộng — URL do model đưa ra là dữ liệu không tin cậy */
  private assertPublicUrl(raw: string) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      throw new Error('URL không hợp lệ');
    }
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Chỉ hỗ trợ http/https');
    const host = u.hostname.toLowerCase();
    const privateIp =
      isIP(host) && /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/.test(host);
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || privateIp) {
      throw new Error('Không được truy cập địa chỉ nội bộ');
    }
    return u.toString();
  }
}
