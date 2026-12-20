import { DurableObject } from "cloudflare:workers";
import { Bus } from "./bus";
import { CPU6502, type CPUState } from "./cpu6502";
import { OPENAPI_SPEC, SWAGGER_UI_HTML } from "./openapi";
import { ROM_DATA } from "./rom";
import { TERMINAL_HTML } from "./terminal-ui";

export interface Env {
  BASIC_SESSION: DurableObjectNamespace<BasicSessionDO>;
}

export type StopReason = "waiting_for_input" | "cycle_budget_exceeded";

export interface ExecResult {
  sessionId: string;
  output: string;
  stopReason: StopReason;
  cycles: number;
  pc: string;
}

/**
 * Maximum 6502 clock cycles executed per HTTP/WebSocket turn.
 * Prevents hitting Cloudflare Workers CPU time limits on infinite loops (e.g. 10 GOTO 10).
 */
const MAX_CYCLES_PER_REQUEST = 500_000;

/**
 * Cycle budget reserved for cold-boot RAM auto-sizing (~640k cycles for 32 KB probe).
 */
const BOOT_CYCLE_BUDGET = 2_000_000;

export class BasicSessionDO extends DurableObject<Env> {
  private bus: Bus;
  private cpu: CPU6502;
  private initialized = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.bus = new Bus(ROM_DATA);
    this.cpu = new CPU6502(this.bus);

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS session_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          cpu_json TEXT NOT NULL,
          ram BLOB NOT NULL
        )
      `);
      await this.restoreState();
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
   * Run the 6502 CPU until either:
   *  1. BASIC attempts to read IO_INCH ($D001) with an empty inputQueue (smart halt), OR
   *  2. The cycle budget is exhausted.
   */
  private runUntilPause(maxCycles: number): {
    output: string;
    stopReason: StopReason;
    cycles: number;
  } {
    let cycles = 0;
    let stopReason: StopReason = "cycle_budget_exceeded";

    while (cycles < maxCycles) {
      const stepCycles = this.cpu.step();
      // === I/O BOUNDARY: BASIC -> Worker ===
      // When CPU reads $D001 (INCH) with empty inputQueue, CPU6502.step()
      // rolls back PC and returns 0 with bus.waitingForInput = true.
      if (this.bus.waitingForInput) {
        stopReason = "waiting_for_input";
        break;
      }
      cycles += stepCycles;
    }

    const output = this.bus.drainOutput();
    return { output, stopReason, cycles };
  }

  /**
   * Reset the 6502 machine and auto-complete OSI cold-boot prompts
   * (MEMORY SIZE? / TERMINAL WIDTH?) so the session lands directly at `OK`.
   */
  public async resetSession(sessionId: string): Promise<ExecResult> {
    this.bus.reset();
    this.cpu.reset();
    this.initialized = true;

    let totalCycles = 0;
    let result = this.runUntilPause(BOOT_CYCLE_BUDGET);
    let output = result.output;
    totalCycles += result.cycles;

    if (output.includes("MEMORY SIZE")) {
      this.bus.enqueueInput("\r");
      result = this.runUntilPause(BOOT_CYCLE_BUDGET);
      output += result.output;
      totalCycles += result.cycles;
    }

    if (output.includes("TERMINAL WIDTH")) {
      this.bus.enqueueInput("\r");
      result = this.runUntilPause(BOOT_CYCLE_BUDGET);
      output += result.output;
      totalCycles += result.cycles;
    }

    this.persistState();

    return {
      sessionId,
      output,
      stopReason: result.stopReason,
      cycles: totalCycles,
      pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
    };
  }

  /**
   * Feed ASCII input into IO_INCH ($D001) and execute up to MAX_CYCLES_PER_REQUEST.
   */
  public async execInput(sessionId: string, input: string): Promise<ExecResult> {
    let prefixOutput = "";
    if (!this.initialized) {
      const boot = await this.resetSession(sessionId);
      prefixOutput = boot.output;
    }

    // === I/O BOUNDARY: Worker -> BASIC ===
    this.bus.clearBreak();
    this.bus.enqueueInput(input);

    const result = this.runUntilPause(MAX_CYCLES_PER_REQUEST);
    this.persistState();

    return {
      sessionId,
      output: prefixOutput + result.output,
      stopReason: result.stopReason,
      cycles: result.cycles,
      pc: `0x${this.cpu.pc.toString(16).padStart(4, "0")}`,
    };
  }

  /**
   * WebSocket upgrade handler using Durable Object WebSocket Hibernation API.
   */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId") ?? "default";
    this.ctx.acceptWebSocket(server, [sessionId]);

    if (!this.initialized) {
      const boot = await this.resetSession(sessionId);
      if (boot.output) {
        server.send(JSON.stringify({ type: "output", ...boot }));
      }
    } else {
      server.send(
        JSON.stringify({
          type: "ready",
          sessionId,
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

    if (text.startsWith("{")) {
      try {
        const parsed = JSON.parse(text) as { type?: unknown };
        if (parsed.type === "reset") {
          const res = await this.resetSession(sessionId);
          ws.send(JSON.stringify({ type: "output", ...res }));
          return;
        }
      } catch {
        // Not JSON control frame; pass through as raw BASIC input
      }
    }

    const res = await this.execInput(sessionId, text);
    ws.send(JSON.stringify({ type: "output", ...res }));
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === "/") {
      return new Response(TERMINAL_HTML, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (request.method === "GET" && path === "/docs") {
      return new Response(SWAGGER_UI_HTML, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (request.method === "GET" && path === "/openapi.json") {
      return new Response(JSON.stringify(OPENAPI_SPEC, null, 2), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "access-control-allow-origin": "*",
        },
      });
    }

    if (request.method === "GET" && path === "/api") {
      return jsonResponse({
        name: "Microsoft BASIC 6502 on Cloudflare Workers",
        endpoints: [
          "GET  /",
          "GET  /api",
          "GET  /docs",
          "GET  /openapi.json",
          "POST /session/:id/reset",
          "POST /session/:id/exec",
          "GET  /session/:id/ws",
        ],
      });
    }

    const match = path.match(/^\/session\/([^/]+)\/(reset|exec|ws)$/);
    if (!match) {
      return jsonResponse({ error: "Not found" }, 404);
    }

    const sessionId = decodeURIComponent(match[1]!);
    const action = match[2]!;
    const stub = env.BASIC_SESSION.getByName(sessionId);

    if (action === "reset" && request.method === "POST") {
      const result = await stub.resetSession(sessionId);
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
  },
};
