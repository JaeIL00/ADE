import { afterEach, describe, expect, it, vi } from "vitest";
import type { hostBaseCommands } from "#shared/ipc/host.contract.mts";
import type { RpcRequest } from "#shared/ipc/rpc.mts";
import { createRpcClient } from "./rpc-client.mts";

type Base = typeof hostBaseCommands;

// 요청을 받으면 같은 requestId로 응답하는 가짜 Host
const echoHost = (port: MessagePort): void => {
  port.addEventListener("message", ({ data }: MessageEvent<RpcRequest>) =>
    port.postMessage({
      kind: "response",
      requestId: data.requestId,
      result: { ok: true, value: { host: "agent", pid: data.requestId, uptimeMs: 0 } },
    }),
  );
  port.start();
};

describe("createRpcClient", () => {
  afterEach(() => vi.useRealTimers());

  it("requestId로 응답을 짝짓는다", async () => {
    const { port1, port2 } = new MessageChannel();
    echoHost(port2);
    const client = createRpcClient<Base, never>(port1);
    const [a, b] = await Promise.all([client.request("host.ping", {}), client.request("host.ping", {})]);
    expect(a).toEqual({ ok: true, value: { host: "agent", pid: 1, uptimeMs: 0 } });
    expect(b).toEqual({ ok: true, value: { host: "agent", pid: 2, uptimeMs: 0 } });
    client.close();
  });

  it("응답이 없으면 제한 시간 뒤 TIMEOUT으로 끝난다", async () => {
    vi.useFakeTimers();
    const { port1 } = new MessageChannel();
    const client = createRpcClient<Base, never>(port1, { timeoutMs: 1000 });
    const pending = client.request("host.ping", {});
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: "TIMEOUT" } });
    client.close();
  });

  it("close하면 대기 중인 요청이 HOST_UNAVAILABLE로 끝난다", async () => {
    const { port1 } = new MessageChannel();
    const client = createRpcClient<Base, never>(port1);
    const pending = client.request("host.ping", {});
    client.close();
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: "HOST_UNAVAILABLE" } });
  });
  it("timeoutMs가 null이면 제한 시간 없이 기다린다", async () => {
    vi.useFakeTimers();
    const { port1 } = new MessageChannel();
    const client = createRpcClient<Base, never>(port1, { timeoutMs: 1000 });
    const settled = { value: false };
    const pending = client.request("host.ping", {}, { timeoutMs: null }).then((result) => {
      settled.value = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled.value).toBe(false);
    client.close();
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: "HOST_UNAVAILABLE" } });
  });
});
