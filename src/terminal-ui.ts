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
    input[type="text"], select, button, textarea {
      font-family: var(--mono);
      font-size: 12px;
      background: #060a07;
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 4px 8px;
    }
    input[type="text"]:focus, textarea:focus {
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
    .workspace {
      display: grid;
      grid-template-columns: 1fr;
      min-height: 0;
    }
    .workspace.with-flash {
      grid-template-columns: 1fr 340px;
    }
    main {
      overflow-y: auto;
      padding: 14px 16px;
      min-height: 0;
    }
    #screen {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 14px;
      line-height: 1.45;
      text-shadow: 0 0 6px rgba(88, 255, 122, 0.25);
    }
    aside#flashDrawer {
      display: none;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      background: var(--panel);
      border-left: 1px solid var(--border);
      overflow-y: auto;
      font-size: 12px;
    }
    .workspace.with-flash aside#flashDrawer {
      display: flex;
    }
    .flash-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-weight: 700;
      color: var(--accent);
    }
    .flash-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .flash-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .flash-item {
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 6px 8px;
      background: #060a07;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .flash-item-top {
      display: flex;
      justify-content: space-between;
      color: var(--accent);
    }
    .flash-item-btns {
      display: flex;
      gap: 4px;
      flex-wrap: wrap;
    }
    .flash-item-btns button {
      padding: 2px 6px;
      font-size: 11px;
    }
    #flashEditorBox {
      display: none;
      flex-direction: column;
      gap: 6px;
      border-top: 1px solid var(--border);
      padding-top: 8px;
    }
    #flashEditorBox.open { display: flex; }
    #flashEditorContent {
      width: 100%;
      min-height: 140px;
      resize: vertical;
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
    @media (max-width: 820px) {
      .workspace.with-flash {
        grid-template-columns: 1fr;
        grid-template-rows: 1fr 260px;
      }
      aside#flashDrawer {
        border-left: none;
        border-top: 1px solid var(--border);
      }
    }
  </style>
</head>
<body>
  <div class="app">
    <header>
      <span class="brand">MOS 6502 · MS-BASIC 1.1</span>
      <label>Session
        <input id="sessionId" type="text" value="" size="16" />
      </label>
      <label>RAM
        <select id="memoryKb">
          <option value="32" selected>32 KB (Padrão)</option>
          <option value="48">48 KB</option>
          <option value="54">54 KB (Máx.)</option>
        </select>
      </label>
      <label><input id="flashToggle" type="checkbox" /> Flash (256 KB)</label>
      <button id="btnConnect" type="button">Connect</button>
      <button id="btnCopyLink" type="button">Copy Link</button>
      <button id="btnNewSession" type="button">New Session</button>
      <button id="btnReset" type="button">Reset</button>
      <button id="btnBreak" type="button">Break (Ctrl+C)</button>
      <button id="btnDemo" type="button">Demo</button>
      <button id="btnFlashPanel" type="button">Files</button>
      <label><input id="upperToggle" type="checkbox" checked /> UPPERCASE</label>
      <span class="spacer"></span>
      <span class="status">
        <span id="dot" class="dot"></span>
        <span id="statusText">connecting</span>
        <span id="cpuMeta"></span>
      </span>
    </header>

    <div id="workspace" class="workspace">
      <main id="viewport">
        <pre id="screen"></pre>
      </main>

      <aside id="flashDrawer">
        <div class="flash-header">
          <span>FLASH MEMORY (D1)</span>
          <span id="flashUsage">disabled</span>
        </div>
        <div class="flash-actions">
          <button id="btnFlashEnable" type="button">Enable 256 KB</button>
          <button id="btnFlashRefresh" type="button">Refresh</button>
          <button id="btnFlashNew" type="button">New .BAS</button>
          <button id="btnFlashUpload" type="button">Upload .BAS</button>
          <input id="flashFileInput" type="file" accept=".bas,.txt" style="display:none" />
        </div>
        <div id="flashList" class="flash-list"></div>
        <div id="flashEditorBox">
          <input id="flashEditorName" type="text" placeholder="PROGRAM.BAS" />
          <textarea id="flashEditorContent" placeholder="10 PRINT &quot;OLA&quot;&#10;20 END"></textarea>
          <div class="flash-actions">
            <button id="btnFlashSaveEditor" type="button">Save to Flash</button>
            <button id="btnFlashCloseEditor" type="button">Close</button>
          </div>
        </div>
      </aside>
    </div>

    <footer>
      <span class="prompt-glyph">&gt;</span>
      <input id="cmd" type="text" autocomplete="off" spellcheck="false" placeholder="PRINT 2+2 (Enter to send)" autofocus />
      <button id="btnSend" type="button">Send</button>
    </footer>
  </div>

  <script>
    const screen = document.getElementById("screen");
    const viewport = document.getElementById("viewport");
    const workspace = document.getElementById("workspace");
    const cmdInput = document.getElementById("cmd");
    const sessionInput = document.getElementById("sessionId");
    const memorySelect = document.getElementById("memoryKb");
    const flashToggle = document.getElementById("flashToggle");
    const upperToggle = document.getElementById("upperToggle");
    const dot = document.getElementById("dot");
    const statusText = document.getElementById("statusText");
    const cpuMeta = document.getElementById("cpuMeta");
    const flashUsage = document.getElementById("flashUsage");
    const flashList = document.getElementById("flashList");
    const flashEditorBox = document.getElementById("flashEditorBox");
    const flashEditorName = document.getElementById("flashEditorName");
    const flashEditorContent = document.getElementById("flashEditorContent");
    const flashFileInput = document.getElementById("flashFileInput");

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

    const initialSlug = decodeURIComponent(location.pathname.replace(/^\/+/, "").split("/")[0] || "");
    sessionInput.value = initialSlug;

    function currentSession() {
      return (sessionInput.value || initialSlug || "default").trim();
    }

    function updateMeta(msg) {
      if (msg.memoryKb) memorySelect.value = String(msg.memoryKb);
      if (typeof msg.flashEnabled === "boolean") flashToggle.checked = msg.flashEnabled;
      const ramLabel = msg.memoryKb || memorySelect.value;
      const flashLabel = flashToggle.checked ? " · Flash 256K" : "";
      if (msg.pc) {
        cpuMeta.textContent = "· " + ramLabel + " KB" + flashLabel + " · PC " + msg.pc + (msg.cycles !== undefined ? " · " + msg.cycles + " cyc" : "");
      }
    }

    async function refreshFlash() {
      const sid = encodeURIComponent(currentSession());
      try {
        const res = await fetch("/session/" + sid + "/flash");
        const vol = await res.json();
        flashToggle.checked = Boolean(vol.enabled);
        if (vol.enabled) {
          const exp = vol.expiresAt ? " · exp " + vol.expiresAt.slice(0, 10) : "";
          flashUsage.textContent =
            Math.round(vol.usedBytes / 1024) + " / " + Math.round(vol.capacityBytes / 1024) + " KB (" + vol.usedBytes + " B)" + exp;
        } else {
          flashUsage.textContent = "disabled (30d TTL)";
        }
        flashList.innerHTML = "";
        if (!vol.enabled) return;
        for (const f of vol.files || []) {
          const item = document.createElement("div");
          item.className = "flash-item";
          const top = document.createElement("div");
          top.className = "flash-item-top";
          top.innerHTML = "<span>" + f.filename + "</span><span>" + f.sizeBytes + " B</span>";
          const btns = document.createElement("div");
          btns.className = "flash-item-btns";

          const bLoad = document.createElement("button");
          bLoad.textContent = "Load";
          bLoad.onclick = () => sendRaw('LOAD "' + f.filename + '"\\r');

          const bEdit = document.createElement("button");
          bEdit.textContent = "Edit";
          bEdit.onclick = async () => {
            const r = await fetch("/session/" + sid + "/flash/files/" + encodeURIComponent(f.filename));
            const data = await r.json();
            flashEditorName.value = data.filename;
            flashEditorContent.value = data.content || "";
            flashEditorBox.classList.add("open");
          };

          const bDl = document.createElement("button");
          bDl.textContent = "Download";
          bDl.onclick = () => {
            location.href = "/session/" + sid + "/flash/files/" + encodeURIComponent(f.filename) + "?download=1";
          };

          const bDel = document.createElement("button");
          bDel.textContent = "Delete";
          bDel.onclick = async () => {
            await fetch("/session/" + sid + "/flash/files/" + encodeURIComponent(f.filename), { method: "DELETE" });
            refreshFlash();
          };

          btns.append(bLoad, bEdit, bDl, bDel);
          item.append(top, btns);
          flashList.appendChild(item);
        }
      } catch {}
    }

    function connect() {
      if (ws) {
        ws.close();
        ws = null;
      }
      const sid = encodeURIComponent(currentSession());
      const mem = encodeURIComponent(memorySelect.value);
      const fl = flashToggle.checked ? "1" : "0";
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const url = proto + "//" + location.host + "/session/" + sid + "/ws?memoryKb=" + mem + "&flash=" + fl;
      setStatus("", "connecting");
      ws = new WebSocket(url);

      ws.addEventListener("open", () => {
        setStatus("ok", "connected");
        cmdInput.focus();
        refreshFlash();
      });

      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "output") {
            appendOutput(msg.output);
            updateMeta(msg);
            if (workspace.classList.contains("with-flash")) {
              refreshFlash();
            }
          } else if (msg.type === "ready") {
            updateMeta(msg);
            appendOutput("\\n[session '" + msg.sessionId + "' (" + (msg.memoryKb || memorySelect.value) + " KB) ready]\\nOK\\n");
          } else if (msg.type === "error") {
            appendOutput("\\n[error: " + msg.error + "]\\n");
          }
        } catch {
          appendOutput(String(ev.data));
        }
      });

      ws.addEventListener("close", () => setStatus("err", "disconnected"));
      ws.addEventListener("error", () => setStatus("err", "error"));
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
      if (upperToggle.checked) line = line.toUpperCase();
      if (line.length > 0) {
        history.push(cmdInput.value);
        histIdx = history.length;
      }
      cmdInput.value = "";
      sendRaw(line + "\\r");
    }

    document.getElementById("btnConnect").addEventListener("click", () => {
      const nextSid = currentSession();
      if (nextSid && location.pathname !== "/" + nextSid) {
        location.href = "/" + encodeURIComponent(nextSid);
        return;
      }
      screen.textContent = "";
      connect();
    });

    const btnCopyLink = document.getElementById("btnCopyLink");
    btnCopyLink.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        btnCopyLink.textContent = "Copied!";
        setTimeout(() => { btnCopyLink.textContent = "Copy Link"; }, 1500);
      } catch {}
    });

    document.getElementById("btnNewSession").addEventListener("click", () => {
      location.href = "/";
    });

    document.getElementById("btnReset").addEventListener("click", () => {
      screen.textContent = "";
      sendRaw(JSON.stringify({
        type: "reset",
        memoryKb: Number(memorySelect.value),
        flashEnabled: flashToggle.checked
      }));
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

    document.getElementById("btnFlashPanel").addEventListener("click", () => {
      workspace.classList.toggle("with-flash");
      if (workspace.classList.contains("with-flash")) refreshFlash();
    });

    async function enableFlashNow() {
      const sid = encodeURIComponent(currentSession());
      await fetch("/session/" + sid + "/flash/enable", { method: "POST" });
      flashToggle.checked = true;
      refreshFlash();
    }

    document.getElementById("btnFlashEnable").addEventListener("click", enableFlashNow);
    flashToggle.addEventListener("change", () => {
      if (flashToggle.checked) enableFlashNow();
    });
    document.getElementById("btnFlashRefresh").addEventListener("click", refreshFlash);
    document.getElementById("btnFlashNew").addEventListener("click", () => {
      flashEditorName.value = "PROGRAM.BAS";
      flashEditorContent.value = "";
      flashEditorBox.classList.add("open");
    });
    document.getElementById("btnFlashCloseEditor").addEventListener("click", () => {
      flashEditorBox.classList.remove("open");
    });
    document.getElementById("btnFlashSaveEditor").addEventListener("click", async () => {
      const sid = encodeURIComponent(currentSession());
      const name = encodeURIComponent(flashEditorName.value.trim() || "PROGRAM.BAS");
      await fetch("/session/" + sid + "/flash/files/" + name, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: flashEditorContent.value })
      });
      flashEditorBox.classList.remove("open");
      refreshFlash();
    });
    document.getElementById("btnFlashUpload").addEventListener("click", () => flashFileInput.click());
    flashFileInput.addEventListener("change", async () => {
      const file = flashFileInput.files && flashFileInput.files[0];
      if (!file) return;
      const content = await file.text();
      const sid = encodeURIComponent(currentSession());
      await fetch("/session/" + sid + "/flash/files/" + encodeURIComponent(file.name), {
        method: "PUT",
        headers: { "content-type": "text/plain" },
        body: content
      });
      flashFileInput.value = "";
      refreshFlash();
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
