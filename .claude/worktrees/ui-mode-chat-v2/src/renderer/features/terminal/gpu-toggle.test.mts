import { describe, expect, it, vi } from "vitest";
import { createGpuToggle } from "./gpu-toggle.mts";

// 붙인 렌더러 수와 컨텍스트 손실을 흉내 내는 가짜
const fakeAttach = () => {
  const alive = new Set<number>();
  const lose: { current: (() => void) | null } = { current: null };
  const ids = { next: 0 };
  const attach = vi.fn((onLost: () => void) => {
    const id = ids.next++;
    alive.add(id);
    lose.current = onLost;
    return { dispose: () => void alive.delete(id) };
  });
  return { alive, attach, lose };
};

describe("createGpuToggle", () => {
  it("켜면 한 번만 붙이고, 끄면 해제 (숨긴 탭·작업 공간은 WebGL 컨텍스트를 놓음)", () => {
    const { alive, attach } = fakeAttach();
    const gpu = createGpuToggle(attach);
    gpu.set(true);
    gpu.set(true);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(alive.size).toBe(1);
    gpu.set(false);
    expect(alive.size).toBe(0);
  });

  it("컨텍스트를 잃으면 해제하고, 다음에 보일 때 다시 붙임 (DOM 렌더러로 영구 강등되지 않게)", () => {
    const { alive, attach, lose } = fakeAttach();
    const onLost = vi.fn();
    const gpu = createGpuToggle(attach, onLost);
    gpu.set(true);
    lose.current?.();
    expect(alive.size).toBe(0);
    expect(onLost).toHaveBeenCalledTimes(1);
    gpu.set(false);
    gpu.set(true);
    expect(attach).toHaveBeenCalledTimes(2);
    expect(alive.size).toBe(1);
  });

  it("붙이기에 실패하면(가상 GPU 등) 꺼진 채로 계속", () => {
    const gpu = createGpuToggle(() => null);
    expect(() => gpu.set(true)).not.toThrow();
  });

  it("dispose하면 해제", () => {
    const { alive, attach } = fakeAttach();
    const gpu = createGpuToggle(attach);
    gpu.set(true);
    gpu.dispose();
    expect(alive.size).toBe(0);
  });
});
