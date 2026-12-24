import { describe, expect, it } from "vitest";
import { createFrameReader, encodeFrame, parseFrames } from "./lsp-framing.mts";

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

describe("createFrameReader", () => {
  // 조각으로 나눠 넣고 나온 메시지를 모음
  const feed = (frames: Buffer, size: number): unknown[] => {
    const reader = createFrameReader();
    return [...Array(Math.ceil(frames.length / size)).keys()].flatMap((index) => [
      ...reader.push(frames.subarray(index * size, (index + 1) * size)),
    ]);
  };

  it("헤더·본문이 어디서 잘려도 같은 메시지 (1바이트씩 포함)", () => {
    const frames = b(encodeFrame({ id: 1, text: "한글" }) + encodeFrame({ id: 2 }));
    [1, 3, 7, frames.length].forEach((size) =>
      expect(feed(frames, size)).toEqual([{ id: 1, text: "한글" }, { id: 2 }]),
    );
  });

  // 큰 진단 응답이 64KB보다 작은 조각으로 올 때: 조각마다 누적 버퍼를 다시 복사하면 이차 비용
  it("큰 메시지를 작은 조각 수천 개로 받아도 입력 크기에 선형", () => {
    const big = b(encodeFrame({ text: "x".repeat(8_000_000) }));
    const started = performance.now();
    const messages = feed(big, 4_096);
    expect(performance.now() - started).toBeLessThan(1_000);
    expect((messages[0] as { text: string }).text).toHaveLength(8_000_000);
  });
});
