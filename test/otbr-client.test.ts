import { describe, it, expect } from "vitest";
import { OtbrClient } from "../src/otbr-client.js";

function mockFetch(responses: Record<string, { status: number; body: unknown; contentType?: string }>) {
  return async (url: string, opts?: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    const mock = responses[path];
    if (!mock) {
      return new Response("Not found", { status: 404 });
    }
    const body = mock.contentType === "text/plain"
      ? String(mock.body)
      : JSON.stringify(mock.body);
    return new Response(body, {
      status: mock.status,
      headers: { "Content-Type": mock.contentType || "application/json" },
    });
  };
}

describe("OtbrClient", () => {
  it("getDiagnostics returns empty array when discovery fails", async () => {
    const client = new OtbrClient(
      "http://localhost:8081",
      mockFetch({}) as typeof fetch,
    );
    const result = await client.getDiagnostics();
    expect(result).toEqual([]);
  });

  it("getNodeState returns unquoted text", async () => {
    const client = new OtbrClient(
      "http://localhost:8081",
      mockFetch({ "/node/state": { status: 200, body: '"leader"', contentType: "text/plain" } }) as typeof fetch,
    );
    expect(await client.getNodeState()).toBe("leader");
  });

  it("getNetworkName returns unquoted text", async () => {
    const client = new OtbrClient(
      "http://localhost:8081",
      mockFetch({ "/node/network-name": { status: 200, body: '"MyThread"', contentType: "text/plain" } }) as typeof fetch,
    );
    expect(await client.getNetworkName()).toBe("MyThread");
  });

  it("getActiveDataset normalizes PascalCase", async () => {
    const client = new OtbrClient(
      "http://localhost:8081",
      mockFetch({ "/node/dataset/active": { status: 200, body: { NetworkName: "TestNet", Channel: 15, PanId: 21767 } } }) as typeof fetch,
    );
    const result = await client.getActiveDataset();
    expect(result.NetworkName).toBe("TestNet");
    expect(result.Channel).toBe(15);
  });

  it("getActiveDataset normalizes camelCase (beta)", async () => {
    const client = new OtbrClient(
      "http://localhost:8081",
      mockFetch({ "/node/dataset/active": { status: 200, body: { networkName: "BetaNet", channel: 25, panId: 12345 } } }) as typeof fetch,
    );
    const result = await client.getActiveDataset();
    expect(result.NetworkName).toBe("BetaNet");
    expect(result.Channel).toBe(25);
    expect(result.PanId).toBe(12345);
  });

  it("throws on HTTP error for non-diagnostic endpoints", async () => {
    const client = new OtbrClient(
      "http://localhost:8081",
      mockFetch({ "/node/state": { status: 500, body: "fail", contentType: "text/plain" } }) as typeof fetch,
    );
    await expect(client.getNodeState()).rejects.toThrow("500");
  });
});
