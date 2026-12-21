# Microsoft BASIC 6502 on Cloudflare Workers

Emulador completo do microprocessador **MOS 6502** em TypeScript estrito rodando **Microsoft BASIC 1.0 Rev 3.2 (6502)** compilado a partir do assembly original (`mist64/msbasic`, perfil serial `osi`) dentro de um **Cloudflare Worker** com **Durable Objects (SQLite)** e **WebSocket Hibernation**. Esta aplicação é só API + documentação — o terminal web vive no [uniterm](https://uniterm.samuellopes.com.br/basic/).

- **Terminal:** https://uniterm.samuellopes.com.br/basic/
- **Swagger UI:** https://msbasic.samuellopes.com.br/docs
- **OpenAPI 3.0.3 (YAML/JSON):** [docs/openapi.yaml](docs/openapi.yaml) | `/openapi.json`
- **Referência completa dos comandos BASIC:** [docs/BASIC_COMMANDS.md](docs/BASIC_COMMANDS.md)

---

## Arquitetura

```mermaid
flowchart LR
    C["Cliente (Browser WS / curl HTTP)"] --> W["Cloudflare Worker (src/index.ts)"]
    W -->|"getByName(sessionId)"| DO["BasicSessionDO (Durable Object + SQLite)"]
    DO --> CPU["CPU6502 (src/cpu6502.ts)"]
    CPU <--> BUS["Bus 64 KB (src/bus.ts)"]
    BUS --> RAM["RAM 32 KB (0x0000-0x7FFF)"]
    BUS --> MMIO["MMIO (0xD000-0xD00F)"]
    BUS --> ROM["ROM BASIC 32 KB (src/rom.ts)"]
```

---

## Mapa de Memória (64 KB)

| Faixa | Tamanho | Tipo | Descrição |
| --- | --- | --- | --- |
| `0x0000`–`0x00FF` | 256 B | RAM (RW) | Zero Page (variáveis internas e ponteiros do BASIC) |
| `0x0100`–`0x01FF` | 256 B | RAM (RW) | Hardware Stack do 6502 (`$0100`–`$01FF`) |
| `0x0200`–`0xD7FF` | até 53,5 KB | RAM (RW) | RAM configurável por sessão (`8`–`54 KB`; padrão `32 KB` até `$7FFF`, máx. `54 KB` até `$D7FF`) |
| `0xD800`–`0xFEFF` | ~9,75 KB | ROM (RO) | Código-objeto e tabelas do Microsoft BASIC 6502 (`msbasic`) |
| `0xFF00`–`0xFF0F` | 16 B | MMIO | Registradores de I/O mapeados em memória (`OUTCH`, `INCH`, `STATUS`) |
| `0xFF10`–`0xFFEA` | 219 B | ROM (RO) | Stubs de BIOS (`CHROUT`, `CHRIN`, `ISCNTC_BIOS`, `RESET_HANDLER`) |
| `0xFFEB`–`0xFFF9` | 15 B | ROM (RO) | Tabela de saltos `MONVEC` esperada pelo perfil `osi` |
| `0xFFFA`–`0xFFFF` | 6 B | ROM (RO) | Vetores de hardware (`NMI`, `RESET`, `IRQ`) |

### Registradores MMIO (`0xFF00`–`0xFF0F`)

| Endereço | Decimal | Nome | Acesso | Comportamento |
| --- | --- | --- | --- | --- |
| `0xFF00` | `65280` | `IO_OUTCH` | Write | Envia byte ASCII (7-bit) para `outputBuffer` |
| `0xFF01` | `65281` | `IO_INCH` | Read | Consome próximo byte da `inputQueue`; se vazia, ativa `waitingForInput = true` |
| `0xFF02` | `65282` | `IO_STATUS` | Read | Bit 0 (`0x01`): há entrada na fila; Bit 1 (`0x02`): `Ctrl+C` / Break pendente |
| `0xFF03` | `65283` | `IO_FLASH_CMD` | Write | Dispara operação Flash no D1 (`1=FILES`, `2=SAVE`, `3=LOAD`, `4=KILL`) |
| `0xFF04` | `65284` | `IO_FLASH_STATUS` | Read | Código de status da última operação Flash (`0=OK`, `1=NO_FLASH`, `2=NOT_FOUND`, `3=FULL`) |
| `0xFF05` | `65285` | `IO_FLASH_NAME` | Write | Stream de bytes do nome do arquivo `.BAS` terminado em `0x00` |

---

## FASE 1 — Toolchain e Montagem da ROM

### Por que o `m6502.asm` original não compila direto no `ca65`?
O arquivo `m6502.asm` original da Microsoft (`microsoft/BASIC-M6502`) foi escrito em sintaxe **DEC PDP-10 MACRO-10** (`IFE`/`IFN`, `RADIX`, `EXP`, literais octais `^O`, macros PDP-10 e flags `REALIO`), incompatível com montadores 6502 modernos.

Este projeto utiliza o port fiel [`mist64/msbasic`](https://github.com/mist64/msbasic) (em `vendor/msbasic`, ignorado no Git) compilado com o perfil serial **`-D osi`**, combinado aos stubs e layout em `asm/`:

- `asm/basic.cfg` — Script de linker `ld65` definindo os segmentos `ZP`, `RAM`, `ROM`, `IO_HOLE`, `BIOS`, `MONVEC` e `HWVEC`.
- `asm/cf_basic.s` — Unidade wrapper que inclui `msbasic.s` e `io_stubs.s`.
- `asm/io_stubs.s` — Implementa `CHROUT`, `CHRIN`, `ISCNTC_BIOS`, `RESET_HANDLER` e os vetores em `$FFEB`–`$FFFF`.
- `scripts/build-rom.sh` — Monta com `ca65`/`ld65`, gera `build/basic.bin` (exatos `10.240` bytes em `$D800`–`$FFFF`) e executa `scripts/embed-rom.ts`.
- `scripts/embed-rom.ts` — Codifica `build/basic.bin` em Base64 dentro de `src/rom.ts` (decodificado via `atob()`, sem dependências Node.js).

Pré-requisito para reconstruir a ROM (`cc65`):
```bash
brew install cc65
git clone --depth 1 https://github.com/mist64/msbasic.git vendor/msbasic
npm run build:rom
```

---

## FASE 2 — Emulador MOS 6502 (`src/cpu6502.ts` e `src/bus.ts`)

- **151 opcodes oficiais / 56 instruções** + **13 modos de endereçamento** (`IMP`, `ACC`, `IMM`, `ZP`, `ZPX`, `ZPY`, `ABS`, `ABSX`, `ABSY`, `IND`, `INDX`, `INDY`, `REL`).
- **Bug histórico `JMP ($xxFF)`** reproduzido fielmente (wrap-around dentro da mesma página).
- **Aritmética binária e BCD (Decimal Mode)** completa em `ADC`/`SBC` com flags `N`, `V`, `U`, `B`, `D`, `I`, `Z`, `C`.
- **Parada inteligente (`waitingForInput`):** quando a CPU tenta ler `IO_INCH` (`0xD001`) com a fila de entrada vazia, `CPU6502.step()` faz rollback de `PC` e registradores e retorna `0` ciclos, pausando a execução imediatamente até a próxima entrada do usuário.
- **Persistência:** `serializeState()` / `deserializeState()` + snapshot completo dos 32 KB de RAM.

---

## FASE 3 — Cloudflare Worker + Durable Object (`src/index.ts`, `wrangler.toml`)

- **Persistência por sessão:** cada `:id` mapeia para um Durable Object `BasicSessionDO` com SQLite (`session_state`) armazenando o estado da CPU e os 32 KB de RAM.
- **Orçamento de ciclos:** `MAX_CYCLES_PER_REQUEST = 500_000` (e `2_000_000` no cold boot para o auto-teste de 32 KB de RAM do BASIC), evitando exceder o limite de CPU do Worker em loops infinitos (ex.: `10 GOTO 10`).

### Endpoints

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/` | Redireciona (`302`) para `/docs` — o terminal vive no uniterm |
| `POST` | `/session` | Cria uma sessão nova e devolve o `sessionId` (slug de 16 caracteres) |
| `GET` | `/api` | Metadados JSON e lista de endpoints |
| `GET` | `/docs` | Documentação interativa Swagger UI |
| `GET` | `/openapi.json` | Especificação OpenAPI 3.0.3 em JSON |
| `POST` | `/session/:id/reset` | Reinicia CPU/RAM (aceita `{"memoryKb": 8..54, "flashEnabled": true}`), responde aos prompts iniciais e retorna no prompt `OK` |
| `POST` | `/session/:id/exec` | Recebe `{"input":"..."}` (com `\r` como Enter), executa até aguardar entrada ou atingir o limite de ciclos |
| `GET` | `/session/:id/ws` | Upgrade WebSocket (Hibernation API) para sessão em tempo real (`?memoryKb=54&flash=1`) |
| `POST` | `/session/:id/flash/enable` | Anexa Flash Memory fixa de `256 KB` (`262.144` bytes) no Cloudflare D1 à sessão |
| `GET` | `/session/:id/flash` | Metadados da Flash (`enabled`, `capacityBytes`, `usedBytes`, `freeBytes`, `files`) |
| `GET` | `/session/:id/flash/files` | Lista arquivos `.BAS` gravados na Flash da sessão |
| `GET` | `/session/:id/flash/files/:filename` | Lê ou baixa (`?download=1`) um arquivo `.BAS` |
| `PUT` | `/session/:id/flash/files/:filename` | Cria/edita arquivo `.BAS` (`text/plain` ou `{"content":"..."}`, limite `256 KB`) |
| `DELETE` | `/session/:id/flash/files/:filename` | Exclui arquivo `.BAS` da Flash |

### Exemplos `curl`

```bash
# 1. Inicializar / resetar sessão (padrão 32 KB, ou {"memoryKb":54} para 54527 BYTES FREE)
curl -X POST https://msbasic.samuellopes.com.br/session/demo/reset \
  -H "Content-Type: application/json" \
  -d '{"memoryKb":54}'

# 2. Executar comando imediato
curl -X POST https://msbasic.samuellopes.com.br/session/demo/exec \
  -H "Content-Type: application/json" \
  -d '{"input":"PRINT 2+2\r"}'

# 3. Cadastrar e executar programa de 3 linhas
curl -X POST https://msbasic.samuellopes.com.br/session/demo/exec \
  -H "Content-Type: application/json" \
  -d '{"input":"10 FOR I=1 TO 3\r20 PRINT \"LINHA\";I\r30 NEXT I\rRUN\r"}'
```

---

## Desenvolvimento, Testes e Deploy

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # vitest run (CPU 6502 + integração ROM BASIC)
npm run dev         # wrangler dev em http://localhost:8787
npm run deploy      # wrangler deploy
```

## Estrutura do Repositório

```text
asm/
  basic.cfg           # Mapa de memória ld65
  cf_basic.s          # Wrapper msbasic + io_stubs
  io_stubs.s          # CHROUT, CHRIN, ISCNTC_BIOS, vetores 6502
docs/
  BASIC_COMMANDS.md   # Manual completo dos comandos desta versão do BASIC
scripts/
  build-rom.sh        # Pipeline ca65 -> ld65 -> embed-rom.ts
  embed-rom.ts        # Converte build/basic.bin em src/rom.ts
src/
  bus.ts              # Barramento RAM/ROM/MMIO
  cpu6502.ts          # CPU MOS 6502 (151 opcodes oficiais)
  index.ts            # Worker + BasicSessionDO (HTTP + WebSocket)
  rom.ts              # ROM compilada embutida (32 KB)
  terminal-ui.ts      # Ícone da aplicação (/icon.svg)
tests/
  cpu6502.test.ts     # Testes unitários da CPU, BCD, JMP ($xxFF) e MMIO
  basic.test.ts       # Testes de integração com a ROM real do MS-BASIC
wrangler.toml         # Configuração do Worker e Durable Object SQLite
```
