import { appendFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class AppLogger {
  private latestPath: string;
  private prevPath: string;

  constructor(logsDir: string) {
    mkdirSync(logsDir, { recursive: true });
    this.latestPath = join(logsDir, 'latest.log');
    this.prevPath = join(logsDir, 'prev.log');
    try {
      if (existsSync(this.latestPath)) {
        if (existsSync(this.prevPath)) renameSync(this.latestPath, this.prevPath);
        else renameSync(this.latestPath, this.prevPath);
      }
    } catch {}
    writeFileSync(this.latestPath, `[${new Date().toISOString()}] DEADBLOCK logger started\n`, 'utf8');
  }

  log(level: 'INFO' | 'WARN' | 'ERROR', msg: string, data?: unknown): void {
    const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, data }) + '\n';
    try {
      appendFileSync(this.latestPath, line, 'utf8');
    } catch {}
  }

  attachGlobalHandlers(): void {
    process.on('uncaughtException', (err) => {
      this.log('ERROR', 'uncaughtException', { message: err.message, stack: err.stack });
    });
    process.on('unhandledRejection', (reason) => {
      this.log('ERROR', 'unhandledRejection', { reason: String(reason) });
    });
  }
}
