/**
 * Flash Memory persistence layer (fixed 256 KB safe capacity per enabled session)
 * backed by Cloudflare D1 (`flash_volumes` & `flash_files`).
 */
export const FLASH_CAPACITY_BYTES = 262_144; // 256 KB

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
  files: FlashFileMeta[];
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

export interface FlashStore {
  getVolume(sessionId: string): Promise<FlashVolumeInfo>;
  enableVolume(sessionId: string): Promise<FlashVolumeInfo>;
  disableVolume(sessionId: string): Promise<FlashVolumeInfo>;
  listFiles(sessionId: string): Promise<FlashFileMeta[]>;
  getFile(sessionId: string, filename: string): Promise<FlashFile | null>;
  putFile(sessionId: string, filename: string, content: string): Promise<FlashFileMeta>;
  deleteFile(sessionId: string, filename: string): Promise<boolean>;
}

export class D1FlashStore implements FlashStore {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  public async getVolume(sessionId: string): Promise<FlashVolumeInfo> {
    const vol = await this.db
      .prepare(
        "SELECT capacity_bytes, enabled FROM flash_volumes WHERE session_id = ?"
      )
      .bind(sessionId)
      .first<{ capacity_bytes: number; enabled: number }>();

    const files = await this.listFiles(sessionId);
    const usedBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);
    const capacityBytes = vol?.capacity_bytes ?? FLASH_CAPACITY_BYTES;
    const enabled = vol ? vol.enabled === 1 : false;

    return {
      sessionId,
      enabled,
      capacityBytes,
      usedBytes,
      freeBytes: Math.max(0, capacityBytes - usedBytes),
      files,
    };
  }

  public async enableVolume(sessionId: string): Promise<FlashVolumeInfo> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO flash_volumes (session_id, capacity_bytes, enabled, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET enabled = 1, updated_at = excluded.updated_at`
      )
      .bind(sessionId, FLASH_CAPACITY_BYTES, now, now)
      .run();
    return this.getVolume(sessionId);
  }

  public async disableVolume(sessionId: string): Promise<FlashVolumeInfo> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO flash_volumes (session_id, capacity_bytes, enabled, created_at, updated_at)
         VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET enabled = 0, updated_at = excluded.updated_at`
      )
      .bind(sessionId, FLASH_CAPACITY_BYTES, now, now)
      .run();
    return this.getVolume(sessionId);
  }

  public async listFiles(sessionId: string): Promise<FlashFileMeta[]> {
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

  public async getFile(
    sessionId: string,
    filename: string
  ): Promise<FlashFile | null> {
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
    content: string
  ): Promise<FlashFileMeta> {
    const vol = await this.getVolume(sessionId);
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

    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO flash_files (session_id, filename, content, size_bytes, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id, filename) DO UPDATE SET
           content = excluded.content,
           size_bytes = excluded.size_bytes,
           updated_at = excluded.updated_at`
      )
      .bind(sessionId, normalizedName, normalizedContent, newSize, now)
      .run();

    return {
      filename: normalizedName,
      sizeBytes: newSize,
      updatedAt: now,
    };
  }

  public async deleteFile(
    sessionId: string,
    filename: string
  ): Promise<boolean> {
    const normalizedName = normalizeFilename(filename);
    const res = await this.db
      .prepare(
        "DELETE FROM flash_files WHERE session_id = ? AND filename = ?"
      )
      .bind(sessionId, normalizedName)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }
}

/**
 * In-memory FlashStore for unit and integration tests without D1 runtime.
 */
export class MemoryFlashStore implements FlashStore {
  private readonly enabledSessions = new Set<string>();
  private readonly files = new Map<string, Map<string, FlashFile>>();

  public async getVolume(sessionId: string): Promise<FlashVolumeInfo> {
    const files = await this.listFiles(sessionId);
    const usedBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);
    return {
      sessionId,
      enabled: this.enabledSessions.has(sessionId),
      capacityBytes: FLASH_CAPACITY_BYTES,
      usedBytes,
      freeBytes: Math.max(0, FLASH_CAPACITY_BYTES - usedBytes),
      files,
    };
  }

  public async enableVolume(sessionId: string): Promise<FlashVolumeInfo> {
    this.enabledSessions.add(sessionId);
    return this.getVolume(sessionId);
  }

  public async disableVolume(sessionId: string): Promise<FlashVolumeInfo> {
    this.enabledSessions.delete(sessionId);
    return this.getVolume(sessionId);
  }

  public async listFiles(sessionId: string): Promise<FlashFileMeta[]> {
    const bucket = this.files.get(sessionId);
    if (!bucket) return [];
    return [...bucket.values()]
      .sort((a, b) => a.filename.localeCompare(b.filename))
      .map(({ filename, sizeBytes, updatedAt }) => ({
        filename,
        sizeBytes,
        updatedAt,
      }));
  }

  public async getFile(
    sessionId: string,
    filename: string
  ): Promise<FlashFile | null> {
    const normalized = normalizeFilename(filename);
    return this.files.get(sessionId)?.get(normalized) ?? null;
  }

  public async putFile(
    sessionId: string,
    filename: string,
    content: string
  ): Promise<FlashFileMeta> {
    const vol = await this.getVolume(sessionId);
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

    const now = new Date().toISOString();
    let bucket = this.files.get(sessionId);
    if (!bucket) {
      bucket = new Map();
      this.files.set(sessionId, bucket);
    }
    bucket.set(normalizedName, {
      filename: normalizedName,
      content: normalizedContent,
      sizeBytes: newSize,
      updatedAt: now,
    });

    return {
      filename: normalizedName,
      sizeBytes: newSize,
      updatedAt: now,
    };
  }

  public async deleteFile(
    sessionId: string,
    filename: string
  ): Promise<boolean> {
    const normalizedName = normalizeFilename(filename);
    return this.files.get(sessionId)?.delete(normalizedName) ?? false;
  }
}
