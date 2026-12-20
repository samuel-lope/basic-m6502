export const TERMINAL_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="dark" />
  <title>MOS 6502 · MS-BASIC 1.1</title>
  <style>
    :root {
      --bg: #070b08;
      --panel: #0d1510;
      --border: #1e3524;
      --fg: #58ff7a;
      --fg-dim: #339949;
      --accent: #a6ffba;
      --warn: #ffcc4d;
      --err: #ff5f56;
      --mono: ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      height: 100dvh;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--mono);
      overflow: hidden;
    }
    .app {
      display: grid;
      grid-template-rows: auto 1fr auto;
      height: 100dvh;
      position: relative;
    }
    .app::after {
      content: "";
      pointer-events: none;
      position: fixed;
      inset: 0;
      background: repeating-linear-gradient(
        to bottom,
        rgba(0, 0, 0, 0) 0px,
        rgba(0, 0, 0, 0) 2px,
        rgba(0, 0, 0, 0.16) 3px
      );
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      font-size: 12px;
    }
    .brand {
      font-weight: 700;
      color: var(--accent);
      letter-spacing: 0.04em;
      margin-right: 6px;
    }
    label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--fg-dim);
    }
    input[type="text"], select, button {
      font-family: var(--mono);
      font-size: 12px;
      background: #060a07;
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 4px 8px;
    }
    input[type="text"]:focus {
      outline: 1px solid var(--fg);
      border-color: var(--fg);
    }
    button {
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    button:hover {
      background: #132217;
      border-color: var(--fg-dim);
    }
    button:active { transform: translateY(1px); }
    .spacer { flex: 1; }
    .status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--fg-dim);
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--warn);
    }
    .dot.ok { background: var(--fg); box-shadow: 0 0 6px var(--fg); }
    .dot.err { background: var(--err); }
    main {
      overflow-y: auto;
      padding: 14px 16px;
    }
    #screen {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 14px;
      line-height: 1.45;
      text-shadow: 0 0 6px rgba(88, 255, 122, 0.25);
    }
    footer {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      background: var(--panel);
      border-top: 1px solid var(--border);
    }
    .prompt-glyph {
      color: var(--accent);
      font-weight: 700;
      user-select: none;
    }
    #cmd {
      flex: 1;
      border: none;
      background: transparent;
      color: var(--fg);
      font-family: var(--mono);
      font-size: 14px;
      padding: 4px 0;
      outline: none;
    }
  </style>
</head>
<body>
  <div class="app">
    <header>
      <span class="brand">MOS 6502 · MS-BASIC 1.1</span>
      <label>Session
        <input id="sessionId" type="text" value="demo" size="10" />
      </label>
      <label>RAM
        <select id="memoryKb">
          <option value="32" selected>32 KB (Padrão)</option>
          <option value="48">48 KB</option>
          <option value="54">54 KB (Máx.)</option>
        </select>
      </label>
      <button id="btnConnect" type="button">Connect</button>
      <button id="btnReset" type="button">Reset</button>
      <button id="btnBreak" type="button">Break (Ctrl+C)</button>
      <button id="btnDemo" type="button">Demo</button>
      <label><input id="upperToggle" type="checkbox" checked /> UPPERCASE</label>
      <span class="spacer"></span>
      <span class="status">
        <span id="dot" class="dot"></span>
        <span id="statusText">connecting</span>
        <span id="cpuMeta"></span>
      </span>
    </header>

    <main id="viewport">
      <pre id="screen"></pre>
    </main>

    <footer>
      <span class="prompt-glyph">&gt;</span>
      <input id="cmd" type="text" autocomplete="off" spellcheck="false" placeholder="PRINT 2+2 (Enter to send)" autofocus />
      <button id="btnSend" type="button">Send</button>
    </footer>
  </div>

  <script>
    const screen = document.getElementById("screen");
    const viewport = document.getElementById("viewport");
    const cmdInput = document.getElementById("cmd");
    const sessionInput = document.getElementById("sessionId");
    const memorySelect = document.getElementById("memoryKb");
    const upperToggle = document.getElementById("upperToggle");
    const dot = document.getElementById("dot");
    const statusText = document.getElementById("statusText");
    const cpuMeta = document.getElementById("cpuMeta");

    let ws = null;
    const history = [];
    let histIdx = -1;

    function setStatus(state, label) {
      dot.className = "dot" + (state ? " " + state : "");
      statusText.textContent = label;
    }

    function appendOutput(text) {
      if (!text) return;
      screen.textContent += text.replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n");
      viewport.scrollTop = viewport.scrollHeight;
    }

    function currentSession() {
      return (sessionInput.value || "demo").trim() || "demo";
    }

    function connect() {
      if (ws) {
        ws.close();
        ws = null;
      }
      const sid = encodeURIComponent(currentSession());
      const mem = encodeURIComponent(memorySelect.value);
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const url = proto + "//" + location.host + "/session/" + sid + "/ws?memoryKb=" + mem;
      setStatus("", "connecting");
      ws = new WebSocket(url);

      ws.addEventListener("open", () => {
        setStatus("ok", "connected");
        cmdInput.focus();
      });

      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "output") {
            appendOutput(msg.output);
            if (msg.memoryKb) {
              memorySelect.value = String(msg.memoryKb);
            }
            if (msg.pc) {
              cpuMeta.textContent = "· " + (msg.memoryKb || memorySelect.value) + " KB · PC " + msg.pc + " · " + msg.cycles + " cyc";
            }
          } else if (msg.type === "ready") {
            if (msg.memoryKb) {
              memorySelect.value = String(msg.memoryKb);
            }
            appendOutput("\\n[session '" + msg.sessionId + "' (" + (msg.memoryKb || memorySelect.value) + " KB) ready]\\nOK\\n");
            if (msg.pc) cpuMeta.textContent = "· " + (msg.memoryKb || memorySelect.value) + " KB · PC " + msg.pc;
          } else if (msg.type === "error") {
            appendOutput("\\n[error: " + msg.error + "]\\n");
          }
        } catch {
          appendOutput(String(ev.data));
        }
      });

      ws.addEventListener("close", () => {
        setStatus("err", "disconnected");
      });

      ws.addEventListener("error", () => {
        setStatus("err", "error");
      });
    }

    function sendRaw(text) {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        appendOutput("\\n[not connected]\\n");
        return;
      }
      ws.send(text);
    }

    function sendLine() {
      let line = cmdInput.value;
      if (upperToggle.checked) {
        line = line.toUpperCase();
      }
      if (line.length > 0) {
        history.push(cmdInput.value);
        histIdx = history.length;
      }
      cmdInput.value = "";
      sendRaw(line + "\\r");
    }

    document.getElementById("btnConnect").addEventListener("click", () => {
      screen.textContent = "";
      connect();
    });

    document.getElementById("btnReset").addEventListener("click", () => {
      screen.textContent = "";
      sendRaw(JSON.stringify({ type: "reset", memoryKb: Number(memorySelect.value) }));
      cmdInput.focus();
    });

    document.getElementById("btnBreak").addEventListener("click", () => {
      sendRaw("\\x03");
      cmdInput.focus();
    });

    document.getElementById("btnDemo").addEventListener("click", () => {
      sendRaw('10 FOR I=1 TO 5\\r20 PRINT "6502 STEP";I\\r30 NEXT I\\rRUN\\r');
      cmdInput.focus();
    });

    document.getElementById("btnSend").addEventListener("click", sendLine);

    cmdInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        sendLine();
      } else if (e.key === "ArrowUp") {
        if (history.length > 0 && histIdx > 0) {
          histIdx--;
          cmdInput.value = history[histIdx];
        }
        e.preventDefault();
      } else if (e.key === "ArrowDown") {
        if (histIdx < history.length - 1) {
          histIdx++;
          cmdInput.value = history[histIdx];
        } else {
          histIdx = history.length;
          cmdInput.value = "";
        }
        e.preventDefault();
      } else if (e.ctrlKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        sendRaw("\\x03");
      }
    });

    connect();
  </script>
</body>
</html>
`;
