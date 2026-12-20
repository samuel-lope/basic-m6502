import { describe, expect, it } from "vitest";
import { OPENAPI_SPEC, SWAGGER_UI_HTML } from "../src/openapi";

describe("OpenAPI 3.0.3 Specification Consistency", () => {
  it("documents all 12 Worker paths", () => {
    const paths = Object.keys(OPENAPI_SPEC.paths);
    expect(paths).toEqual(
      expect.arrayContaining([
        "/",
        "/{slug}",
        "/api",
        "/docs",
        "/openapi.json",
        "/session/{id}/reset",
        "/session/{id}/exec",
        "/session/{id}/ws",
        "/session/{id}/flash/enable",
        "/session/{id}/flash",
        "/session/{id}/flash/files",
        "/session/{id}/flash/files/{filename}",
      ])
    );
    expect(paths).toHaveLength(12);
  });

  it("includes memoryKb, flashEnabled, and expiresAt in schemas", () => {
    expect(OPENAPI_SPEC.components.schemas.ExecResponse.required).toEqual(
      expect.arrayContaining(["memoryKb", "flashEnabled"])
    );
    expect(OPENAPI_SPEC.components.schemas.FlashVolumeInfo.required).toContain(
      "expiresAt"
    );
  });

  it("does not require browser-forbidden Upgrade header on GET /session/{id}/ws", () => {
    const wsParams = OPENAPI_SPEC.paths["/session/{id}/ws"].get.parameters;
    const hasUpgradeHeader = wsParams.some((p) => {
      const param = p as { in?: string; name?: string };
      return param.in === "header" && param.name?.toLowerCase() === "upgrade";
    });
    expect(hasUpgradeHeader).toBe(false);
  });
});

describe("OpenAPI spec — clock and precision pass (1.2.0)", () => {
  // The spec object is deeply `as const`; index loosely for assertions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const spec = OPENAPI_SPEC as any;

  it("is version 1.2.0 and documents the real-time clock", () => {
    expect(spec.info.version).toBe("1.2.0");
    expect(spec.info.description).toContain("Relógio em tempo real");
    expect(spec.info.description).toContain("clockHz");
  });

  it("documents clockHz on the WebSocket endpoint (query + semantics)", () => {
    const ws = spec.paths["/session/{id}/ws"].get;
    const names = ws.parameters.map((p: { name?: string }) => p.name);
    expect(names).toContain("clockHz");
    expect(ws.description).toContain("typed-ahead");
    expect(ws.description).toContain("WsOutputFrame");
    const flash = ws.parameters.find((p: { name?: string }) => p.name === "flash");
    expect(flash.schema.enum).toEqual(["1", "true", "0", "false"]);
    expect(ws.responses["400"].description).toContain("clockHz");
  });

  it("includes clockHz in every ExecResponse example", () => {
    const resetExample =
      spec.paths["/session/{id}/reset"].post.responses["200"].content[
        "application/json"
      ].example;
    expect(resetExample.clockHz).toBe(1000000);
    const execExamples =
      spec.paths["/session/{id}/exec"].post.responses["200"].content[
        "application/json"
      ].examples;
    for (const ex of Object.values(execExamples)) {
      expect((ex as { value: { clockHz?: number } }).value.clockHz).toBe(1000000);
    }
  });

  it("defines the WebSocket frame schemas", () => {
    const schemas = spec.components.schemas;
    expect(schemas.WsReadyFrame.required).toContain("clockHz");
    expect(schemas.WsOutputFrame.allOf[0].$ref).toBe(
      "#/components/schemas/ExecResponse"
    );
    expect(schemas.WsErrorFrame.properties.type.enum).toEqual(["error"]);
  });

  it("constrains the slug parameter with pattern and length", () => {
    const slug = spec.paths["/{slug}"].get.parameters[0];
    expect(slug.schema.pattern).toBe("^[a-zA-Z0-9_-]+$");
    expect(slug.schema.minLength).toBe(4);
    expect(slug.schema.maxLength).toBe(64);
  });

  it("documents the DELETE file 400 and the exec input conventions", () => {
    const del =
      spec.paths["/session/{id}/flash/files/{filename}"].delete.responses;
    expect(del["400"].content["application/json"].example.code).toBe(
      "INVALID_FILENAME"
    );
    expect(
      spec.components.schemas.ExecRequest.properties.input.description
    ).toContain("Ctrl+C");
  });

  it("pins the Swagger UI version and uses the standalone layout", () => {
    expect(SWAGGER_UI_HTML).toContain("swagger-ui-dist@5.36.0/swagger-ui.css");
    expect(SWAGGER_UI_HTML).toContain("swagger-ui-standalone-preset.js");
    expect(SWAGGER_UI_HTML).toContain('layout: "StandaloneLayout"');
    expect(SWAGGER_UI_HTML).not.toContain("swagger-ui-dist@5/");
  });
});
