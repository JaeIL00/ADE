import { describe, expect, it } from "vitest";
import { binaryFormatOf, overLimitText, TEXT_LIMIT_LABEL } from "./file-guard-model.mts";

describe("binaryFormatOf (목업 04-08)", () => {
  it("아는 형식은 이름, 모르면 확장자, 없으면 바이너리", () => {
    expect(binaryFormatOf("dist/app.wasm")).toBe("WebAssembly");
    expect(binaryFormatOf("docs/Manual.PDF")).toBe("PDF 문서");
    expect(binaryFormatOf("logo.bin")).toBe("BIN 파일");
    expect(binaryFormatOf("bin/server")).toBe("바이너리 파일");
    // 숨김 파일의 앞 점은 확장자가 아님
    expect(binaryFormatOf(".DS_Store")).toBe("바이너리 파일");
  });
});

describe("overLimitText", () => {
  it("실제 크기 > 한도", () => {
    expect(TEXT_LIMIT_LABEL).toBe("5MB");
    expect(overLimitText(7_400_000)).toBe("7.4MB > 5MB");
  });
});
