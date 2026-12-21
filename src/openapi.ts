export const OPENAPI_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "Microsoft BASIC 6502 on Cloudflare Workers API",
    version: "1.4.0",
    description:
      "API HTTP e WebSocket para interação em tempo real com o emulador **MOS 6502** executando **OSI 6502 BASIC Version 1.0 Rev 3.2** (`mist64/msbasic`) em Cloudflare Workers com Durable Objects (`BasicSessionDO` + SQLite) e Flash Memory persistente no Cloudflare D1.\n\n" +
      "- **Sessões por chave:** cada sessão é identificada por uma chave (`/session/{id}/...`); o terminal web (uniterm) gera a chave no navegador de cada visitante.\n" +
      "- **RAM expansível por sessão:** `memoryKb` configurável entre `8` e `54` KB (padrão `32` KB = `31999 BYTES FREE`; máximo `54` KB = `54527 BYTES FREE`).\n" +
      "- **Flash Memory D1 (`256 KB`):** volume fixo de `262.144` bytes por sessão com **TTL renovável de 30 dias** a cada acesso e limpeza diária via Cron (`0 3 * * *`).\n" +
      "- **Quebra de linha:** envie `\\r` (CR, `0x0D`) como Enter (`\\n` é normalizado para `\\r`).\n" +
      "- **Parada inteligente:** a CPU pausa ao ler `IO_INCH` (`0xFF01`) com fila vazia (`waiting_for_input`) ou ao esgotar o orçamento da fatia (`cycle_budget_exceeded` — `500.000` ciclos em rajada; no WebSocket com relógio, os ciclos concedidos pelo tempo real).\n" +
      "- **Relógio em tempo real (WebSocket):** no terminal WS, a CPU executa ritmada pelo relógio da sessão (`clockHz`, padrão `1.000.000` Hz = 1 MHz, o hardware original; também `500.000`, `2.000.000` ou `0` = Turbo/rajada), em ticks de `100 ms`. O `/exec` HTTP permanece sempre em rajada (máx. `500.000` ciclos por chamada).\n" +
      "- **Caixa alta:** palavras-chave BASIC devem estar em MAIÚSCULAS.",
  },
  servers: [
    {
      url: "https://msbasic.samuellopes.com.br",
      description: "Produção (Domínio customizado)",
    },
    {
      url: "https://basic-m6502-worker.slope.workers.dev",
      description: "Produção (workers.dev)",
    },
    {
      url: "http://localhost:8787",
      description: "Desenvolvimento local (npm run dev)",
    },
  ],
  tags: [
    { name: "Terminal", description: "Documentação (Swagger UI) e redirecionamentos — o terminal web vive no uniterm" },
    { name: "Meta", description: "Metadados e especificação OpenAPI" },
    { name: "Session", description: "Sessões MOS 6502 persistidas em Durable Object" },
    { name: "Flash", description: "Flash Memory fixa de 256 KB por sessão no Cloudflare D1 (.BAS)" },
  ],
  paths: {
    "/": {
      get: {
        tags: ["Terminal"],
        summary: "Redirecionar (302 -> /docs)",
        description:
          "A aplicação é só API + documentação: o terminal web vive no uniterm (https://uniterm.samuellopes.com.br/basic/). A raiz apenas redireciona (`302 Found`) para o Swagger UI em `/docs`.",
        responses: {
          "302": {
            description: "Redireciona para `/docs`",
            headers: {
              Location: {
                description: "Caminho da documentação (Swagger UI)",
                schema: { type: "string", example: "/docs" },
              },
            },
          },
        },
      },
    },
    "/api": {
      get: {
        tags: ["Meta"],
        summary: "Metadados da API",
        description:
          "Retorna o nome do serviço, limites de memória RAM/Flash, TTL em dias e a lista completa de endpoints.",
        responses: {
          "200": {
            description: "Metadados da API",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ApiInfoResponse" },
                example: {
                  name: "Microsoft BASIC 6502 on Cloudflare Workers",
                  memoryOptionsKb: { min: 8, default: 32, max: 54 },
                  flashCapacityBytes: 262144,
                  flashTtlDays: 30,
                  endpoints: [
                    "GET    /              (302 -> /docs)",
                    "POST   /session",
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
                },
              },
            },
          },
        },
      },
    },
    "/docs": {
      get: {
        tags: ["Terminal"],
        summary: "Swagger UI",
        description: "Interface interativa Swagger UI 5 apontando para `/openapi.json`.",
        responses: {
          "200": {
            description: "Página HTML do Swagger UI",
            content: { "text/html": { schema: { type: "string" } } },
          },
        },
      },
    },
    "/openapi.json": {
      get: {
        tags: ["Meta"],
        summary: "Especificação OpenAPI 3.0.3 (JSON)",
        description: "Retorna esta especificação OpenAPI 3.0.3 em JSON com o servidor atual em primeiro lugar.",
        responses: {
          "200": {
            description: "Documento OpenAPI 3.0.3",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
    },
    "/session": {
      post: {
        tags: ["Session"],
        summary: "Criar uma sessão nova (gera o id)",
        description:
          "Cunha o id de uma sessão nova: um slug aleatório de 16 caracteres, único e imprevisível — o mesmo que o antigo `GET /` gerava. A sessão em si nasce no primeiro uso (`/session/{id}/ws`, `/reset` ou `/exec`); este endpoint só gera o id, para o cliente (o terminal no uniterm) ter certeza de que a sessão aberta é dele.",
        responses: {
          "201": {
            description: "Id da sessão criada",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["sessionId"],
                  properties: {
                    sessionId: {
                      type: "string",
                      minLength: 16,
                      maxLength: 16,
                      pattern: "^[a-km-np-z2-9]+$",
                      example: "k8m4p9x2v7q3n5r1",
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/session/{id}/reset": {
      post: {
        tags: ["Session"],
        summary: "Reiniciar máquina 6502 e inicializar o BASIC",
        description:
          "Reinicia RAM (`8`–`54` KB, padrão `32` KB) e CPU, opcionalmente habilita/desabilita a Flash Memory (`flashEnabled`), responde automaticamente `MEMORY SIZE?` e `TERMINAL WIDTH?`, persiste o estado no SQLite do Durable Object e retorna no prompt `OK`.",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ResetRequest" },
              examples: {
                default_32kb: { summary: "Padrão 32 KB", value: { memoryKb: 32 } },
                expanded_54kb: { summary: "Expansão máxima 54 KB", value: { memoryKb: 54 } },
                expanded_54kb_with_flash: {
                  summary: "54 KB + Flash 256 KB habilitada",
                  value: { memoryKb: 54, flashEnabled: true },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Máquina reiniciada no prompt OK",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ExecResponse" },
                example: {
                  sessionId: "k8m4p9x2v7q3n5r1",
                  memoryKb: 54,
                  flashEnabled: true,
                  clockHz: 1000000,
                  output:
                    "\r\nMEMORY SIZE? \r\nTERMINAL WIDTH? \r\n\r\n 54527 BYTES FREE\r\n\r\nOSI 6502 BASIC VERSION 1.0 REV 3.2\r\nCOPYRIGHT 1977 BY MICROSOFT CO.\r\n\r\nOK\r\n",
                  stopReason: "waiting_for_input",
                  cycles: 2158824,
                  pc: "0xff14",
                },
              },
            },
          },
          "400": {
            description: "memoryKb, flashEnabled ou clockHz inválido, ou JSON malformado",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: { error: "memoryKb must be an integer between 8 and 54, got 64" },
              },
            },
          },
          "405": {
            description: "Método HTTP não permitido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: { error: "Method not allowed" },
              },
            },
          },
        },
      },
    },
    "/session/{id}/exec": {
      post: {
        tags: ["Session"],
        summary: "Executar comandos ou programas BASIC",
        description:
          "Enfileira `input` em `IO_INCH` (`0xFF01`) e executa até aguardar entrada (`waiting_for_input`) ou atingir `500.000` ciclos (`cycle_budget_exceeded`). Suporta comandos Flash nativos (`FILES`, `SAVE \"NOME.BAS\"`, `LOAD \"NOME.BAS\"`, `KILL \"NOME.BAS\"`).",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ExecRequest" },
              examples: {
                print_expression: {
                  summary: "Expressão imediata (PRINT 2+2)",
                  value: { input: "PRINT 2+2\r" },
                },
                three_line_program: {
                  summary: "Programa de 3 linhas + RUN",
                  value: { input: '10 FOR I=1 TO 3\r20 PRINT "LINHA";I\r30 NEXT I\rRUN\r' },
                },
                save_and_files: {
                  summary: "Salvar na Flash e listar FILES",
                  value: { input: 'SAVE "DEMO.BAS"\rFILES\r' },
                },
                load_and_run: {
                  summary: "Carregar da Flash e executar",
                  value: { input: 'LOAD "DEMO.BAS"\rRUN\r' },
                },
                infinite_loop_budget: {
                  summary: "Loop infinito (atinge limite de 500k ciclos)",
                  value: { input: "10 GOTO 10\rRUN\r" },
                },
                ctrl_c_break: {
                  summary: "Interromper com Ctrl+C (0x03)",
                  value: { input: "\u0003" },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Resultado da execução",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ExecResponse" },
                examples: {
                  print_expression: {
                    summary: "Saída de PRINT 2+2",
                    value: {
                      sessionId: "k8m4p9x2v7q3n5r1",
                      memoryKb: 32,
                      flashEnabled: false,
                      clockHz: 1000000,
                      output: "PRINT 2+2\r\n 4 \r\n\r\nOK\r\n",
                      stopReason: "waiting_for_input",
                      cycles: 20186,
                      pc: "0xff14",
                    },
                  },
                  three_line_program: {
                    summary: "Saída de programa de 3 linhas",
                    value: {
                      sessionId: "k8m4p9x2v7q3n5r1",
                      memoryKb: 32,
                      flashEnabled: false,
                      clockHz: 1000000,
                      output:
                        '10 FOR I=1 TO 3\r\n20 PRINT "LINHA";I\r\n30 NEXT I\r\nRUN\r\nLINHA 1 \r\nLINHA 2 \r\nLINHA 3 \r\n\r\nOK\r\n',
                      stopReason: "waiting_for_input",
                      cycles: 85584,
                      pc: "0xff14",
                    },
                  },
                },
              },
            },
          },
          "400": {
            description: "JSON inválido ou campo input ausente",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: { error: 'Missing string field "input"' },
              },
            },
          },
          "405": {
            description: "Método HTTP não permitido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: { error: "Method not allowed" },
              },
            },
          },
        },
      },
    },
    "/session/{id}/ws": {
      get: {
        tags: ["Session"],
        summary: "WebSocket em tempo real (Hibernation API)",
        description:
          "Upgrade WebSocket para a sessão `BasicSessionDO`. Em clientes WebSocket reais, envie os cabeçalhos `Upgrade: websocket` e `Connection: Upgrade`.\n\n" +
          "- **Relógio em tempo real:** com `clockHz` finito (padrão `1.000.000` = 1 MHz, o hardware original), a CPU executa ritmada pelo tempo real em ticks de `100 ms`: cada fatia só executa os ciclos que o relógio concedeu, e a saída é transmitida a cada tick. Entradas enviadas durante uma execução são enfileiradas (typed-ahead) e consumidas pelo programa em execução — inclusive `\u0003` (Ctrl+C). Se o cliente desconectar no meio de uma execução, a máquina congela no ponto exato e retoma na próxima entrada. Com `clockHz=0` (Turbo), cada mensagem executa em rajada de até `500.000` ciclos, sem ticks.\n" +
          "- **Envio (Client -> Server):** texto bruto (`PRINT 2+2\\r`, `\\u0003`) ou controle JSON `{\"type\":\"reset\",\"memoryKb\":54,\"flashEnabled\":true,\"clockHz\":1000000}`.\n" +
          "- **Recebimento (Server -> Client):** frames JSON conforme os schemas `WsReadyFrame` (boas-vindas ao conectar/reconectar em sessão já inicializada), `WsOutputFrame` (saída de uma fatia de execução) e `WsErrorFrame` (erro de validação do controle JSON).\n" +
          "- *Nota:* ao testar via `GET` HTTP comum no Swagger UI (sem upgrade WebSocket), o endpoint retorna `426 Upgrade Required`.",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          {
            name: "memoryKb",
            in: "query",
            required: false,
            description: "Tamanho inicial da RAM em KB (8..54, padrão 32)",
            schema: { type: "integer", minimum: 8, maximum: 54, default: 32 },
          },
          {
            name: "flash",
            in: "query",
            required: false,
            description: "Habilita (`1`/`true`) ou desabilita (`0`/`false`) Flash 256 KB no boot inicial",
            schema: { type: "string", enum: ["1", "true", "0", "false"] },
          },
          {
            name: "clockHz",
            in: "query",
            required: false,
            description: "Relógio da máquina em Hz (0 = Turbo/rajada; padrão 1000000 = 1 MHz). Aplicado no boot inicial e ao reconectar em sessão já inicializada",
            schema: { type: "integer", minimum: 0, maximum: 4000000, default: 1000000 },
          },
        ],
        responses: {
          "101": { description: "Switching Protocols — WebSocket conectado" },
          "400": {
            description: "Parâmetro memoryKb ou clockHz inválido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "426": {
            description: "Upgrade Required (chamada HTTP sem `Upgrade: websocket`)",
            content: {
              "text/plain": {
                schema: { type: "string" },
                example: "Expected WebSocket upgrade",
              },
            },
          },
          "405": {
            description: "Método HTTP não permitido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/session/{id}/flash/enable": {
      post: {
        tags: ["Flash"],
        summary: "Anexar Flash Memory fixa de 256 KB à sessão",
        description: "Habilita o volume Flash de `262.144` bytes no Cloudflare D1 (TTL renovável de 30 dias) sem resetar a RAM.",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        responses: {
          "200": {
            description: "Volume Flash habilitado",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FlashVolumeInfo" },
                example: {
                  sessionId: "k8m4p9x2v7q3n5r1",
                  enabled: true,
                  capacityBytes: 262144,
                  usedBytes: 0,
                  freeBytes: 262144,
                  expiresAt: "2027-01-19T00:00:00.000Z",
                  files: [],
                },
              },
            },
          },
          "405": {
            description: "Método HTTP não permitido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/session/{id}/flash": {
      get: {
        tags: ["Flash"],
        summary: "Consultar volume Flash (256 KB) e lista de arquivos .BAS",
        description: "Retorna metadados do volume, espaço usado/livre, data de expiração (TTL 30 dias) e lista de arquivos `.BAS`.",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        responses: {
          "200": {
            description: "Metadados do volume Flash",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FlashVolumeInfo" },
                example: {
                  sessionId: "k8m4p9x2v7q3n5r1",
                  enabled: true,
                  capacityBytes: 262144,
                  usedBytes: 45,
                  freeBytes: 262099,
                  expiresAt: "2027-01-19T00:00:00.000Z",
                  files: [
                    {
                      filename: "DEMO.BAS",
                      sizeBytes: 45,
                      updatedAt: "2026-12-20T00:00:00.000Z",
                    },
                  ],
                },
              },
            },
          },
          "405": {
            description: "Método HTTP não permitido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/session/{id}/flash/files": {
      get: {
        tags: ["Flash"],
        summary: "Listar arquivos .BAS da Flash",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        responses: {
          "200": {
            description: "Lista de arquivos .BAS",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FlashVolumeInfo" },
              },
            },
          },
          "405": {
            description: "Método HTTP não permitido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/session/{id}/flash/files/{filename}": {
      get: {
        tags: ["Flash"],
        summary: "Ler ou baixar (?download=1) arquivo .BAS",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          { $ref: "#/components/parameters/Filename" },
          {
            name: "download",
            in: "query",
            required: false,
            description: "Quando `1`, retorna `text/plain` com `Content-Disposition: attachment`",
            schema: { type: "string", enum: ["1"] },
          },
        ],
        responses: {
          "200": {
            description: "Conteúdo .BAS",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FlashFile" },
                example: {
                  filename: "DEMO.BAS",
                  content: '10 PRINT "OLA"\n20 END\n',
                  sizeBytes: 22,
                  updatedAt: "2026-12-20T00:00:00.000Z",
                },
              },
              "text/plain": {
                schema: { type: "string" },
                example: '10 PRINT "OLA"\n20 END\n',
              },
            },
          },
          "400": {
            description: "Nome de arquivo inválido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: {
                  error: "Filename must match [A-Z0-9_-]{1,16}.BAS",
                  code: "INVALID_FILENAME",
                },
              },
            },
          },
          "404": {
            description: "Arquivo não encontrado",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: { error: "File not found" },
              },
            },
          },
        },
      },
      put: {
        tags: ["Flash"],
        summary: "Criar, enviar ou editar arquivo .BAS (limite 256 KB)",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          { $ref: "#/components/parameters/Filename" },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["content"],
                properties: {
                  content: { type: "string", example: '10 PRINT "OLA"\n20 END\n' },
                },
              },
            },
            "text/plain": {
              schema: { type: "string", example: '10 PRINT "OLA"\n20 END\n' },
            },
          },
        },
        responses: {
          "200": {
            description: "Arquivo salvo",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FlashFileMeta" },
              },
            },
          },
          "400": {
            description: "Nome de arquivo ou JSON inválido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "409": {
            description: "Flash não habilitada para a sessão",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: {
                  error: "Flash memory is not enabled for this session",
                  code: "FLASH_NOT_ENABLED",
                },
              },
            },
          },
          "413": {
            description: "Limite de 256 KB excedido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: {
                  error: "Flash memory quota exceeded",
                  code: "FLASH_FULL",
                },
              },
            },
          },
        },
      },
      delete: {
        tags: ["Flash"],
        summary: "Excluir arquivo .BAS da Flash",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          { $ref: "#/components/parameters/Filename" },
        ],
        responses: {
          "200": {
            description: "Arquivo removido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FlashDeleteResponse" },
                example: { deleted: true, filename: "DEMO.BAS" },
              },
            },
          },
          "400": {
            description: "Nome de arquivo inválido",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: {
                  error: "Filename must match [A-Z0-9_-]{1,16}.BAS",
                  code: "INVALID_FILENAME",
                },
              },
            },
          },
          "404": {
            description: "Arquivo não encontrado",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                example: { error: "File not found" },
              },
            },
          },
        },
      },
    },
  },
  components: {
    parameters: {
      SessionId: {
        name: "id",
        in: "path",
        required: true,
        description: "Slug único da sessão BASIC (gerado em `GET /`)",
        schema: { type: "string", minLength: 1, example: "k8m4p9x2v7q3n5r1" },
      },
      Filename: {
        name: "filename",
        in: "path",
        required: true,
        description: "Nome do arquivo `.BAS` (`.BAS` é adicionado automaticamente se omitido)",
        schema: { type: "string", example: "DEMO.BAS" },
      },
    },
    schemas: {
      StopReason: {
        type: "string",
        enum: ["waiting_for_input", "cycle_budget_exceeded"],
      },
      ResetRequest: {
        type: "object",
        properties: {
          memoryKb: {
            type: "integer",
            minimum: 8,
            maximum: 54,
            default: 32,
            example: 54,
          },
          flashEnabled: {
            type: "boolean",
            example: true,
          },
          clockHz: {
            type: "integer",
            minimum: 0,
            maximum: 4000000,
            default: 1000000,
            example: 1000000,
            description:
              "Relógio da máquina em Hz para o terminal WebSocket (0 = ilimitado/Turbo). O /exec HTTP sempre executa em rajada.",
          },
        },
      },
      ExecRequest: {
        type: "object",
        required: ["input"],
        properties: {
          input: {
            type: "string",
            example: "PRINT 2+2\r",
            description:
              "Texto enviado ao terminal. Use `\\r` como Enter (`\\n` é normalizado para `\\r`), `\u0003` para Ctrl+C (Break) e palavras-chave BASIC em MAIÚSCULAS. Aceita várias linhas e comandos concatenados (ex.: programa numerado seguido de `RUN\\r`).",
          },
        },
      },
      ExecResponse: {
        type: "object",
        required: [
          "sessionId",
          "memoryKb",
          "flashEnabled",
          "clockHz",
          "output",
          "stopReason",
          "cycles",
          "pc",
        ],
        properties: {
          sessionId: { type: "string", example: "k8m4p9x2v7q3n5r1" },
          memoryKb: { type: "integer", minimum: 8, maximum: 54, example: 32 },
          flashEnabled: { type: "boolean", example: false },
          clockHz: { type: "integer", example: 1000000 },
          output: { type: "string", example: "PRINT 2+2\r\n 4 \r\n\r\nOK\r\n" },
          stopReason: { $ref: "#/components/schemas/StopReason" },
          cycles: { type: "integer", minimum: 0, example: 20186 },
          pc: { type: "string", example: "0xff14" },
        },
      },
      ApiInfoResponse: {
        type: "object",
        required: [
          "name",
          "memoryOptionsKb",
          "flashCapacityBytes",
          "flashTtlDays",
          "endpoints",
        ],
        properties: {
          name: { type: "string" },
          memoryOptionsKb: {
            type: "object",
            properties: {
              min: { type: "integer", example: 8 },
              default: { type: "integer", example: 32 },
              max: { type: "integer", example: 54 },
            },
          },
          flashCapacityBytes: { type: "integer", example: 262144 },
          flashTtlDays: { type: "integer", example: 30 },
          endpoints: { type: "array", items: { type: "string" } },
        },
      },
      FlashFileMeta: {
        type: "object",
        required: ["filename", "sizeBytes", "updatedAt"],
        properties: {
          filename: { type: "string", example: "DEMO.BAS" },
          sizeBytes: { type: "integer", example: 22 },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      FlashFile: {
        allOf: [
          { $ref: "#/components/schemas/FlashFileMeta" },
          {
            type: "object",
            required: ["content"],
            properties: {
              content: { type: "string", example: '10 PRINT "OLA"\n20 END\n' },
            },
          },
        ],
      },
      FlashVolumeInfo: {
        type: "object",
        required: [
          "sessionId",
          "enabled",
          "capacityBytes",
          "usedBytes",
          "freeBytes",
          "expiresAt",
          "files",
        ],
        properties: {
          sessionId: { type: "string", example: "k8m4p9x2v7q3n5r1" },
          enabled: { type: "boolean", example: true },
          capacityBytes: { type: "integer", example: 262144 },
          usedBytes: { type: "integer", example: 22 },
          freeBytes: { type: "integer", example: 262122 },
          expiresAt: { type: "string", nullable: true, format: "date-time" },
          files: {
            type: "array",
            items: { $ref: "#/components/schemas/FlashFileMeta" },
          },
        },
      },
      FlashDeleteResponse: {
        type: "object",
        required: ["deleted", "filename"],
        properties: {
          deleted: { type: "boolean", example: true },
          filename: { type: "string", example: "DEMO.BAS" },
        },
      },
      ErrorResponse: {
        type: "object",
        required: ["error"],
        properties: {
          error: { type: "string" },
          code: { type: "string" },
        },
      },
      WsReadyFrame: {
        type: "object",
        description:
          "Frame enviado ao conectar/reconectar o WebSocket em uma sessão já inicializada.",
        required: ["type", "sessionId", "memoryKb", "flashEnabled", "clockHz", "pc"],
        properties: {
          type: { type: "string", enum: ["ready"], example: "ready" },
          sessionId: { type: "string", example: "k8m4p9x2v7q3n5r1" },
          memoryKb: { type: "integer", example: 32 },
          flashEnabled: { type: "boolean", example: false },
          clockHz: { type: "integer", example: 1000000 },
          pc: { type: "string", example: "0xff14" },
        },
      },
      WsOutputFrame: {
        description:
          "Frame de saída de uma fatia de execução (a de abertura inclui a saída do boot). É o `ExecResponse` acrescido de `type: \"output\"`.",
        allOf: [
          { $ref: "#/components/schemas/ExecResponse" },
          {
            type: "object",
            required: ["type"],
            properties: {
              type: { type: "string", enum: ["output"], example: "output" },
            },
          },
        ],
      },
      WsErrorFrame: {
        type: "object",
        description:
          "Frame de erro de validação de uma mensagem de controle JSON (ex.: `memoryKb` fora da faixa no reset).",
        required: ["type", "error"],
        properties: {
          type: { type: "string", enum: ["error"], example: "error" },
          error: { type: "string", example: "memoryKb must be an integer between 8 and 54" },
        },
      },
    },
  },
} as const;

export const SWAGGER_UI_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BASIC 6502 API — Swagger UI</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.36.0/swagger-ui.css" />
  <style>
    body { margin: 0; background: #fafafa; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.36.0/swagger-ui-bundle.js"></script>
  <script src="https://unpkg.com/swagger-ui-dist@5.36.0/swagger-ui-standalone-preset.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: "/openapi.json",
      dom_id: "#swagger-ui",
      deepLinking: true,
      docExpansion: "list",
      presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
      layout: "StandaloneLayout"
    });
  </script>
</body>
</html>
`;
