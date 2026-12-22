import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchJson, HttpRequestError } from "../lib/http/fetch-json";

function stubResponse(body: string, status: number, contentType = "application/json") {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status, headers: { "Content-Type": contentType } })));
}

describe("fetchJson", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the parsed body for successful JSON responses", async () => {
    stubResponse("{\"ok\":true}", 200);
    await expect(fetchJson("/x", undefined, "fallback")).resolves.toEqual({ ok: true });
  });

  it("uses the server error message for failed JSON responses", async () => {
    stubResponse("{\"error\":\"请先登录。\"}", 401);
    await expect(fetchJson("/x", undefined, "fallback")).rejects.toMatchObject({ message: "请先登录。", status: 401 });
  });

  it("never leaks a JSON parser error for gateway HTML pages", async () => {
    stubResponse("<html>504 Gateway Timeout</html>", 504, "text/html");
    const error = await fetchJson("/x", undefined, "服务暂时不可用。").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpRequestError);
    expect(error).toMatchObject({ message: "服务暂时不可用。", status: 504 });
  });

  it("treats a non-JSON success body as an invalid response", async () => {
    stubResponse("", 200, "text/plain");
    await expect(fetchJson("/x", undefined, "返回内容无效。")).rejects.toMatchObject({ message: "返回内容无效。" });
  });
});
