/**
 * Flash Memory persistence layer (fixed 256 KB safe capacity per enabled session)
 * backed by Cloudflare D1 (`flash_volumes` & `flash_files`) with 30-day rolling TTL.
 */
export const FLASH_CAPACITY_BYTES = 262_144; // 256 KB
export const FLASH_TTL_DAYS = 30;
export const FLASH_TTL_MS = FLASH_TTL_DAYS * 24 * 60 * 60 * 1000;

export interface FlashFileMeta {
  filename: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface FlashFile extends FlashFileMeta {
  content: string;
}

export interface FlashVolumeInfo {
  sessionId: string;
  enabled: boolean;
  capacityBytes: number;
  usedBytes: number;
  freeBytes: number;
  expiresAt: string | null;
  files: FlashFileMeta[];
}

export interface FlashPurgeResult {
  deletedVolumes: number;
  deletedFiles: number;
}

export class FlashError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function normalizeFilename(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) {
    throw new FlashError("INVALID_FILENAME", "Filename cannot be empty", 400);
  }
  const withExt = trimmed.endsWith(".BAS") ? trimmed : `${trimmed}.BAS`;
  if (!/^[A-Z0-9_-]{1,16}\.BAS$/.test(withExt)) {
    throw new FlashError(
      "INVALID_FILENAME",
      "Filename must match [A-Z0-9_-]{1,16}.BAS",
      400
    );
  }
  return withExt;
}

export function normalizeBasContent(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function computeExpiresAt(now: Date): string {
  return new Date(now.getTime() + FLASH_TTL_MS).toISOString();
}

export interface FlashStore {
  getVolume(sessionId: string, now?: Date): Promise<FlashVolumeInfo>;
  enableVolume(sessionId: string, now?: Date): Promise<FlashVolumeInfo>;
  disableVolume(sessionId: string, now?: Date): Promise<FlashVolumeInfo>;
  touchVolume(sessionId: string, now?: Date): Promise<boolean>;
  purgeExpiredVolumes(now?: Date): Promise<FlashPurgeResult>;
  listFiles(sessionId: string, now?: Date): Promise<FlashFileMeta[]>;
  getFile(
    sessionId: string,
    filename: string,
    now?: Date
  ): Promise<FlashFile | null>;
  putFile(
    sessionId: string,
    filename: string,
    content: string,
    now?: Date
  ): Promise<FlashFileMeta>;
  deleteFile(
    sessionId: string,
    filename: string,
    now?: Date
  ): Promise<boolean>;
}

export class D1FlashStore implements FlashStore {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  /**
   * Check whether a session volume exists and whether it has expired.
   * If expired, lazily delete its files and volume row.
   * If active, renew its 30-day rolling TTL (`expires_at = now + 30 days`).
   */
  private async checkAndRenewVolume(
    sessionId: string,
    now: Date
  ): Promise<{ capacityBytes: number; enabled: boolean; expiresAt: string | null }> {
    const vol = await this.db
      .prepare(
        "SELECT capacity_bytes, enabled, expires_at FROM flash_volumes WHERE session_id = ?"
      )
      .bind(sessionId)
      .first<{ capacity_bytes: number; enabled: number; expires_at: string | null }>();

    if (!vol) {
      return {
        capacityBytes: FLASH_CAPACITY_BYTES,
        enabled: false,
        expiresAt: null,
      };
    }

    const nowIso = now.toISOString();
    if (vol.expires_at && vol.expires_at <= nowIso) {
      await this.db
        .prepare("DELETE FROM flash_files WHERE session_id = ?")
        .bind(sessionId)
        .run();
      await this.db
        .prepare("DELETE FROM flash_volumes WHERE session_id = ?")
        .bind(sessionId)
        .run();
      return {
        capacityBytes: FLASH_CAPACITY_BYTES,
        enabled: false,
        expiresAt: null,
      };
    }

    const nextExpiresAt = computeExpiresAt(now);
    await this.db
      .prepare(
        "UPDATE flash_volumes SET expires_at = ?, updated_at = ? WHERE session_id = ?"
      )
      .bind(nextExpiresAt, nowIso, sessionId)
      .run();

    return {
      capacityBytes: vol.capacity_bytes,
      enabled: vol.enabled === 1,
      expiresAt: nextExpiresAt,
    };
  }

  public async touchVolume(sessionId: string, now = new Date()): Promise<boolean> {
    const status = await this.checkAndRenewVolume(sessionId, now);
    return status.enabled;
  }

  public async purgeExpiredVolumes(now = new Date()): Promise<FlashPurgeResult> {
    const nowIso = now.toISOString();
    const filesRes = await this.db
      .prepare(
        `DELETE FROM flash_files
         WHERE session_id IN (
           SELECT session_id FROM flash_volumes
           WHERE expires_at IS NOT NULL AND expires_at <= ?
         )`
      )
      .bind(nowIso)
      .run();

    const volsRes = await this.db
      .prepare(
        "DELETE FROM flash_volumes WHERE expires_at IS NOT NULL AND expires_at <= ?"
      )
      .bind(nowIso)
      .run();

    return {
      deletedVolumes: volsRes.meta?.changes ?? 0,
      deletedFiles: filesRes.meta?.changes ?? 0,
    };
  }

  public async getVolume(
    sessionId: string,
    now = new Date()
  ): Promise<FlashVolumeInfo> {
    const vol = await this.checkAndRenewVolume(sessionId, now);
    const files = vol.expiresAt ? await this.readFilesRaw(sessionId) : [];
    const usedBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

    return {
      sessionId,
      enabled: vol.enabled,
      capacityBytes: vol.capacityBytes,
      usedBytes,
      freeBytes: Math.max(0, vol.capacityBytes - usedBytes),
      expiresAt: vol.expiresAt,
      files,
    };
  }

  public async enableVolume(
    sessionId: string,
    now = new Date()
  ): Promise<FlashVolumeInfo> {
    const nowIso = now.toISOString();
    const expiresAt = computeExpiresAt(now);
    await this.db
      .prepare(
        `INSERT INTO flash_volumes (session_id, capacity_bytes, enabled, created_at, updated_at, expires_at)
         VALUES (?, ?, 1, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           enabled = 1,
           updated_at = excluded.updated_at,
           expires_at = excluded.expires_at`
      )
      .bind(sessionId, FLASH_CAPACITY_BYTES, nowIso, nowIso, expiresAt)
      .run();
    return this.getVolume(sessionId, now);
  }

  public async disableVolume(
    sessionId: string,
    now = new Date()
  ): Promise<FlashVolumeInfo> {
    const nowIso = now.toISOString();
    const expiresAt = computeExpiresAt(now);
    await this.db
      .prepare(
        `INSERT INTO flash_volumes (session_id, capacity_bytes, enabled, created_at, updated_at, expires_at)
         VALUES (?, ?, 0, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           enabled = 0,
           updated_at = excluded.updated_at,
           expires_at = excluded.expires_at`
      )
      .bind(sessionId, FLASH_CAPACITY_BYTES, nowIso, nowIso, expiresAt)
      .run();
    return this.getVolume(sessionId, now);
  }

  private async readFilesRaw(sessionId: string): Promise<FlashFileMeta[]> {
    const res = await this.db
      .prepare(
        "SELECT filename, size_bytes, updated_at FROM flash_files WHERE session_id = ? ORDER BY filename ASC"
      )
      .bind(sessionId)
      .all<{ filename: string; size_bytes: number; updated_at: string }>();

    return (res.results ?? []).map((row) => ({
      filename: row.filename,
      sizeBytes: row.size_bytes,
      updatedAt: row.updated_at,
    }));
  }

  public async listFiles(
    sessionId: string,
    now = new Date()
  ): Promise<FlashFileMeta[]> {
    const vol = await this.checkAndRenewVolume(sessionId, now);
    if (!vol.expiresAt) return [];
    return this.readFilesRaw(sessionId);
  }

  public async getFile(
    sessionId: string,
    filename: string,
    now = new Date()
  ): Promise<FlashFile | null> {
    const vol = await this.checkAndRenewVolume(sessionId, now);
    if (!vol.enabled) return null;

    const normalized = normalizeFilename(filename);
    const row = await this.db
      .prepare(
        "SELECT filename, content, size_bytes, updated_at FROM flash_files WHERE session_id = ? AND filename = ?"
      )
      .bind(sessionId, normalized)
      .first<{
        filename: string;
        content: string;
        size_bytes: number;
        updated_at: string;
      }>();

    if (!row) return null;
    return {
      filename: row.filename,
      content: row.content,
      sizeBytes: row.size_bytes,
      updatedAt: row.updated_at,
    };
  }

  public async putFile(
    sessionId: string,
    filename: string,
    content: string,
    now = new Date()
  ): Promise<FlashFileMeta> {
    const vol = await this.getVolume(sessionId, now);
    if (!vol.enabled) {
      throw new FlashError(
        "FLASH_NOT_ENABLED",
        "Flash memory is not enabled for this session",
        409
      );
    }

    const normalizedName = normalizeFilename(filename);
    const normalizedContent = normalizeBasContent(content);
    const newSize = utf8ByteLength(normalizedContent);

    const existing = vol.files.find((f) => f.filename === normalizedName);
    const projectedUsed = vol.usedBytes - (existing?.sizeBytes ?? 0) + newSize;
    if (projectedUsed > vol.capacityBytes) {
      throw new FlashError(
        "FLASH_FULL",
        `Flash memory quota exceeded (${projectedUsed} > ${vol.capacityBytes} bytes)`,
        413
      );
    }

    const nowIso = now.toISOString();
    await this.db
      .prepare(
        `INSERT INTO flash_files (session_id, filename, content, size_bytes, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id, filename) DO UPDATE SET
           content = excluded.content,
           size_bytes = excluded.size_bytes,
           updated_at = excluded.updated_at`
      )
      .bind(sessionId, normalizedName, normalizedContent, newSize, nowIso)
      .run();

    return {
      filename: normalizedName,
      sizeBytes: newSize,
      updatedAt: nowIso,
    };
  }

  public async deleteFile(
    sessionId: string,
    filename: string,
    now = new Date()
  ): Promise<boolean> {
    const vol = await this.checkAndRenewVolume(sessionId, now);
    if (!vol.enabled) return false;

    const normalizedName = normalizeFilename(filename);
    const res = await this.db
      .prepare("DELETE FROM flash_files WHERE session_id = ? AND filename = ?")
      .bind(sessionId, normalizedName)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }
}

interface MemoryVolumeRecord {
  enabled: boolean;
  expiresAt: string;
  files: Map<string, FlashFile>;
}

/**
 * In-memory FlashStore for unit and integration tests without D1 runtime.
 * Mirrors D1FlashStore's 30-day rolling TTL and lazy/batch expiration.
 */
export class MemoryFlashStore implements FlashStore {
  private readonly volumes = new Map<string, MemoryVolumeRecord>();

  private checkAndRenew(
    sessionId: string,
    now: Date
  ): MemoryVolumeRecord | null {
    const rec = this.volumes.get(sessionId);
    if (!rec) return null;

    const nowIso = now.toISOString();
    if (rec.expiresAt <= nowIso) {
      this.volumes.delete(sessionId);
      return null;
    }

    rec.expiresAt = computeExpiresAt(now);
    return rec;
  }

  public async touchVolume(sessionId: string, now = new Date()): Promise<boolean> {
    const rec = this.checkAndRenew(sessionId, now);
    return rec?.enabled ?? false;
  }

  public async purgeExpiredVolumes(now = new Date()): Promise<FlashPurgeResult> {
    const nowIso = now.toISOString();
    let deletedVolumes = 0;
    let deletedFiles = 0;
    for (const [sid, rec] of this.volumes.entries()) {
      if (rec.expiresAt <= nowIso) {
        deletedFiles += rec.files.size;
        deletedVolumes++;
        this.volumes.delete(sid);
      }
    }
    return { deletedVolumes, deletedFiles };
  }

  public async getVolume(
    sessionId: string,
    now = new Date()
  ): Promise<FlashVolumeInfo> {
    const rec = this.checkAndRenew(sessionId, now);
    const files = rec
      ? [...rec.files.values()]
          .sort((a, b) => a.filename.localeCompare(b.filename))
          .map(({ filename, sizeBytes, updatedAt }) => ({
            filename,
            sizeBytes,
            updatedAt,
          }))
      : [];
    const usedBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

    return {
      sessionId,
      enabled: rec?.enabled ?? false,
      capacityBytes: FLASH_CAPACITY_BYTES,
      usedBytes,
      freeBytes: Math.max(0, FLASH_CAPACITY_BYTES - usedBytes),
      expiresAt: rec?.expiresAt ?? null,
      files,
    };
  }

  public async enableVolume(
    sessionId: string,
    now = new Date()
  ): Promise<FlashVolumeInfo> {
    const existing = this.checkAndRenew(sessionId, now);
    const files = existing?.files ?? new Map<string, FlashFile>();
    this.volumes.set(sessionId, {
      enabled: true,
      expiresAt: computeExpiresAt(now),
      files,
    });
    return this.getVolume(sessionId, now);
  }

  public async disableVolume(
    sessionId: string,
    now = new Date()
  ): Promise<FlashVolumeInfo> {
    const existing = this.checkAndRenew(sessionId, now);
    const files = existing?.files ?? new Map<string, FlashFile>();
    this.volumes.set(sessionId, {
      enabled: false,
      expiresAt: computeExpiresAt(now),
      files,
    });
    return this.getVolume(sessionId, now);
  }

  public async listFiles(
    sessionId: string,
    now = new Date()
  ): Promise<FlashFileMeta[]> {
    const vol = await this.getVolume(sessionId, now);
    return vol.files;
  }

  public async getFile(
    sessionId: string,
    filename: string,
    now = new Date()
  ): Promise<FlashFile | null> {
    const rec = this.checkAndRenew(sessionId, now);
    if (!rec || !rec.enabled) return null;
    const normalized = normalizeFilename(filename);
    return rec.files.get(normalized) ?? null;
  }

  public async putFile(
    sessionId: string,
    filename: string,
    content: string,
    now = new Date()
  ): Promise<FlashFileMeta> {
    const rec = this.checkAndRenew(sessionId, now);
    if (!rec || !rec.enabled) {
      throw new FlashError(
        "FLASH_NOT_ENABLED",
        "Flash memory is not enabled for this session",
        409
      );
    }

    const normalizedName = normalizeFilename(filename);
    const normalizedContent = normalizeBasContent(content);
    const newSize = utf8ByteLength(normalizedContent);

    const existing = rec.files.get(normalizedName);
    const usedBytes = [...rec.files.values()].reduce(
      (acc, f) => acc + f.sizeBytes,
      0
    );
    const projectedUsed = usedBytes - (existing?.sizeBytes ?? 0) + newSize;
    if (projectedUsed > FLASH_CAPACITY_BYTES) {
      throw new FlashError(
        "FLASH_FULL",
        `Flash memory quota exceeded (${projectedUsed} > ${FLASH_CAPACITY_BYTES} bytes)`,
        413
      );
    }

    const nowIso = now.toISOString();
    rec.files.set(normalizedName, {
      filename: normalizedName,
      content: normalizedContent,
      sizeBytes: newSize,
      updatedAt: nowIso,
    });

    return {
      filename: normalizedName,
      sizeBytes: newSize,
      updatedAt: nowIso,
    };
  }

  public async deleteFile(
    sessionId: string,
    filename: string,
    now = new Date()
  ): Promise<boolean> {
    const rec = this.checkAndRenew(sessionId, now);
    if (!rec || !rec.enabled) return false;
    const normalizedName = normalizeFilename(filename);
    return rec.files.delete(normalizedName);
  }
}
