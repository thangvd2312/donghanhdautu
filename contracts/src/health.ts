/** GET /health */

export interface WorkerStatus {
  ok: boolean
  /** null khi worker chưa từng ghi nhịp */
  beatAgoSec: number | null
  /** Commit mà worker đang chạy (APP_VERSION); null khi chưa có nhịp hoặc không đọc được */
  version: string | null
}

/**
 * `ok: true` nghĩa là API đang trả lời (CI / deploy kiểm tra dựa vào đây) và không phụ thuộc worker;
 * `worker` cho biết nhịp tim worker còn mới không.
 */
export interface HealthResponse {
  ok: true
  /** Commit mà web đang chạy (APP_VERSION, `dev` khi chạy local). CI so với commit vừa push để biết bản mới đã lên */
  version: string
  worker: WorkerStatus
}
