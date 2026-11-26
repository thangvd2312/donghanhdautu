import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@dautu/contracts';
import { HeartbeatService } from '../runtime/heartbeat.service';

/**
 * `ok: true` nghĩa là API đang trả lời (CI / deploy kiểm tra dựa vào đây) và không phụ thuộc worker.
 * `worker` cho biết nhịp tim worker còn mới không (ghi mỗi 30 giây, quá 90 giây là không ok) để giám sát.
 * `version` / `worker.version` là commit đang chạy: CI chờ cả hai bằng commit vừa push (ArgoCD đã triển khai xong).
 */
@Controller('health')
export class HealthController {
  constructor(private readonly heartbeat: HeartbeatService) {}

  @Get()
  async health(): Promise<HealthResponse> {
    return { ok: true, version: process.env.APP_VERSION || 'dev', worker: await this.heartbeat.status() };
  }
}
