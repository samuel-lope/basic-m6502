export const OPENAPI_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "Microsoft BASIC 6502 on Cloudflare Workers API",
    version: "1.0.0",
    description:
      "API HTTP e WebSocket para interação em tempo real com o emulador MOS 6502 executando OSI 6502 BASIC Version 1.0 Rev 3.2 (mist64/msbasic) em Cloudflare Workers com Durable Objects (SQLite).\n\n" +
      "- **Quebra de linha:** envie `\\r` (CR, `0x0D`) como Enter (`\\n` é normalizado para `\\r`).\n" +
      "- **Parada inteligente:** a CPU pausa ao ler `IO_INCH` (`0xFF01`) com fila vazia (`waiting_for_input`) ou ao atingir `500.000` ciclos (`cycle_budget_exceeded`).\n" +
      "- **Sessões por slug:** `GET /` gera um slug único (`/{slug}`) para isolar sessão e Flash Memory.\n" +
      "- **TTL renovável de 30 dias:** arquivos `.BAS` no D1 expiram em 30 dias sem acesso (renovados a cada visita/uso).\n" +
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
    { name: "Terminal", description: "Terminal web CRT interativo e Swagger UI" },
    { name: "Meta", description: "Metadados e especificação OpenAPI" },
    { name: "Session", description: "Sessões MOS 6502 persistidas em Durable Object" },
    { name: "Flash", description: "Flash Memory fixa de 256 KB por sessão no Cloudflare D1 (.BAS)" },
  ],
  paths: {
    "/": {
      get: {
        tags: ["Terminal"],
        summary: "Gerar slug único de sessão e redirecionar (302 -> /{slug})",
        responses: { "302": { description: "Redireciona para /{slug}" } },
      },
    },
    "/{slug}": {
      get: {
        tags: ["Terminal"],
        summary: "Terminal Web CRT Interativo da sessão (renova TTL de 30 dias)",
        parameters: [
          {
            name: "slug",
            in: "path",
            required: true,
            schema: { type: "string", example: "k8m4p9x2v7q3n5r1" },
          },
        ],
        responses: {
          "200": {
            description: "Página HTML do terminal web",
            content: { "text/html": { schema: { type: "string" } } },
          },
        },
      },
    },
    "/api": {
      get: {
        tags: ["Meta"],
        summary: "Metadados da API",
        description: "Retorna o nome do serviço e a lista de endpoints disponíveis.",
        responses: {
          "200": {
            description: "Lista de endpoints",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ApiInfoResponse" },
                example: {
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
        description: "Retorna esta especificação OpenAPI 3.0.3 em JSON.",
        responses: {
          "200": {
            description: "Documento OpenAPI 3.0.3",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
    },
    "/session/{id}/reset": {
      post: {
        tags: ["Session"],
        summary: "Reiniciar máquina 6502 e inicializar o BASIC",
        description:
          "Reinicia RAM (`8`–`54` KB, padrão `32` KB) e CPU, responde automaticamente `MEMORY SIZE?` e `TERMINAL WIDTH?`, persiste o estado no SQLite do Durable Object e retorna no prompt `OK`.",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ResetRequest" },
              examples: {
                default_32kb: { summary: "Padrão 32 KB", value: { memoryKb: 32 } },
                expanded_54kb: { summary: "Expansão máxima 54 KB", value: { memoryKb: 54 } },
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
                  sessionId: "demo",
                  memoryKb: 54,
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
            description: "memoryKb inválido (fora de 8..54)",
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
          "Enfileira `input` em `IO_INCH` (`0xFF01`) e executa até aguardar entrada (`waiting_for_input`) ou atingir `500.000` ciclos (`cycle_budget_exceeded`).",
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
                list_program: {
                  summary: "Listar programa na memória",
                  value: { input: "LIST\r" },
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
                      sessionId: "demo",
                      output: "PRINT 2+2\r\n 4 \r\n\r\nOK\r\n",
                      stopReason: "waiting_for_input",
                      cycles: 20186,
                      pc: "0xd014",
                    },
                  },
                  three_line_program: {
                    summary: "Saída de programa de 3 linhas",
                    value: {
                      sessionId: "demo",
                      output:
                        '10 FOR I=1 TO 3\r\n20 PRINT "LINHA";I\r\n30 NEXT I\r\nRUN\r\nLINHA 1 \r\nLINHA 2 \r\nLINHA 3 \r\n\r\nOK\r\n',
                      stopReason: "waiting_for_input",
                      cycles: 85584,
                      pc: "0xd014",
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
          "Upgrade WebSocket para a sessão `BasicSessionDO`. Envie texto bruto (ex.: `PRINT 2+2\\r`, `\\u0003`) ou `{\"type\":\"reset\",\"memoryKb\":54}`. Recebe frames JSON `{\"type\":\"ready\",...}` ou `{\"type\":\"output\",...}`.",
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
            name: "Upgrade",
            in: "header",
            required: true,
            schema: { type: "string", enum: ["websocket"] },
          },
        ],
        responses: {
          "101": { description: "Switching Protocols — WebSocket conectado" },
          "426": {
            description: "Upgrade Required",
            content: {
              "text/plain": {
                schema: { type: "string" },
                example: "Expected WebSocket upgrade",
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
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        responses: { "200": { description: "Volume Flash habilitado" } },
      },
    },
    "/session/{id}/flash": {
      get: {
        tags: ["Flash"],
        summary: "Consultar volume Flash (256 KB) e lista de arquivos .BAS",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        responses: { "200": { description: "Metadados do volume Flash" } },
      },
    },
    "/session/{id}/flash/files": {
      get: {
        tags: ["Flash"],
        summary: "Listar arquivos .BAS da Flash",
        parameters: [{ $ref: "#/components/parameters/SessionId" }],
        responses: { "200": { description: "Lista de arquivos .BAS" } },
      },
    },
    "/session/{id}/flash/files/{filename}": {
      get: {
        tags: ["Flash"],
        summary: "Ler ou baixar (?download=1) arquivo .BAS",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          { name: "filename", in: "path", required: true, schema: { type: "string", example: "DEMO.BAS" } },
          { name: "download", in: "query", required: false, schema: { type: "string", enum: ["1"] } },
        ],
        responses: { "200": { description: "Conteúdo .BAS" }, "404": { description: "Arquivo não encontrado" } },
      },
      put: {
        tags: ["Flash"],
        summary: "Criar, enviar ou editar arquivo .BAS (limite 256 KB)",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          { name: "filename", in: "path", required: true, schema: { type: "string", example: "DEMO.BAS" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["content"],
                properties: { content: { type: "string", example: '10 PRINT "OLA"\n20 END\n' } },
              },
            },
            "text/plain": { schema: { type: "string", example: '10 PRINT "OLA"\n20 END\n' } },
          },
        },
        responses: {
          "200": { description: "Arquivo salvo" },
          "409": { description: "Flash não habilitada" },
          "413": { description: "Limite de 256 KB excedido" },
        },
      },
      delete: {
        tags: ["Flash"],
        summary: "Excluir arquivo .BAS da Flash",
        parameters: [
          { $ref: "#/components/parameters/SessionId" },
          { name: "filename", in: "path", required: true, schema: { type: "string", example: "DEMO.BAS" } },
        ],
        responses: { "200": { description: "Arquivo removido" }, "404": { description: "Arquivo não encontrado" } },
      },
    },
  },
  components: {
    parameters: {
      SessionId: {
        name: "id",
        in: "path",
        required: true,
        description: "Identificador único da sessão BASIC",
        schema: { type: "string", minLength: 1, example: "demo" },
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
        },
      },
      ExecRequest: {
        type: "object",
        required: ["input"],
        properties: {
          input: { type: "string", example: "PRINT 2+2\r" },
        },
      },
      ExecResponse: {
        type: "object",
        required: ["sessionId", "memoryKb", "output", "stopReason", "cycles", "pc"],
        properties: {
          sessionId: { type: "string", example: "demo" },
          memoryKb: { type: "integer", minimum: 8, maximum: 54, example: 32 },
          output: { type: "string", example: "PRINT 2+2\r\n 4 \r\n\r\nOK\r\n" },
          stopReason: { $ref: "#/components/schemas/StopReason" },
          cycles: { type: "integer", minimum: 0, example: 20186 },
          pc: { type: "string", example: "0xff14" },
        },
      },
      ApiInfoResponse: {
        type: "object",
        required: ["name", "endpoints"],
        properties: {
          name: { type: "string" },
          endpoints: { type: "array", items: { type: "string" } },
        },
      },
      ErrorResponse: {
        type: "object",
        required: ["error"],
        properties: { error: { type: "string" } },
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
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; background: #fafafa; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: "/openapi.json",
      dom_id: "#swagger-ui",
      deepLinking: true,
      presets: [SwaggerUIBundle.presets.apis]
    });
  </script>
</body>
</html>
`;
