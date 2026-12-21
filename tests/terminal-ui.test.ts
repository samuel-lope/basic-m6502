import { describe, expect, it } from "vitest";
import { TERMINAL_HTML } from "../src/terminal-ui";

// A pagina do terminal agora e uma hospedeira fina do uniterm v0.2.0
// (componente compartilhado com o msdos-8086). Estes testes fixam o
// contrato da hospedagem: CDN versionada, modo line, acoes, paineis e
// os endpoints que a pagina continua usando. O layout (trilho, folhas,
// folhas mobile) vive no uniterm.css e e testado la.

describe("terminal UI (uniterm host page)", () => {
  it("loads the pinned uniterm assets from the CDN", () => {
    expect(TERMINAL_HTML).toContain(
      "https://uniterm.samuellopes.com.br/v0.3.0/uniterm.css"
    );
    expect(TERMINAL_HTML).toContain(
      'from "https://uniterm.samuellopes.com.br/v0.3.0/uniterm.js"'
    );
  });

  it("configures the component in line mode with path sessions", () => {
    expect(TERMINAL_HTML).toContain('mode: "line"');
    expect(TERMINAL_HTML).toContain('sessionParam: "path"');
    expect(TERMINAL_HTML).toContain("upperCase: true");
    // Moldura unica (v0.3.0): nada de tema nem trilho proprios.
    expect(TERMINAL_HTML).not.toContain("rail: true");
    expect(TERMINAL_HTML).not.toContain("theme: {");
  });

  it("creates a fresh session through the terminal (generated key)", () => {
    expect(TERMINAL_HTML).toContain("t.newSession()");
  });

  it("declares the machine actions, including the hosted panels", () => {
    for (const id of [
      "connect",
      "copylink",
      "newsession",
      "reset",
      "break",
      "demo",
      "settings",
      "files",
    ]) {
      expect(TERMINAL_HTML).toContain(`id: "${id}"`);
    }
    expect(TERMINAL_HTML).toContain('panel: "settings"');
    expect(TERMINAL_HTML).toContain('panel: "flash"');
    expect(TERMINAL_HTML).toContain('id: "settings", title: "SESSION SETTINGS"');
    expect(TERMINAL_HTML).toContain('id: "flash", title: "FLASH MEMORY (D1)"');
  });

  it("keeps the BASIC quick keys", () => {
    expect(TERMINAL_HTML).toContain('{ label: "RUN", exec: "RUN" }');
    expect(TERMINAL_HTML).toContain('{ label: "LIST", exec: "LIST" }');
    expect(TERMINAL_HTML).toContain('{ label: "FILES", exec: "FILES" }');
    expect(TERMINAL_HTML).toContain('ctrl: "\\x03"');
  });

  it("sends reset as a uniterm control frame with the machine params", () => {
    expect(TERMINAL_HTML).toContain('t.control("reset", {');
    expect(TERMINAL_HTML).toContain("memoryKb: Number(state.memoryKb)");
    expect(TERMINAL_HTML).toContain("flashEnabled: state.flash");
    expect(TERMINAL_HTML).toContain("clockHz: Number(state.clockHz)");
  });

  it("passes RAM, Flash and Clock to the WebSocket URL", () => {
    expect(TERMINAL_HTML).toContain('"/ws?memoryKb=" + state.memoryKb');
    expect(TERMINAL_HTML).toContain('"&flash=" + (state.flash ? "1" : "0")');
    expect(TERMINAL_HTML).toContain('"&clockHz=" + state.clockHz');
  });

  it("keeps the Flash endpoints used by the hosted panel", () => {
    expect(TERMINAL_HTML).toContain('"/flash"');
    expect(TERMINAL_HTML).toContain('"/flash/enable"');
    expect(TERMINAL_HTML).toContain('"/flash/files/"');
  });

  it("keeps the PWA manifest and icon links", () => {
    expect(TERMINAL_HTML).toContain('href="/manifest.webmanifest"');
    expect(TERMINAL_HTML).toContain('href="/icon.svg"');
  });
});
