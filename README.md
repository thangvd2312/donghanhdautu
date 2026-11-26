# Đồng Hành Đầu Tư

Web xem giá realtime (cổ phiếu VN, vàng, crypto, tỷ giá) cho nhà đầu tư cá nhân người Việt, kèm một **cố vấn AI** biết hồ sơ rủi ro và danh mục của từng người, phân tích có dẫn nguồn và chủ động cảnh báo khi tài sản biến động.

## Tài liệu

- [Review mức hoàn thành, tiêu chí nghiệm thu và backlog tính năng miễn phí](docs/IMPLEMENTATION_REVIEW.md).
- [Phản hồi sửa lỗi N1–N6](docs/DEV_RESPONSE_N1-N6.md) · [Báo cáo bàn giao tháng 10/2026](docs/DEV_REPORT_2026-10.md).
- [Kiến trúc: ranh giới module, quy ước thư mục](ARCHITECTURE.md).

## Chạy thử

Yêu cầu: Node 22+, Docker.

```bash
# 1. Database (+ OpenSearch cho tìm tin, tuỳ chọn: thêm --profile search, rồi OPENSEARCH_URL=http://localhost:9201)
docker compose up -d

# 2. Backend (http://localhost:3000)
cd backend
cp .env.example .env          # rồi điền LLM_API_KEY (+ GOOGLE_CLIENT_ID nếu dùng đăng nhập Google)
npm install
npx prisma migrate deploy
npm run start:dev

# 3. Frontend (http://localhost:5173)
cd ../frontend
npm install
npm run dev
```

Mở http://localhost:5173, đăng nhập bằng Google hoặc email, làm khảo sát 10 câu, nhập tài sản đang có. Tài khoản mới được mời làm khảo sát trước (có nút "Để sau"); trang đích ban đầu được giữ qua đăng ký và khảo sát.

### Bật đăng nhập Google

1. Vào https://console.cloud.google.com/apis/credentials → **Create credentials → OAuth client ID** → loại **Web application**.
2. **Authorized JavaScript origins**: thêm `http://localhost:5173` (và domain thật khi deploy).
3. Copy Client ID vào `backend/.env`: `GOOGLE_CLIENT_ID="xxxx.apps.googleusercontent.com"`, khởi động lại backend.

Không có `GOOGLE_CLIENT_ID` thì nút Google tự ẩn. Email đã đăng ký bằng mật khẩu mà sau đó đăng nhập Google (cùng email) sẽ được gộp vào cùng một tài khoản.

Không có `LLM_API_KEY` thì mọi thứ vẫn chạy, trừ chat cố vấn; thông báo biến động vẫn bắn nhưng dùng câu chữ mẫu thay vì lời khuyên cá nhân hoá.

## Deploy (production)

Chạy trên cụm k3s `home-k3s` (namespace `apps`), triển khai kiểu GitOps bằng ArgoCD. YAML của cụm nằm ở repo private
[`thangvd2312/k8s-infra`](https://github.com/thangvd2312/k8s-infra) (dautu: `apps/dautu/`), không nằm trong repo này.

Push lên `main` → GitHub Actions (`.github/workflows/deploy.yml`):
1. `check`: build, unit test (backend + frontend), test tích hợp PostgreSQL, lint.
2. `image`: build `ghcr.io/thangvd2312/donghanhdautu:<sha>` (APP_VERSION = commit).
3. `deploy`: ghi `newTag: <sha>` vào `k8s-infra/apps/dautu/kustomization.yaml` và commit.
4. ArgoCD trong cụm (hỏi Git mỗi 60 giây) thấy commit mới → backup DB lên R2 (lỗi thì dừng) → rollout web
   (`prisma migrate deploy` chạy ở initContainer) + worker.
5. `verify`: chờ `https://dautu.baibyte.com/api/health` trả `version` và `worker.version` bằng commit vừa push.

Rollback: revert commit `dautu: <sha>` trong repo k8s-infra. Xem thêm README của k8s-infra.

- Hai Deployment cùng image: `dautu` (web: `/api`, socket.io, `frontend/dist`, poll bảng giá realtime) và `dautu-worker` (`dist/worker.js`, đúng 1 bản: cron, hàng đợi bản tin, Telegram / Web Push). Mỗi lượt việc định kỳ giữ khoá tư vấn PostgreSQL nên không bao giờ chạy trùng. Chạy local cần việc nền thì mở thêm `npm run start:worker:dev` (trong `backend/`).
- Biến môi trường production: Secret `apps/dautu-env` trong cụm (không nằm trong git).
- Postgres 16: CloudNativePG cluster `dautu-pg` trong cụm (k8s-infra `apps/dautu-db/`): 2 instance (primary ZBook, replica Jerry) trên ổ cục bộ, tự failover khi primary chết; app nối qua Service `dautu-pg-rw`. Backup: WAL liên tục + base backup hằng ngày lên Cloudflare R2 (khôi phục được về bất kỳ thời điểm nào trong 30 ngày), thêm `pg_dump` 6 tiếng/lần và trước mỗi lần deploy (CronJob `db-backup`).
- Domain `dautu.baibyte.com` đi qua Cloudflare Tunnel (`cloudflared` trong cụm) → Service `dautu:4200`.
- `/api/health`: `ok`, `version` (commit web đang chạy), `worker` (`ok`, `beatAgoSec`, `version`).
- Đối soát sổ giao dịch với bảng `Holding` (không sửa dữ liệu, thoát mã 1 nếu lệch): `cd ~/apps/dautu/backend && node --env-file=../.env dist/portfolio/reconcile.js`.
- Giá vàng và tỷ giá USDT/VND không có nguồn lịch sử: app tự lưu mỗi ngày (bảng `PriceDaily`, 23:50 và sau mỗi lần khởi động).

### Bật tìm tin bằng OpenSearch

1. Tạo domain trên Amazon OpenSearch Service (OpenSearch 2.x), bật fine-grained access control với master user, cho phép IP của server truy cập.
2. Thêm vào `.env` trên server: `OPENSEARCH_URL=https://<endpoint>`, `OPENSEARCH_USERNAME`, `OPENSEARCH_PASSWORD`, rồi `pm2 restart ecosystem.config.cjs --update-env`.
3. Worker tự tạo index `dautu-news-v1` và nạp toàn bộ kho tin từ bảng `NewsArticle` trong PostgreSQL ở lượt kế tiếp (log `Đã tạo index`). Chưa cấu hình hoặc OpenSearch lỗi thì trang Tin tức tìm toàn văn trên PostgreSQL, vẫn đủ 180 ngày và vẫn tô sáng.

### Bật thông báo Telegram

1. Tạo bot với @BotFather (`/newbot`), thêm `TELEGRAM_BOT_TOKEN=...` vào `.env` trên server, `pm2 restart ecosystem.config.cjs --update-env`.
2. Server ở Việt Nam bị chặn `api.telegram.org`: tạo Cloudflare Worker chuyển tiếp (chỉ cho đúng bot của app) rồi đặt `TELEGRAM_API_BASE=https://<worker>.workers.dev`. Log đúng: `Telegram bot @<tên> sẵn sàng`.
3. Link trong tin dùng `APP_URL`, không có thì dùng `FRONTEND_ORIGIN`. Chạy nhiều instance thì đặt `TELEGRAM_POLLING=false` cho các instance phụ.

Người dùng tự kết nối ở Cài đặt → "Nhận thông báo qua Telegram".

## Tính năng

| Phần | Nội dung |
|---|---|
| Bảng giá | VN-Index/VN30/HNX/UPCoM, rổ VN30 (màu trần/sàn/TC, khối ngoại ròng), vàng SJC/DOJI/PNJ/BTMC + chênh lệch với thế giới, top coin Binance, tỷ giá Vietcombank. Đẩy realtime qua socket.io. |
| Hồ sơ nhà đầu tư | Khảo sát 10 câu → kiểu rủi ro (Thận trọng / Cân bằng / Tăng trưởng / Mạo hiểm), khung thời gian, mức lỗ chịu được, cờ "dễ FOMO". |
| Hôm nay | Trang chủ cá nhân: danh mục tăng/giảm hôm nay và do tài sản nào, điểm cần xem lại (lỗ vượt mức chịu được, tập trung, lệch tỷ trọng, sắp chạm mốc), bản tin mới, tin về mã đang giữ / theo dõi. |
| Danh mục & sổ giao dịch | Mua, bán, nạp, rút, cổ tức, phí, nhận cổ phiếu (thưởng / cổ tức cổ phiếu / chia tách), số dư đầu kỳ (Decimal). Giá vốn bình quân gia quyền, lãi đã / chưa chốt, tổng lãi = giá trị − vốn đưa vào (tiền nạp không phải lãi). Chặn bán quá / rút quá, kể cả khi sửa giao dịch cũ; sửa / huỷ có lịch sử. Mỗi giá có trạng thái mới / cũ / dự phòng / thiếu. Coin có hai con số: lãi theo USDT và lãi VND thực tế theo tỷ giá lúc mua. |
| Sự kiện quyền | Đối chiếu sự kiện của Vietcap (cổ phiếu thưởng, cổ tức cổ phiếu / tiền mặt, chia tách) với sổ: sự kiện được hưởng mà chưa ghi được gợi ý với số cổ phiếu / tiền dự kiến, ghi bằng một nút hoặc bỏ qua. |
| Nhập CSV | Xem trước không ghi gì, tự nhận cột (VN/EN, `,` `;` tab), báo lỗi từng dòng, nghi trùng để người dùng chọn, tác động dự kiến; gửi lại không tạo trùng; hoàn tác theo đợt. File mẫu ở nút "Tải file mẫu". |
| Nhập bằng giọng nói | Mic trên trang Danh mục → chữ tiếng Việt → AI phân tích bản nháp cổ phiếu/coin/vàng/tiền VND → sửa từng dòng → xem trước và xác nhận số dư đầu kỳ. Có nhập chữ khi mic không hỗ trợ, chống trùng và hoàn tác qua đợt nhập. Xem [cách dùng và giới hạn](docs/VOICE_HOLDINGS.md). |
| Lịch sử tài sản | Giá trị theo ngày dựng lại từ sổ + giá đóng cửa gốc (VNDirect; giá điều chỉnh không khớp số cổ phiếu thật trước sự kiện quyền), nhập lùi ngày tự tính lại, đường vốn đưa vào để tách tiền nạp; lãi và tỷ suất trong kỳ (Modified Dietz), TWR, XIRR quy năm (kỳ từ 90 ngày) và so với VN-Index cùng kỳ (chỉ kết luận hơn / kém khi dữ liệu đủ, kỳ từ 30 ngày và danh mục chủ yếu là cổ phiếu VN). Ngày thiếu / ước tính giá vẽ nhạt. |
| Watchlist | Theo dõi tài sản chưa sở hữu, đặt cảnh báo giá. |
| Lịch sự kiện | Cổ tức, thưởng, quyền mua, đại hội của mã đang giữ / theo dõi; nhắc trước 1–3 ngày. |
| So sánh & lọc cổ phiếu | So sánh 2–4 mã trên cùng mốc (hiệu suất, chỉ tiêu cùng kỳ); bộ lọc toàn thị trường lưu được, ghi lý do khớp. |
| Thu nhập cổ tức | Cổ tức đã nhận / dự kiến theo tháng, căn cứ và mức chắc chắn. |
| Nhật ký quyết định | Nhãn lý do / cảm xúc cho giao dịch, tổng kết thói quen theo tháng (mô tả, không chấm điểm theo lãi / lỗ). |
| Cảnh báo danh mục | Tập trung, lệch tỷ trọng, giảm từ đỉnh (đã loại dòng vốn); mặc định tắt, bỏ qua khi giá thiếu / cũ. |
| Báo cáo tháng | Xem trước, in PDF từ trình duyệt, CSV; tuỳ chọn ẩn số tiền / mã. |
| Dùng thử | `/demo` cho khách: danh mục mẫu định giá bằng giá thật, không đọc dữ liệu người dùng, không gọi AI. |
| Trang cổ phiếu | Biểu đồ nến + MA20/50/200, chỉ báo kỹ thuật, chỉ số tài chính TTM 5 quý, KQKD 5 năm / 6 quý, khuyến nghị Vietcap Research. |
| Cố vấn AI | Chat streaming. Claude gọi công cụ lấy dữ liệu thật (danh mục, toàn cảnh thị trường, phân tích/so sánh cổ phiếu, crypto, vàng, tin tức) và tìm kiếm web cho vĩ mô; mọi con số phải có nguồn. Prompt tập trung chống FOMO và tách góc nhìn dài hạn / ngắn hạn. Chỉ trả lời về đầu tư, tiết kiệm và tài chính cá nhân: bộ lọc chủ đề (model nhanh, chạy song song nên không thêm độ trễ) chặn câu ngoài phạm vi bằng lời từ chối cố định, system prompt giữ cùng quy tắc làm lớp thứ hai. |
| Cảnh báo chủ động | Mỗi phút: biến động giá tài sản đang giữ vượt ngưỡng (cổ phiếu = ngưỡng, coin ×2, vàng ÷2), giá chạm mốc tự đặt, tỷ giá USD (±0,5%) / USDT (±1%) biến động trong ngày. Mỗi 10 phút: AI đọc tin mới theo lô (CafeF, VnExpress, cả tin thế giới) — nhận ra doanh nghiệp kể cả khi bài chỉ ghi tên ("Hòa Phát" → HPG), chấm điểm tin vĩ mô / địa chính trị 0–5; tin ≥ 4 điểm gửi cho mọi người (tối đa 3 tin/ngày, mỗi chủ đề 1 lần/ngày trừ tin 5 điểm). AI viết lời nhắn theo hồ sơ từng người; chống bắn trùng. |
| Bản tin | Bản tin sáng 8:30 và tổng kết phiên 15:10 (thứ 2–6), tổng kết tuần sáng thứ 7 (bảng số tính từ sổ, AI chỉ viết nhận định; số AI viết được đối chiếu tự động với số đã tính), viết riêng cho từng người, lưu thành cuộc trò chuyện với cố vấn để hỏi tiếp. Chạy qua hàng đợi Postgres: mỗi người mỗi kỳ một bản, thử lại khi lỗi, tiếp tục sau khi server khởi động lại. Bật/tắt và gửi thử ở trang Danh mục. |
| Telegram / Web Push | Người dùng tự kết nối (Telegram: bấm Start với mã một lần; Web Push: cho phép trên trình duyệt / điện thoại); chọn loại tin, giờ yên lặng, tối đa 10 tin/giờ; mặc định không gửi số liệu danh mục ra ngoài app. |
| Đo lường & chi phí | Sự kiện sử dụng lưu trong Postgres (không gửi ra ngoài); `npm run report:usage` ra kích hoạt, D7/D30, bản tin, chất lượng dữ liệu / AI, chi phí AI theo chức năng và theo người. Quota AI mỗi ngày và ngân sách chung kiểm tra phía server. |

## Kiến trúc

```
frontend (React + Vite + MUI)  ──REST /api, SSE chat, socket.io──▶  backend (NestJS)
                                                                         ├─ Postgres (Prisma)
                                                                         ├─ Vietcap  — giá, chỉ số, BCTC, hồ sơ DN
                                                                         ├─ DNSE     — lịch sử giá (dự phòng)
                                                                         ├─ VNDirect — giá đóng cửa gốc cho lịch sử danh mục
                                                                         ├─ Binance  — websocket toàn thị trường
                                                                         ├─ vang.today / BTMC — giá vàng
                                                                         ├─ Vietcombank — tỷ giá
                                                                         ├─ CafeF / VnExpress RSS — tin tức
                                                                         └─ Claude API (claude-opus-5-5)
```

- `contracts/` — kiểu của API dùng chung (yêu cầu / phản hồi), một nguồn sự thật cho cả hai phía; xem `contracts/README.md`.
- `backend/src/advisor/` — system prompt, công cụ và vòng lặp tool-use. `scope.service.ts` lọc chủ đề song song với model cố vấn: sự kiện được giữ lại và chưa lưu câu trả lời nào tới khi có kết quả; lỗi hoặc không chắc thì cho qua. Lịch sử hội thoại lưu nguyên khối content của Claude và chỉ nối thêm, để prompt cache và thinking blocks luôn hợp lệ. Bật `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) để yêu cầu bị từ chối được chạy lại trên model dự phòng.
- `backend/src/market/` — `MarketService` giữ giá realtime trong bộ nhớ (poll 3 giây/lần trong phiên 9:00–15:00 VN, 5 phút ngoài phiên; chỉ ở process web). Dữ liệu không realtime (hồ sơ công ty, báo cáo tài chính, sự kiện quyền, bộ lọc…) đi qua `providers/vietcap/` (adapter theo mảng, client HTTP có giới hạn tần suất và cầu dao ngắt) và `cache/` (cache hai tầng: bộ nhớ + bảng `MarketCache` trong Postgres).
- `backend/src/alerts/` — cảnh báo giá, biến động mã đang giữ, vĩ mô, tin tức (mỗi loại một service), bản tin (`briefs.service.ts`, `weekly.service.ts`), soạn và lưu thông báo. Việc chạy định kỳ đặt ở `backend/src/worker/scheduled-jobs.ts`, chạy trong process worker.
- `backend/src/news/` — nguồn tin (RSS CafeF / VnExpress, Coin68, CoinDesk, Cointelegraph, Binance) và bộ lọc AI (`news-review.ts`, `news-review.service.ts`, bảng `NewsTag`): mỗi tin được đọc một lần, chỉ tin thực sự ảnh hưởng tới đầu tư mới vào kho tin, feed Hôm nay, cảnh báo, bản tin và cố vấn (thông báo chính thức của Binance luôn giữ; AI lỗi thì tin chờ lượt sau); tin chứng khoán được gắn mã, mức vĩ mô, tác động trong cùng lượt. Kho tin `NewsArticle` và tìm kiếm ở `search/`.
- `backend/src/portfolio/` — sổ giao dịch (`ledger.ts` thuần; `transactions.service.ts` ghi có khoá theo người dùng và tính lại `Holding`), định giá (`valuation.ts`), nhập CSV, lịch sử (`history.ts`); module con `dividends/` (gợi ý ghi sổ, thu nhập cổ tức).
- `backend/src/home`, `watchlist`, `events`, `screener`, `journal`, `portfolio-alerts`, `reports`, `telegram`, `push`, `demo` — mỗi tính năng một module theo cùng bố cục: `*.module.ts` chỉ khai báo, controller, service, `dto/`, presenter (dựng phản hồi theo từng trường), và phần tính toán là hàm thuần có test.
- Hai process từ cùng một bản build: `dist/main.js` (web: API, socket, giá realtime) và `dist/worker.js` (cron, hàng đợi bản tin, gửi Telegram / Web Push; mỗi job chạy dưới khoá advisory của Postgres, ghi nhịp tim để deploy kiểm tra). `/api/health` trả cả trạng thái worker.
- `frontend/src/` — `pages/` chỉ là khung trang; gọi API qua `api/<mảng>.ts`; logic tải dữ liệu và form trong `hooks/`; component theo mảng trong `components/<mảng>/`.
- Chi tiết ranh giới module, quy ước thư mục và checklist khi thêm tính năng: [ARCHITECTURE.md](ARCHITECTURE.md).
- `npm test` (unit), `npm run test:int` trong `backend` (PostgreSQL thật), `npm test` trong `frontend` (hành vi hook, Vitest) và `npm run lint` đều chạy trong CI. Giao diện điện thoại: Playwright trong `frontend/e2e` (iPhone 11 Pro, WebKit).

## Lưu ý trước khi mở cho cộng đồng

- **Nguồn dữ liệu**: Vietcap / DNSE / vang.today là API công khai mà web của họ dùng, không có hợp đồng — có thể đổi hoặc chặn bất cứ lúc nào (khi xây dựng đã gặp Vietcap trả lỗi 500 ở một số endpoint, nên có dự phòng). Khi ra thị trường cần nguồn có hợp đồng (SSI FastConnect, FiinTrade…).
- **Pháp lý**: tư vấn đầu tư chứng khoán ở Việt Nam là ngành nghề có điều kiện. Hiện app ghi rõ là phân tích tham khảo; cần tư vấn luật trước khi thu phí hoặc mở rộng.
- **Chi phí AI**: mỗi câu hỏi phân tích gọi nhiều công cụ và có thể tìm web, tốn nhiều token hơn chat thường. App ghi usage và chi phí ước tính từng lần gọi (`npm run report:usage`), có quota và ngân sách ngày.
