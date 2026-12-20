/**
 * Token table and RAM detokenizer for OSI 6502 BASIC 1.0 Rev 3.2 (asm/token_cf.s).
 * Token bytes start at 0x80 and map 1:1 to keywords in TOKEN_NAME_TABLE.
 */
export const OSI_TOKENS: readonly string[] = [
  "END",
  "FOR",
  "NEXT",
  "DATA",
  "INPUT",
  "DIM",
  "READ",
  "LET",
  "GOTO",
  "RUN",
  "IF",
  "RESTORE",
  "GOSUB",
  "RETURN",
  "REM",
  "STOP",
  "ON",
  "NULL",
  "WAIT",
  "LOAD",
  "SAVE",
  "DEF",
  "POKE",
  "PRINT",
  "CONT",
  "LIST",
  "CLEAR",
  "NEW",
  "FILES",
  "KILL",
  "TAB(",
  "TO",
  "FN",
  "SPC(",
  "THEN",
  "NOT",
  "STEP",
  "+",
  "-",
  "*",
  "/",
  "^",
  "AND",
  "OR",
  ">",
  "=",
  "<",
  "SGN",
  "INT",
  "ABS",
  "USR",
  "FRE",
  "POS",
  "SQR",
  "RND",
  "LOG",
  "EXP",
  "COS",
  "SIN",
  "TAN",
  "ATN",
  "PEEK",
  "LEN",
  "STR$",
  "VAL",
  "ASC",
  "CHR$",
  "LEFT$",
  "RIGHT$",
  "MID$",
];

const ZP_TXTTAB = 0x79;

/**
 * Walk the tokenized BASIC linked list in 6502 RAM starting at TXTTAB ($0079)
 * and convert it back into canonical ASCII `.BAS` source lines.
 */
export function detokenizeProgramFromRAM(ram: Uint8Array): string {
  let ptr = (ram[ZP_TXTTAB] ?? 0) | ((ram[ZP_TXTTAB + 1] ?? 0) << 8);
  if (ptr < 0x0200 || ptr >= ram.length) {
    return "";
  }

  const lines: string[] = [];
  const maxIterations = 8192;
  let guard = 0;

  while (ptr >= 0x0200 && ptr + 4 < ram.length && guard < maxIterations) {
    guard++;
    const nextPtr = (ram[ptr] ?? 0) | ((ram[ptr + 1] ?? 0) << 8);
    if (nextPtr === 0x0000) {
      break;
    }

    const lineNum = (ram[ptr + 2] ?? 0) | ((ram[ptr + 3] ?? 0) << 8);
    let cursor = ptr + 4;
    let text = "";
    let inQuotes = false;

    while (cursor < ram.length) {
      const b = ram[cursor++] ?? 0;
      if (b === 0x00) {
        break;
      }
      if (b === 0x22) {
        inQuotes = !inQuotes;
        text += '"';
      } else if (!inQuotes && b >= 0x80) {
        const token = OSI_TOKENS[b - 0x80];
        text += token ?? "";
      } else {
        text += String.fromCharCode(b & 0x7f);
      }
    }

    lines.push(`${lineNum} ${text}`);
    if (nextPtr <= ptr) {
      break;
    }
    ptr = nextPtr;
  }

  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}
