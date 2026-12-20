import { DurableObject } from "cloudflare:workers";
import {
  Bus,
  DEFAULT_MEMORY_KB,
  MAX_MEMORY_KB,
  MIN_MEMORY_KB,
  validateMemoryKb,
} from "./bus";
import { CPU6502, type CPUState } from "./cpu6502";
import {
  D1FlashStore,
  FLASH_CAPACITY_BYTES,
  FLASH_TTL_DAYS,
  FlashError,
  normalizeFilename,
} from "./flash";
import { runWithFlashBridge } from "./flash-bridge";
import {
  CLOCK_DEFAULT_HZ,
  CLOCK_TICK_MS,
  clockBudgetCycles,
  parseClockHz,
} from "./clock";
import { OPENAPI_SPEC, SWAGGER_UI_HTML } from "./openapi";
import { ROM_DATA } from "./rom";
import { APP_ICON_SVG, MANIFEST_JSON, TERMINAL_HTML } from "./terminal-ui";

export interface Env {
  BASIC_SESSION: DurableObjectNamespace<BasicSessionDO>;
  BASIC_FLASH_DB: D1Database;
}

export type StopReason = "waiting_for_input" | "cycle_budget_exceeded";

export interface ExecResult {
  sessionId: string;
  memoryKb: number;
  flashEnabled: boolean;
  clockHz: number;
  output: string;
  stopReason: StopReason;
  cycles: number;
  pc: string;
}

const MAX_CYCLES_PER_REQUEST = 500_000;
const BOOT_CYCLE_BUDGET = 4_000_000;

const SLUG_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const RESERVED_ROOT_PATHS = new Set([
  "api",
  "docs",
  "openapi.json",
  "manifest.webmanifest",
  "icon.svg",
  "session",
  "favicon.ico",
]);

function generateSessionSlug(length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let slug = "";
  for (let i = 0; i < length; i++) {
    slug += SLUG_ALPHABET[bytes[i]! % SLUG_ALPHABET.length];
  }
  return slug;
}

function parseMemoryKb(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") {
    return undefined;
  }
  const num = typeof raw === "string" ? Number(raw) : raw;
  if (typeof num !== "number") {
    throw new RangeError(
      `memoryKb must be an integer between ${MIN_MEMORY_KB} and ${MAX_MEMORY_KB}`
    );
  }
  return validateMemoryKb(num);
}

export class BasicSessionDO extends DurableObject<Env> {
  private bus: Bus;
  private cpu: CPU6502;
  private flash: D1FlashStore;
  private initialized = false;
  private sessionId = "default";
  private clockHz = CLOCK_DEFAULT_HZ;
  private clockRunning = false;
  private clockLastGrantMs = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.bus = new Bus(ROM_DATA, DEFAULT_MEMORY_KB);
    this.cpu = new CPU6502(this.bus);
    this.flash = new D1FlashStore(env.BASIC_FLASH_DB);

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS session_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          cpu_json TEXT NOT NULL,
          ram BLOB NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS session_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          meta_json TEXT NOT NULL
        )
      `);
      await this.restoreState();
      this.restoreMeta();
    });
  }

  private async restoreState(): Promise<void> {
    const rows = this.ctx.storage.sql
      .exec<{ cpu_json: string; ram: ArrayBuffer }>(
        "SELECT cpu_json, ram FROM session_state WHERE id = 1"
      )
      .toArray();

    if (rows.length > 0 && rows[0]) {
      const cpuState = JSON.parse(rows[0].cpu_json) as CPUState;
      this.cpu.deserializeState(cpuState);
      this.bus.loadRAM(new Uint8Array(rows[0].ram));
      this.bus.waitingForInput = true;
      this.initialized = true;
    }
  }

  private persistState(): void {
    const cpuJson = JSON.stringify(this.cpu.serializeState());
    const ram = this.bus.getRAM();
    this.ctx.storage.sql.exec(
      `INSERT INTO session_state (id, cpu_json, ram)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET cpu_json = excluded.cpu_json, ram = excluded.ram`,
      cpuJson,
      ram
    );
  }

  /**
   * Session metadata that must survive hibernation/eviction alongside the
   * machine state: the clock configuration and run flag, plus input that was
   * typed ahead while a clock-paced run is in progress (including a pending
   * Ctrl+C), which lives only in the bus queues.
   */
  private restoreMeta(): void {
    const rows = this.ctx.storage.sql
      .exec<{ meta_json: string }>(
        "SELECT meta_json FROM session_meta WHERE id = 1"
      )
      .toArray();
    if (rows.length === 0 || !rows[0]) {
      return;
    }
    try {
      const meta = JSON.parse(rows[0].meta_json) as {
        sessionId?: unknown;
        clockHz?: unknown;
        clockRunning?: unknown;
        inputQueue?: unknown;
        breakRequested?: unknown;
      };
      if (typeof meta.sessionId === "string") {
        this.sessionId = meta.sessionId;
      }
      const hz = parseClockHz(meta.clockHz);
      if (hz !== undefined) {
        this.clockHz = hz;
      }
      this.clockRunning = meta.clockRunning === true;
      if (Array.isArray(meta.inputQueue)) {
        this.bus.restoreInputQueue(
          meta.inputQueue.filter(
            (b): b is number => typeof b === "number" && b >= 0 && b <= 0xff
          )
        );
      }
      if (meta.breakRequested === true) {
        this.bus.requestBreak();
      }
    } catch {
      // Corrupt metadata must never brick the session; defaults apply.
    }
  }

  private persistMeta(): void {
    const meta = {
      sessionId: this.sessionId,
      clockHz: this.clockHz,
      clockRunning: this.clockRunning,
      inputQueue: this.bus.peekInputQueue(),
      breakRequested: this.bus.isBreakRequested(),
    };
    this.ctx.storage.sql.exec(
      `INSERT INTO session_meta (id, meta_json)
       VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET meta_json = excluded.meta_json`,
      JSON.stringify(meta)
    );
  }

  private persistAll(): void {
    this.persistState();
    this.persistMeta();
  }

  public async resetSession(
    sessionId: string,
    memoryKb?: number,
    flashEnabled?: boolean,
    clockHz?: number
  ): Promise<ExecResult> {
    this.sessionId = sessionId;
    await this.stopClock();
    if (clockHz !== undefined) {
      this.clockHz = clockHz;
    }
    if (memoryKb !== undefined) {
      this.bus.setMemoryKb(memoryKb);
    }
    if (flashEnabled === true) {
      await this.flash.enableVolume(sessionId);
    } else if (flashEnabled === false) {
      await this.flash.disableVolume(sessionId);
    }

    this.bus.reset();
    this.cpu.reset();
    this.initialized = true;

    let totalCycles = 0;
    let result = await runWithFlashBridge(
      sessionId,
      this.cpu,
      this.bus,
      this.flash,
      BOOT_CYCLE_BUDGET
    );
    let output = result.output;
    totalCycles += result.cycles;

    if (output.includes("MEMORY SIZE")) {
      this.bus.enqueueInput("\r");
      result = await runWithFlashBridge(
        sessionId,
        this.cpu,
        this.bus,
        this.flash,
        BOOT_CYCLE_BUDGET
      );
      output += result.output;
      totalCycles += result.cycles;
    }

    if (output.includes("TERMINAL WIDTH")) {
      this.bus.enqueueInput("\r");
      result = await runWithFlashBridge(
        sessionId,
        this.cpu,
        this.bus,
        this.flash,
        BOOT_CYCLE_BUDGET
      );
      output += result.output;
      totalCycles += result.cycles;
    }

    this.persistAll();
    const vol = await this.flash.getVolume(sessionId);

    return {
      sessionId,
      memoryKb: this.bus.getMemoryKb(),
      flashEnabled: vol.enabled,
      clockHz: this.clockHz,
      output,
      stopReason: result.stopReason,
      cycles: totalCycles,
      pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
    };
  }

  public async execInput(sessionId: string, input: string): Promise<ExecResult> {
    this.sessionId = sessionId;
    // The burst driver takes over the machine: cancel any clock-paced run.
    await this.stopClock();
    let prefixOutput = "";
    if (!this.initialized) {
      const boot = await this.resetSession(sessionId);
      prefixOutput = boot.output;
    }

    // === I/O BOUNDARY: Worker -> BASIC ===
    this.bus.clearBreak();
    this.bus.enqueueInput(input);

    const result = await runWithFlashBridge(
      sessionId,
      this.cpu,
      this.bus,
      this.flash,
      MAX_CYCLES_PER_REQUEST
    );
    this.persistAll();
    const vol = await this.flash.getVolume(sessionId);

    return {
      sessionId,
      memoryKb: this.bus.getMemoryKb(),
      flashEnabled: vol.enabled,
      clockHz: this.clockHz,
      output: prefixOutput + result.output,
      stopReason: result.stopReason,
      cycles: result.cycles,
      pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
    };
  }

  private async stopClock(): Promise<void> {
    if (this.clockRunning) {
      this.clockRunning = false;
      await this.ctx.storage.deleteAlarm();
    }
  }

  /**
   * Clock-paced execution for the WebSocket terminal. The first slice grants
   * one tick of machine time immediately; if the program is still running
   * when the grant is spent, an alarm continues it tick by tick, streaming
   * each slice's output to the connected sockets. Input that arrives while
   * a paced run is in progress is only enqueued (typed-ahead, like a real
   * terminal) and consumed by the running program.
   */
  public async execPaced(sessionId: string, input: string): Promise<ExecResult> {
    this.sessionId = sessionId;
    let prefixOutput = "";
    if (!this.initialized) {
      const boot = await this.resetSession(sessionId);
      prefixOutput = boot.output;
    }

    this.bus.clearBreak();
    this.bus.enqueueInput(input);

    const budget = clockBudgetCycles(this.clockHz, CLOCK_TICK_MS);
    const result = await runWithFlashBridge(
      sessionId,
      this.cpu,
      this.bus,
      this.flash,
      budget
    );
    await this.afterPacedSlice(result.stopReason);
    this.persistAll();
    const vol = await this.flash.getVolume(sessionId);

    return {
      sessionId,
      memoryKb: this.bus.getMemoryKb(),
      flashEnabled: vol.enabled,
      clockHz: this.clockHz,
      output: prefixOutput + result.output,
      stopReason: result.stopReason,
      cycles: result.cycles,
      pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
    };
  }

  /** Enqueue input for a clock-paced run already in progress (no execution). */
  public enqueuePacedInput(sessionId: string, input: string): void {
    this.sessionId = sessionId;
    this.bus.enqueueInput(input);
    this.persistAll();
  }

  public isClockRunning(): boolean {
    return this.clockRunning;
  }

  public getClockHz(): number {
    return this.clockHz;
  }

  public async setClockHz(clockHz: number): Promise<void> {
    this.clockHz = clockHz;
    if (clockHz <= 0) {
      // Switching to turbo mid-run: the alarm chain stops; the next input
      // continues the program in burst mode.
      await this.stopClock();
    }
    this.persistMeta();
  }

  private async afterPacedSlice(stopReason: StopReason): Promise<void> {
    if (stopReason === "cycle_budget_exceeded") {
      this.clockRunning = true;
      this.clockLastGrantMs = Date.now();
      await this.ctx.storage.setAlarm(this.clockLastGrantMs + CLOCK_TICK_MS);
    } else {
      this.clockRunning = false;
      // The run is over; a break that arrived too late to be seen by the
      // program is stale now (burst mode clears it on the next input).
      this.bus.clearBreak();
    }
  }

  override async alarm(): Promise<void> {
    if (!this.clockRunning) {
      return;
    }
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) {
      // Clock only runs with a terminal connected: freeze mid-program. The
      // persisted CPU state resumes exactly here on the next input.
      this.clockRunning = false;
      this.persistAll();
      return;
    }

    const now = Date.now();
    const elapsedMs = now - this.clockLastGrantMs;
    this.clockLastGrantMs = now;
    const budget = clockBudgetCycles(this.clockHz, elapsedMs);
    const result = await runWithFlashBridge(
      this.sessionId,
      this.cpu,
      this.bus,
      this.flash,
      budget
    );
    await this.afterPacedSlice(result.stopReason);
    this.persistAll();
    const vol = await this.flash.getVolume(this.sessionId);

    const frame = JSON.stringify({
      type: "output",
      sessionId: this.sessionId,
      memoryKb: this.bus.getMemoryKb(),
      flashEnabled: vol.enabled,
      clockHz: this.clockHz,
      output: result.output,
      stopReason: result.stopReason,
      cycles: result.cycles,
      pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
    } satisfies ExecResult & { type: string });
    for (const ws of sockets) {
      try {
        ws.send(frame);
      } catch {
        // Socket went away mid-broadcast; the next tick re-checks.
      }
    }
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", {
        status: 426,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          ...CORS_HEADERS,
        },
      });
    }

    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId") ?? "default";
    const flashParam = url.searchParams.get("flash");
    const requestedFlash =
      flashParam === "1" || flashParam === "true"
        ? true
        : flashParam === "0" || flashParam === "false"
        ? false
        : undefined;

    let requestedMemoryKb: number | undefined;
    try {
      requestedMemoryKb = parseMemoryKb(url.searchParams.get("memoryKb"));
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Invalid memoryKb" },
        400
      );
    }

    let requestedClockHz: number | undefined;
    try {
      requestedClockHz = parseClockHz(url.searchParams.get("clockHz"));
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Invalid clockHz" },
        400
      );
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [sessionId]);
    this.sessionId = sessionId;

    if (!this.initialized) {
      const boot = await this.resetSession(
        sessionId,
        requestedMemoryKb,
        requestedFlash,
        requestedClockHz
      );
      if (boot.output) {
        server.send(JSON.stringify({ type: "output", ...boot }));
      }
    } else {
      if (requestedClockHz !== undefined && requestedClockHz !== this.clockHz) {
        await this.setClockHz(requestedClockHz);
      }
      const vol = await this.flash.getVolume(sessionId);
      server.send(
        JSON.stringify({
          type: "ready",
          sessionId,
          memoryKb: this.bus.getMemoryKb(),
          flashEnabled: vol.enabled,
          clockHz: this.clockHz,
          pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
        })
      );
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    const text =
      typeof message === "string"
        ? message
        : new TextDecoder().decode(message);

    const sessionId = this.ctx.getTags(ws)[0] ?? "ws";

    // Protocolo uniterm: a entrada chega como {type:"input", data} e as
    // acoes como {type:"control", name:"reset", ...}. O texto cru (cliente
    // legado) e o {type:"reset"} antigo continuam aceitos.
    let inputText = text;
    if (text.startsWith("{")) {
      try {
        const parsed = JSON.parse(text) as {
          type?: unknown;
          name?: unknown;
          data?: unknown;
          memoryKb?: unknown;
          flashEnabled?: unknown;
          clockHz?: unknown;
        };
        if (parsed.type === "ping") {
          ws.send(
            JSON.stringify({
              type: "pong",
              sessionId,
              memoryKb: this.bus.getMemoryKb(),
              clockHz: this.clockHz,
              pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
            })
          );
          return;
        }
        if (
          parsed.type === "reset" ||
          (parsed.type === "control" && parsed.name === "reset")
        ) {
          const memoryKb = parseMemoryKb(parsed.memoryKb);
          const flashEnabled =
            typeof parsed.flashEnabled === "boolean"
              ? parsed.flashEnabled
              : undefined;
          const clockHz = parseClockHz(parsed.clockHz);
          const res = await this.resetSession(
            sessionId,
            memoryKb,
            flashEnabled,
            clockHz
          );
          ws.send(JSON.stringify({ type: "output", ...res }));
          return;
        }
        if (parsed.type === "input" && typeof parsed.data === "string") {
          inputText = parsed.data;
        }
      } catch (err) {
        if (err instanceof RangeError) {
          ws.send(JSON.stringify({ type: "error", error: err.message }));
          return;
        }
      }
    }

    if (this.clockHz > 0) {
      // Clock-paced terminal: while a run is in progress, new input is only
      // enqueued (typed-ahead); the alarm chain keeps the machine running.
      if (this.clockRunning) {
        this.enqueuePacedInput(sessionId, inputText);
        return;
      }
      const res = await this.execPaced(sessionId, inputText);
      ws.send(JSON.stringify({ type: "output", ...res }));
      return;
    }

    const res = await this.execInput(sessionId, inputText);
    ws.send(JSON.stringify({ type: "output", ...res }));
  }
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
  "access-control-allow-headers":
    "Content-Type, Accept, Authorization, Upgrade, Connection",
  "access-control-expose-headers": "Content-Disposition, Location",
  "access-control-max-age": "86400",
};

function withCors(response: Response): Response {
  if (response.status === 101) {
    return response;
  }
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

async function handleRequest(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === "/") {
      const slug = generateSessionSlug();
      return new Response(null, {
        status: 302,
        headers: {
          location: `/${slug}`,
          "cache-control": "no-store",
        },
      });
    }

    const slugMatch = path.match(/^\/([a-zA-Z0-9_-]{4,64})$/);
    if (
      request.method === "GET" &&
      slugMatch &&
      !RESERVED_ROOT_PATHS.has(slugMatch[1]!.toLowerCase())
    ) {
      const slug = slugMatch[1]!;
      await new D1FlashStore(env.BASIC_FLASH_DB).touchVolume(slug);
      return new Response(TERMINAL_HTML, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    if (request.method === "GET" && path === "/manifest.webmanifest") {
      return new Response(MANIFEST_JSON, {
        status: 200,
        headers: { "content-type": "application/manifest+json; charset=utf-8" },
      });
    }

    if (request.method === "GET" && path === "/icon.svg") {
      return new Response(APP_ICON_SVG, {
        status: 200,
        headers: {
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": "public, max-age=86400",
        },
      });
    }

    if (request.method === "GET" && path === "/docs") {
      return new Response(SWAGGER_UI_HTML, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    if (request.method === "GET" && path === "/openapi.json") {
      const originServer = {
        url: url.origin,
        description: "Servidor atual (mesma origem)",
      };
      const servers = [
        originServer,
        ...OPENAPI_SPEC.servers.filter((s) => s.url !== url.origin),
      ];
      return new Response(
        JSON.stringify({ ...OPENAPI_SPEC, servers }, null, 2),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            ...CORS_HEADERS,
          },
        }
      );
    }

    if (request.method === "GET" && path === "/api") {
      return jsonResponse({
        name: "Microsoft BASIC 6502 on Cloudflare Workers",
        memoryOptionsKb: {
          min: MIN_MEMORY_KB,
          default: DEFAULT_MEMORY_KB,
          max: MAX_MEMORY_KB,
        },
        flashCapacityBytes: FLASH_CAPACITY_BYTES,
        flashTtlDays: FLASH_TTL_DAYS,
        endpoints: [
          "GET    /              (302 -> /:slug)",
          "GET    /:slug",
          "GET    /api",
          "GET    /docs",
          "GET    /openapi.json",
          "POST   /session/:id/reset",
          "POST   /session/:id/exec",
          "GET    /session/:id/ws",
          "POST   /session/:id/flash/enable",
          "GET    /session/:id/flash",
          "GET    /session/:id/flash/files",
          "GET    /session/:id/flash/files/:filename",
          "PUT    /session/:id/flash/files/:filename",
          "DELETE /session/:id/flash/files/:filename",
        ],
      });
    }

    // Flash Memory D1 endpoints
    const flashFileMatch = path.match(
      /^\/session\/([^/]+)\/flash\/files\/([^/]+)$/
    );
    if (flashFileMatch) {
      const sessionId = decodeURIComponent(flashFileMatch[1]!);
      const rawFilename = decodeURIComponent(flashFileMatch[2]!);
      const flash = new D1FlashStore(env.BASIC_FLASH_DB);

      try {
        const filename = normalizeFilename(rawFilename);

        if (request.method === "GET") {
          const file = await flash.getFile(sessionId, filename);
          if (!file) {
            return jsonResponse({ error: "File not found" }, 404);
          }
          if (url.searchParams.get("download") === "1") {
            return new Response(file.content, {
              status: 200,
              headers: {
                "content-type": "text/plain; charset=utf-8",
                "content-disposition": `attachment; filename="${file.filename}"`,
                ...CORS_HEADERS,
              },
            });
          }
          return jsonResponse(file);
        }

        if (request.method === "PUT") {
          const contentType = request.headers.get("content-type") ?? "";
          let content: string;
          if (contentType.includes("application/json")) {
            let body: { content?: unknown };
            try {
              body = (await request.json()) as { content?: unknown };
            } catch {
              return jsonResponse({ error: "Invalid JSON body" }, 400);
            }
            if (typeof body.content !== "string") {
              return jsonResponse({ error: 'Missing string field "content"' }, 400);
            }
            content = body.content;
          } else {
            content = await request.text();
          }

          const saved = await flash.putFile(sessionId, filename, content);
          return jsonResponse(saved);
        }

        if (request.method === "DELETE") {
          const deleted = await flash.deleteFile(sessionId, filename);
          if (!deleted) {
            return jsonResponse({ error: "File not found" }, 404);
          }
          return jsonResponse({ deleted: true, filename });
        }

        return jsonResponse({ error: "Method not allowed" }, 405);
      } catch (err) {
        if (err instanceof FlashError) {
          return jsonResponse({ error: err.message, code: err.code }, err.status);
        }
        throw err;
      }
    }

    const flashMatch = path.match(
      /^\/session\/([^/]+)\/flash(?:\/(enable|files))?$/
    );
    if (flashMatch) {
      const sessionId = decodeURIComponent(flashMatch[1]!);
      const sub = flashMatch[2];
      const flash = new D1FlashStore(env.BASIC_FLASH_DB);

      if (sub === "enable" && request.method === "POST") {
        const vol = await flash.enableVolume(sessionId);
        return jsonResponse(vol);
      }
      if (!sub && request.method === "GET") {
        const vol = await flash.getVolume(sessionId);
        return jsonResponse(vol);
      }
      if (sub === "files" && request.method === "GET") {
        const vol = await flash.getVolume(sessionId);
        return jsonResponse(vol);
      }
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    // Session CPU endpoints
    const match = path.match(/^\/session\/([^/]+)\/(reset|exec|ws)$/);
    if (!match) {
      return jsonResponse({ error: "Not found" }, 404);
    }

    const sessionId = decodeURIComponent(match[1]!);
    const action = match[2]!;
    const stub = env.BASIC_SESSION.getByName(sessionId);

    if (action === "reset" && request.method === "POST") {
      let memoryKb: number = DEFAULT_MEMORY_KB;
      let flashEnabled: boolean | undefined;
      let clockHz: number | undefined;
      const rawBody = await request.text();
      if (rawBody.trim().length > 0) {
        let parsed: { memoryKb?: unknown; flashEnabled?: unknown; clockHz?: unknown };
        try {
          parsed = JSON.parse(rawBody) as {
            memoryKb?: unknown;
            flashEnabled?: unknown;
            clockHz?: unknown;
          };
        } catch {
          return jsonResponse({ error: "Invalid JSON body" }, 400);
        }
        try {
          memoryKb = parseMemoryKb(parsed.memoryKb) ?? DEFAULT_MEMORY_KB;
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : "Invalid memoryKb" },
            400
          );
        }
        try {
          clockHz = parseClockHz(parsed.clockHz);
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : "Invalid clockHz" },
            400
          );
        }
        if (typeof parsed.flashEnabled === "boolean") {
          flashEnabled = parsed.flashEnabled;
        } else if (parsed.flashEnabled !== undefined) {
          return jsonResponse(
            { error: 'Field "flashEnabled" must be a boolean' },
            400
          );
        }
      }

      const result = await stub.resetSession(sessionId, memoryKb, flashEnabled, clockHz);
      return jsonResponse(result);
    }

    if (action === "exec" && request.method === "POST") {
      let body: { input?: unknown };
      try {
        body = (await request.json()) as { input?: unknown };
      } catch {
        return jsonResponse({ error: "Invalid JSON body" }, 400);
      }

      if (typeof body.input !== "string") {
        return jsonResponse({ error: 'Missing string field "input"' }, 400);
      }

      const result = await stub.execInput(sessionId, body.input);
      return jsonResponse(result);
    }

    if (action === "ws" && request.method === "GET") {
      const wsUrl = new URL(request.url);
      wsUrl.searchParams.set("sessionId", sessionId);
      return stub.fetch(new Request(wsUrl.toString(), request));
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const res = await handleRequest(request, env);
      return withCors(res);
    } catch (err) {
      return withCors(
        jsonResponse(
          {
            error: err instanceof Error ? err.message : "Internal server error",
            code: "INTERNAL_ERROR",
          },
          500
        )
      );
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const result = await new D1FlashStore(
          env.BASIC_FLASH_DB
        ).purgeExpiredVolumes();
        console.log(JSON.stringify({ event: "flash_ttl_purge", ...result }));
      })()
    );
  },
};
