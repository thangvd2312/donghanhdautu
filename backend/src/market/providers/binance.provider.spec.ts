import { BinanceProvider, WS_STALE_MS } from './binance.provider';

/** Truy cập trạng thái nội bộ để giả lập một websocket đang mở mà không kết nối mạng thật */
type Internals = { ws: { terminate: jest.Mock } | null; wsAliveAt: number; stopped: boolean };

function setup(aliveAt: number) {
  const p = new BinanceProvider();
  const refresh = jest.spyOn(p, 'refreshRest').mockResolvedValue();
  const ws = { terminate: jest.fn() };
  Object.assign(p as unknown as Internals, { ws, wsAliveAt: aliveAt });
  return { p, ws, refresh };
}

describe('BinanceProvider: phát hiện websocket chết lặng', () => {
  const t0 = 1_800_000_000_000;

  it('còn nhận tin trong 60 giây: không đụng vào kết nối', () => {
    const { p, ws, refresh } = setup(t0);
    expect(p.checkStalled(t0 + WS_STALE_MS)).toBe(false);
    expect(ws.terminate).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('im lặng quá 60 giây: cắt kết nối (để close tự kết nối lại) và lấy giá REST ngay', () => {
    const { p, ws, refresh } = setup(t0);
    expect(p.checkStalled(t0 + WS_STALE_MS + 1)).toBe(true);
    expect(ws.terminate).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('vừa cắt xong thì lượt kiểm tra kế tiếp không cắt lặp lại trong lúc chờ kết nối lại', () => {
    const { p, ws } = setup(t0);
    p.checkStalled(t0 + WS_STALE_MS + 1);
    expect(p.checkStalled(t0 + WS_STALE_MS + 15_000)).toBe(false);
    expect(ws.terminate).toHaveBeenCalledTimes(1);
  });

  it('đã dừng (app đang tắt) thì không làm gì', () => {
    const { p, ws } = setup(t0);
    (p as unknown as Internals).stopped = true;
    expect(p.checkStalled(t0 + 10 * WS_STALE_MS)).toBe(false);
    expect(ws.terminate).not.toHaveBeenCalled();
  });
});
