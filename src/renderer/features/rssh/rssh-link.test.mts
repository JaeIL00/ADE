import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { RsshTarget } from "../../stores/rssh-target.mts";
import { holdMessage, resendOnConnect } from "./rssh-link.mts";

const target = () =>
  createStore<RsshTarget>()(() => ({ host: null, cwd: null, link: "login", error: null, pending: null }));

describe("리버스 SSH 대화: 연결 전 메시지 보류·재전송 (목업 19)", () => {
  it("로그인 전에는 보내지 않고, 연결되면 들고 있던 메시지를 이어 붙여 한 번만 보낸다", () => {
    const api = target();
    const send = vi.fn();
    const stop = resendOnConnect(api, send);
    holdMessage(api, "용량 조회해", []);
    holdMessage(api, "메모리도 봐줘", []);
    api.setState({ link: "error" });
    expect(send).not.toHaveBeenCalled();
    api.setState({ link: "connected" });
    api.setState({ link: "connected", error: null });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("용량 조회해\n메모리도 봐줘", []);
    expect(api.getState().pending).toBeNull();
    stop();
  });
});
