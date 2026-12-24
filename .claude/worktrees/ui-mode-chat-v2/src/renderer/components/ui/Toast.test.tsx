import { describe, expect, it } from "vitest";
import { errorToast, useToast } from "./Toast.tsx";

describe("useToast", () => {
  // 토스트 목록을 구독하는 객체를 돌려주면, 토스트가 뜨고 사라질 때마다 쓰는 쪽 콜백이 전부 새로 만들어짐 (감사 11번)
  it("항상 같은 관리자를 돌려주고 목록은 담지 않음", () => {
    const toast = useToast();
    expect(useToast()).toBe(toast);
    expect(typeof toast.add).toBe("function");
    expect("toasts" in toast).toBe(false);
  });
});

describe("errorToast", () => {
  it("무엇이 실패했는지가 제목, 원인·할 일은 설명, 닫을 때까지 유지 (제목이 늘 '오류'가 아님)", () => {
    expect(errorToast("저장하지 못했습니다. 디스크가 가득 찼습니다.")).toEqual({
      title: "저장하지 못했습니다",
      description: "디스크가 가득 찼습니다.",
      type: "error",
      timeout: 0,
    });
    expect(errorToast("저장하지 못했습니다.")).toEqual({ title: "저장하지 못했습니다", type: "error", timeout: 0 });
  });
});
