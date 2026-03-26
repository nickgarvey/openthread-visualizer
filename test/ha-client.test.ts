import { describe, it, expect } from "vitest";
import { HaClient } from "../src/ha-client.js";

describe("HaClient", () => {
  it("REST requests send bearer token", async () => {
    let capturedHeaders: HeadersInit | undefined;
    const fakeFetch = async (_url: string, opts?: RequestInit) => {
      capturedHeaders = opts?.headers;
      return new Response(JSON.stringify([{ entity_id: "light.test", state: "on", attributes: {}, last_changed: "", last_updated: "" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const client = new HaClient("http://localhost:8123", "mytoken", fakeFetch as typeof fetch);
    // Access private getStates to verify auth header is sent
    const result = await (client as any).getStates();

    expect(result).toHaveLength(1);
    expect(result[0].entity_id).toBe("light.test");
    expect((capturedHeaders as Record<string, string>).Authorization).toBe("Bearer mytoken");
  });

  it("throws on HTTP error", async () => {
    const fakeFetch = async () => new Response("Unauthorized", { status: 401 });
    const client = new HaClient("http://localhost:8123", "tok", fakeFetch as typeof fetch);
    await expect((client as any).getStates()).rejects.toThrow("401");
  });
});
