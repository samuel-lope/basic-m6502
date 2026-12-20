export const APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="#070b08"/>
  <rect x="6" y="6" width="116" height="116" rx="18" fill="none" stroke="#1e3524" stroke-width="4"/>
  <text x="64" y="56" text-anchor="middle" fill="#a6ffba" font-family="ui-monospace, monospace" font-size="30" font-weight="700">6502</text>
  <text x="64" y="92" text-anchor="middle" fill="#58ff7a" font-family="ui-monospace, monospace" font-size="22" font-weight="700">&gt; BASIC_</text>
</svg>`;

export const MANIFEST_JSON = JSON.stringify(
  {
    name: "MOS 6502 · MS-BASIC 1.1",
    short_name: "BASIC 6502",
    description: "Microsoft BASIC 6502 emulator running on Cloudflare Workers",
    start_url: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#070b08",
    theme_color: "#070b08",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ],
  },
  null,
  2
);

export const TERMINAL_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="color-scheme" content="dark" />
  <meta name="theme-color" content="#070b08" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="mobile-web-app-capable" content="yes" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/icon.svg" />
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
      --app-height: 100dvh;
      --mono: ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      height: var(--app-height);
      background: var(--bg);
      color: var(--fg);
      font-family: var(--mono);
      overflow: hidden;
      overscroll-behavior: none;
      -webkit-text-size-adjust: 100%;
    }
    .app {
      display: grid;
      grid-template-rows: auto 1fr auto auto;
      height: var(--app-height);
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
    .controls-group {
      display: contents;
    }
    .sheet-title-row {
      display: none;
    }
    .mobile-only {
      display: none;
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
      touch-action: manipulation;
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
      flex-shrink: 0;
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
      -webkit-overflow-scrolling: touch;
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
      gap: 8px;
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
    #quickKeys {
      display: none;
    }
    #sheetBackdrop {
      display: none;
    }
    #rail {
      display: none;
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
      min-width: 0;
    }

    @media (min-width: 821px) {
      .app {
        grid-template-columns: minmax(0, 1fr) 5%;
      }
      header, .workspace, #quickKeys, footer {
        grid-column: 1;
      }
      /* The header keeps only fields, selects and checkboxes on desktop;
         every header button moves to the icon rail. */
      .controls-group button {
        display: none;
      }
      #rail {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        padding: 10px 0;
        background: var(--panel);
        border-left: 1px solid var(--border);
        grid-column: 2;
        grid-row: 1 / -1;
      }
      #rail button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 40px;
        padding: 0;
        flex-shrink: 0;
      }
      .app:has(.workspace.with-flash) #railFiles {
        background: #132217;
        border-color: var(--fg-dim);
        color: var(--accent);
      }
      .workspace.with-flash {
        grid-template-columns: minmax(0, 1fr) 40vw;
      }
    }

    @media (max-width: 820px) {
      header {
        flex-wrap: nowrap;
        padding: max(8px, env(safe-area-inset-top)) 10px 8px;
        gap: 6px;
      }
      .brand {
        font-size: 13px;
        margin-right: 0;
        white-space: nowrap;
      }
      .mobile-only {
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      #cpuMeta, #statusText {
        display: none;
      }
      header button {
        min-height: 36px;
        padding: 4px 10px;
        font-size: 12px;
      }
      #sheetBackdrop.open {
        display: block;
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.65);
        z-index: 30;
      }
      .controls-group {
        display: none;
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 40;
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
        max-height: 82%;
        overflow-y: auto;
        background: var(--panel);
        border-top: 1px solid var(--border);
        border-radius: 14px 14px 0 0;
        padding: 14px 16px max(16px, env(safe-area-inset-bottom));
        box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.6);
      }
      .controls-group.open {
        display: flex;
      }
      .controls-group .sheet-title-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-weight: 700;
        color: var(--accent);
        padding-bottom: 4px;
        border-bottom: 1px solid var(--border);
      }
      .controls-group label {
        justify-content: space-between;
        font-size: 14px;
        min-height: 44px;
      }
      .controls-group input[type="text"],
      .controls-group select,
      .controls-group button {
        font-size: 16px;
        min-height: 44px;
        padding: 8px 12px;
      }
      .controls-group input[type="checkbox"] {
        width: 20px;
        height: 20px;
      }
      .workspace.with-flash {
        grid-template-columns: 1fr;
      }
      aside#flashDrawer {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        height: 82%;
        z-index: 40;
        border-left: none;
        border-top: 1px solid var(--border);
        border-radius: 14px 14px 0 0;
        padding: 14px 16px max(16px, env(safe-area-inset-bottom));
        box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.6);
      }
      aside#flashDrawer button,
      aside#flashDrawer input[type="text"],
      aside#flashDrawer textarea {
        font-size: 16px;
        min-height: 42px;
      }
      .flash-item-btns button {
        min-height: 36px;
        font-size: 12px;
        padding: 4px 10px;
      }
      main {
        padding: 10px 12px;
      }
      #screen {
        font-size: 13px;
        line-height: 1.4;
      }
      #quickKeys {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        background: #09100b;
        border-top: 1px solid var(--border);
        overflow-x: auto;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
      }
      #quickKeys::-webkit-scrollbar { display: none; }
      #quickKeys button {
        flex: 0 0 auto;
        min-width: 44px;
        min-height: 38px;
        padding: 6px 10px;
        font-size: 13px;
        font-weight: 600;
        border-radius: 6px;
      }
      footer {
        padding: 8px 10px max(8px, env(safe-area-inset-bottom));
      }
      #cmd {
        font-size: 16px;
        min-height: 36px;
      }
      #btnSend {
        min-height: 40px;
        padding: 6px 14px;
        font-size: 14px;
      }
    }
  </style>
</head>
<body>
  <div class="app">
    <header>
      <span class="brand">MOS 6502 · BASIC</span>
      <span class="status">
        <span id="dot" class="dot"></span>
        <span id="statusText">connecting</span>
        <span id="cpuMeta"></span>
      </span>
      <span class="spacer mobile-only"></span>
      <button id="btnMobileCopy" class="mobile-only" type="button">Copy</button>
      <button id="btnMobileFiles" class="mobile-only" type="button">Files</button>
      <button id="btnMobileSettings" class="mobile-only" type="button" aria-label="Settings">⚙</button>

      <div id="controlsGroup" class="controls-group">
        <div class="sheet-title-row">
          <span>SESSION SETTINGS</span>
          <button id="btnCloseSettings" type="button">✕</button>
        </div>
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
        <label>Clock
          <select id="clockHz">
            <option value="1000000" selected>1 MHz (Real)</option>
            <option value="500000">0,5 MHz</option>
            <option value="2000000">2 MHz</option>
            <option value="0">Ilimitado (Turbo)</option>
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
      </div>
      <span class="spacer"></span>
    </header>

    <div id="sheetBackdrop"></div>

    <div id="workspace" class="workspace">
      <main id="viewport">
        <pre id="screen"></pre>
      </main>

      <aside id="flashDrawer">
        <div class="flash-header">
          <span>FLASH MEMORY (D1)</span>
          <span id="flashUsage">disabled</span>
          <button id="btnCloseFlash" class="mobile-only" type="button">✕</button>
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

    <div id="quickKeys" aria-label="Quick BASIC keys">
      <button type="button" data-exec="RUN">RUN</button>
      <button type="button" data-exec="LIST">LIST</button>
      <button type="button" data-exec="FILES">FILES</button>
      <button type="button" data-ctrl="c">Ctrl+C</button>
      <button type="button" data-hist="-1">↑</button>
      <button type="button" data-hist="1">↓</button>
      <button type="button" data-ins='"'>"</button>
      <button type="button" data-ins=":">:</button>
      <button type="button" data-ins=";">;</button>
      <button type="button" data-ins="=">=</button>
      <button type="button" data-ins="(">(</button>
      <button type="button" data-ins=")">)</button>
    </div>

    <footer>
      <span class="prompt-glyph">&gt;</span>
      <input id="cmd" type="text" autocomplete="off" autocorrect="off" autocapitalize="characters" enterkeyhint="send" spellcheck="false" placeholder="PRINT 2+2" autofocus />
      <button id="btnSend" type="button">Send</button>
    </footer>

    <nav id="rail" aria-label="Actions">
      <button id="railConnect" type="button" title="Connect" aria-label="Connect"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7z"/><path d="M12 16v5"/></svg></button>
      <button id="railCopyLink" type="button" title="Copy Link" aria-label="Copy Link"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 5.9"/><path d="M14 10a5 5 0 0 0-7.1 0L4.5 12.4a5 5 0 0 0 7.1 7.1L13 18.1"/></svg></button>
      <button id="railNewSession" type="button" title="New Session" aria-label="New Session"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 13v6M9 16h6"/></svg></button>
      <button id="railReset" type="button" title="Reset" aria-label="Reset"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg></button>
      <button id="railBreak" type="button" title="Break (Ctrl+C)" aria-label="Break (Ctrl+C)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M9 9l6 6M15 9l-6 6"/></svg></button>
      <button id="railDemo" type="button" title="Demo" aria-label="Demo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l14 8-14 8z"/></svg></button>
      <button id="railFiles" type="button" title="Files" aria-label="Files"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></button>
    </nav>
  </div>

  <script>
    const screen = document.getElementById("screen");
    const viewport = document.getElementById("viewport");
    const workspace = document.getElementById("workspace");
    const controlsGroup = document.getElementById("controlsGroup");
    const sheetBackdrop = document.getElementById("sheetBackdrop");
    const cmdInput = document.getElementById("cmd");
    const sessionInput = document.getElementById("sessionId");
    const memorySelect = document.getElementById("memoryKb");
    const clockSelect = document.getElementById("clockHz");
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

    function syncViewportHeight() {
      const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      document.documentElement.style.setProperty("--app-height", h + "px");
      viewport.scrollTop = viewport.scrollHeight;
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncViewportHeight);
      window.visualViewport.addEventListener("scroll", syncViewportHeight);
    } else {
      window.addEventListener("resize", syncViewportHeight);
    }
    syncViewportHeight();

    function closeSheets() {
      controlsGroup.classList.remove("open");
      workspace.classList.remove("with-flash");
      sheetBackdrop.classList.remove("open");
    }

    function openSettingsSheet() {
      workspace.classList.remove("with-flash");
      controlsGroup.classList.add("open");
      sheetBackdrop.classList.add("open");
    }

    function toggleFlashSheet() {
      controlsGroup.classList.remove("open");
      const opening = !workspace.classList.contains("with-flash");
      workspace.classList.toggle("with-flash", opening);
      sheetBackdrop.classList.toggle("open", opening);
      if (opening) refreshFlash();
    }

    function setStatus(state, label) {
      dot.className = "dot" + (state ? " " + state : "");
      statusText.textContent = label;
    }

    function appendOutput(text) {
      if (!text) return;
      screen.textContent += text.split("\\r\\n").join("\\n").split("\\r").join("\\n");
      viewport.scrollTop = viewport.scrollHeight;
    }

    const initialSlug = decodeURIComponent(location.pathname.split("/").filter(Boolean)[0] || "");
    sessionInput.value = initialSlug;

    function currentSession() {
      return (sessionInput.value || initialSlug || "default").trim();
    }

    function updateMeta(msg) {
      if (msg.memoryKb) memorySelect.value = String(msg.memoryKb);
      if (typeof msg.flashEnabled === "boolean") flashToggle.checked = msg.flashEnabled;
      if (msg.clockHz !== undefined && msg.clockHz !== null) clockSelect.value = String(msg.clockHz);
      const ramLabel = msg.memoryKb || memorySelect.value;
      const flashLabel = flashToggle.checked ? " · Flash 256K" : "";
      const hz = msg.clockHz !== undefined && msg.clockHz !== null ? msg.clockHz : Number(clockSelect.value);
      const clockLabel = hz === 0 ? " · Turbo" : " · " + String(hz / 1000000).replace(".", ",") + " MHz";
      if (msg.pc) {
        cpuMeta.textContent = "· " + ramLabel + " KB" + flashLabel + clockLabel + " · PC " + msg.pc + (msg.cycles !== undefined ? " · " + msg.cycles + " cyc" : "");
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
          bLoad.onclick = () => {
            sendRaw('LOAD "' + f.filename + '"\\r');
            if (window.innerWidth <= 820) closeSheets();
          };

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
      const url = proto + "//" + location.host + "/session/" + sid + "/ws?memoryKb=" + mem + "&flash=" + fl + "&clockHz=" + encodeURIComponent(clockSelect.value);
      setStatus("", "connecting");
      ws = new WebSocket(url);

      ws.addEventListener("open", () => {
        setStatus("ok", "connected");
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

    function stepHistory(dir) {
      if (dir < 0) {
        if (history.length > 0 && histIdx > 0) {
          histIdx--;
          cmdInput.value = history[histIdx];
        }
      } else {
        if (histIdx < history.length - 1) {
          histIdx++;
          cmdInput.value = history[histIdx];
        } else {
          histIdx = history.length;
          cmdInput.value = "";
        }
      }
    }

    function insertAtCursor(str) {
      const start = cmdInput.selectionStart ?? cmdInput.value.length;
      const end = cmdInput.selectionEnd ?? cmdInput.value.length;
      cmdInput.value = cmdInput.value.slice(0, start) + str + cmdInput.value.slice(end);
      const pos = start + str.length;
      cmdInput.setSelectionRange(pos, pos);
      cmdInput.focus();
    }

    upperToggle.addEventListener("change", () => {
      cmdInput.setAttribute("autocapitalize", upperToggle.checked ? "characters" : "none");
    });

    document.getElementById("btnMobileSettings").addEventListener("click", openSettingsSheet);
    document.getElementById("btnCloseSettings").addEventListener("click", closeSheets);
    document.getElementById("btnMobileFiles").addEventListener("click", toggleFlashSheet);
    document.getElementById("btnCloseFlash").addEventListener("click", closeSheets);
    sheetBackdrop.addEventListener("click", closeSheets);

    const btnMobileCopy = document.getElementById("btnMobileCopy");
    btnMobileCopy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        btnMobileCopy.textContent = "Copied!";
        setTimeout(() => { btnMobileCopy.textContent = "Copy"; }, 1500);
      } catch {}
    });

    document.getElementById("quickKeys").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.exec) {
        sendRaw(btn.dataset.exec + "\\r");
        cmdInput.focus();
      } else if (btn.dataset.ctrl === "c") {
        sendRaw("\\x03");
        cmdInput.focus();
      } else if (btn.dataset.hist) {
        stepHistory(Number(btn.dataset.hist));
        cmdInput.focus();
      } else if (btn.dataset.ins !== undefined) {
        insertAtCursor(btn.dataset.ins);
      }
    });

    document.getElementById("btnConnect").addEventListener("click", () => {
      const nextSid = currentSession();
      if (nextSid && location.pathname !== "/" + nextSid) {
        location.href = "/" + encodeURIComponent(nextSid);
        return;
      }
      screen.textContent = "";
      closeSheets();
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
        flashEnabled: flashToggle.checked,
        clockHz: Number(clockSelect.value)
      }));
      closeSheets();
      cmdInput.focus();
    });

    document.getElementById("btnBreak").addEventListener("click", () => {
      sendRaw("\\x03");
      closeSheets();
      cmdInput.focus();
    });

    document.getElementById("btnDemo").addEventListener("click", () => {
      sendRaw('10 FOR I=1 TO 5\\r20 PRINT "6502 STEP";I\\r30 NEXT I\\rRUN\\r');
      closeSheets();
      cmdInput.focus();
    });

    document.getElementById("btnFlashPanel").addEventListener("click", toggleFlashSheet);

    // Desktop icon rail: rail buttons forward to the original header
    // buttons, which stay in the DOM (hidden on desktop only) so every
    // existing handler — and the mobile settings sheet — works unchanged.
    for (const [railId, targetId] of [
      ["railConnect", "btnConnect"],
      ["railCopyLink", "btnCopyLink"],
      ["railNewSession", "btnNewSession"],
      ["railReset", "btnReset"],
      ["railBreak", "btnBreak"],
      ["railDemo", "btnDemo"],
      ["railFiles", "btnFlashPanel"],
    ]) {
      const railBtn = document.getElementById(railId);
      const targetBtn = document.getElementById(targetId);
      if (railBtn && targetBtn) {
        railBtn.addEventListener("click", () => targetBtn.click());
      }
    }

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
        stepHistory(-1);
        e.preventDefault();
      } else if (e.key === "ArrowDown") {
        stepHistory(1);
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
