import { describe, expect, it } from "vitest";
import { encodeFrame, parseFrames } from "./lsp-framing.mts";

const b = (text: string): Buffer => Buffer.from(text, "utf8");

describe("parseFrames", () => {
  it("여러 메시지를 한 번에", () => {
    const { messages, rest } = parseFrames(b(encodeFrame({ id: 1 }) + encodeFrame({ id: 2 })));
    expect(messages).toEqual([{ id: 1 }, { id: 2 }]);
    expect(rest.length).toBe(0);
  });

  it("본문이 덜 오면 남겨 두었다가 이어 붙여 완성", () => {
    const frame = b(encodeFrame({ message: "한글 본문" }));
    const first = parseFrames(frame.subarray(0, frame.length - 3));
    expect(first.messages).toEqual([]);
    const second = parseFrames(Buffer.concat([first.rest, frame.subarray(frame.length - 3)]));
    expect(second.messages).toEqual([{ message: "한글 본문" }]);
  });

  it("헤더가 덜 오면 기다림, 추가 헤더(Content-Type) 허용", () => {
    expect(parseFrames(b("Content-Len")).messages).toEqual([]);
    const withType = `Content-Type: application/vscode-jsonrpc\r\nContent-Length: 2\r\n\r\n{}`;
    expect(parseFrames(b(withType)).messages).toEqual([{}]);
  });

  it("길이 없는 헤더는 건너뜀", () => {
    expect(parseFrames(b(`X: 1\r\n\r\n${encodeFrame({ ok: true })}`)).messages).toEqual([{ ok: true }]);
  });
});

describe("encodeFrame", () => {
  it("길이는 UTF-8 바이트 수", () => {
    expect(encodeFrame("가")).toBe('Content-Length: 5\r\n\r\n"가"');
  });
});
