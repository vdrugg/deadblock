import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateSaveEnvelope, type SaveEnvelope } from '../protocol';
import { createDefaultSave, recoverEscrowOnStartup } from '../sim';

function sleepSync(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Brief bounded spin for Windows antivirus EPERM rename retry
  }
}

export class SaveStore {
  private savePath: string;
  private bakPath: string;
  private tmpPath: string;
  private legacyPath: string;

  constructor(private userDataDir: string) {
    mkdirSync(userDataDir, { recursive: true });
    this.savePath = join(userDataDir, 'save.v2.json');
    this.bakPath = join(userDataDir, 'save.v2.json.bak');
    this.tmpPath = join(userDataDir, 'save.v2.json.tmp');
    this.legacyPath = join(userDataDir, 'save.v1.json');
  }

  loadOrCreate(hostToken: string, hostName: string): { save: SaveEnvelope; warning?: string } {
    const tryRead = (file: string): { ok: true; save: SaveEnvelope } | { ok: false; future: boolean; err: string } | null => {
      if (!existsSync(file)) return null;
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'));
        const res = validateSaveEnvelope(parsed);
        if (res.ok) return { ok: true, save: res.save };
        return {
          ok: false,
          future: res.reason === 'FUTURE_SCHEMA',
          err:
            res.reason === 'FUTURE_SCHEMA'
              ? 'Сохранение создано более новой версией DEADBLOCK.'
              : 'Файл сохранения повреждён.',
        };
      } catch (e) {
        return { ok: false, future: false, err: String(e) };
      }
    };

    const primary = tryRead(this.savePath);
    if (primary?.ok) {
      const hadEscrow = recoverEscrowOnStartup(primary.save);
      if (hadEscrow) this.write(primary.save);
      return { save: primary.save };
    }
    if (primary && !primary.ok && primary.future) {
      throw new Error(primary.err);
    }

    const backup = tryRead(this.bakPath);
    if (backup?.ok) {
      recoverEscrowOnStartup(backup.save);
      this.write(backup.save);
      return { save: backup.save, warning: 'Основное сохранение повреждено — восстановлена резервная копия.' };
    }

    if (existsSync(this.savePath)) {
      const corruptPath = join(this.userDataDir, `save.v2.corrupt.${Date.now()}.json`);
      try {
        renameSync(this.savePath, corruptPath);
      } catch {}
    }

    const legacy = tryRead(this.legacyPath);
    if (legacy?.ok) {
      recoverEscrowOnStartup(legacy.save);
      this.write(legacy.save);
      return {
        save: legacy.save,
        warning: 'Профиль v1 бережно перенесён в DEADBLOCK v2 с памятным жетоном пионера!',
      };
    }

    const fresh = createDefaultSave(hostToken, hostName);
    this.write(fresh);
    return { save: fresh };
  }

  write(save: SaveEnvelope): void {
    save.updatedAt = Date.now();
    const json = JSON.stringify(save, null, 2);
    writeFileSync(this.tmpPath, json, 'utf8');
    if (existsSync(this.savePath)) {
      try {
        copyFileSync(this.savePath, this.bakPath);
      } catch {}
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        renameSync(this.tmpPath, this.savePath);
        return;
      } catch (err) {
        if (attempt === 2) throw err;
        sleepSync(25);
      }
    }
  }
}
