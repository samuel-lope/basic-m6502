import { describe, expect, it } from "vitest";
import { TERMINAL_HTML } from "../src/terminal-ui";

const RAIL_BUTTONS = [
  "railConnect",
  "railCopyLink",
  "railNewSession",
  "railReset",
  "railBreak",
  "railDemo",
  "railFiles",
] as const;

const ORIGINAL_BUTTONS = [
  "btnConnect",
  "btnCopyLink",
  "btnNewSession",
  "btnReset",
  "btnBreak",
  "btnDemo",
  "btnFlashPanel",
] as const;

function desktopBlock(html: string): string {
  const start = html.indexOf("@media (min-width: 821px)");
  const end = html.indexOf("@media (max-width: 820px)");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
}

describe("terminal UI desktop rail layout", () => {
  it("renders the icon rail with one button per header action", () => {
    expect(TERMINAL_HTML).toContain('id="rail"');
    for (const id of RAIL_BUTTONS) {
      expect(TERMINAL_HTML).toContain(`id="${id}"`);
    }
  });

  it("keeps the original header buttons in the DOM for the rail to forward to", () => {
    for (const id of ORIGINAL_BUTTONS) {
      expect(TERMINAL_HTML).toContain(`id="${id}"`);
    }
    for (let i = 0; i < RAIL_BUTTONS.length; i++) {
      expect(TERMINAL_HTML).toContain(
        `["${RAIL_BUTTONS[i]}", "${ORIGINAL_BUTTONS[i]}"]`
      );
    }
  });

  it("reserves 5% for the rail and 40% of the screen for the flash sheet on desktop", () => {
    const block = desktopBlock(TERMINAL_HTML);
    expect(block).toContain("grid-template-columns: minmax(0, 1fr) 5%");
    expect(block).toContain("grid-template-columns: minmax(0, 1fr) 40vw");
    expect(block).toContain(".controls-group button");
  });

  it("hides the rail outside the desktop media query", () => {
    expect(TERMINAL_HTML).toContain("#rail {\n      display: none;");
    const mobileStart = TERMINAL_HTML.indexOf("@media (max-width: 820px)");
    const mobile = TERMINAL_HTML.slice(mobileStart);
    expect(mobile).not.toContain("#rail {");
  });
});
