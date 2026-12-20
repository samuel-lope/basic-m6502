import { describe, expect, it } from "vitest";
import { OPENAPI_SPEC } from "../src/openapi";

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
