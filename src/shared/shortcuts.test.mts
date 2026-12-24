import { describe, expect, it } from "vitest";
import {
  type KeyPress,
  SHORTCUTS,
  SHORTCUT_GROUPS,
  type ShortcutId,
  formatKeycap,
  formatShortcut,
  isGlobalShortcut,
  matchesAccelerator,
  menuLabelOf,
  toAccelerator,
} from "./shortcuts.mts";

const ids = Object.keys(SHORTCUTS) as ShortcutId[];

describe("SHORTCUTS", () => {
  it("DS 14장 동작 20개 + 모델 선택 + 새 창 + 코드 검색 + 간결히 보기 + 대화 개요 + 승인·질문으로 이동 + 탭·창 닫기 + 확대·축소·실제 크기 + 대화에서 찾기 + 탐색기 파일 동작 4 + 알림으로 이동 + 마크다운 미리보기 + 채팅에 첨부 + 레이아웃 프리셋 2·초기화 + 팔레트 전용 11(권한 규칙·사용량 대시보드·CLAUDE.md 규칙 추가·푸시·풀·모두 stage·PR·커밋…·AI 메시지 생성·Claude Code 로그인·다음 할 일) + 대화 목록 2(이름 변경·보관) + 작업 공간 23(새로 만들기·개요·전환기·다음·이전·다음 주의·1~9·팔레트 8) + PR 코드 리뷰 요청 + ponytail 11(레벨 4·리뷰·전체 점검·부채·보드·설치·켜기·끄기) + 리버스 SSH + UI 모드 3(UI 모드·요소 선택·겹친 대화) = 97개", () => {
    expect(ids).toHaveLength(97);
    expect(SHORTCUTS["view.uiMode"]).toMatchObject({ keys: [["CmdOrCtrl+Shift+I"]], menu: true, scope: "global" });
    expect(SHORTCUTS["git.reviewPr"]).toMatchObject({ keys: [["Alt+CmdOrCtrl+R"]], menu: true, scope: "global" });
    expect(SHORTCUTS["app.focusNotifications"].keys).toEqual([["F6"]]);
    expect(SHORTCUTS["explorer.trash"]).toMatchObject({ keys: [["CmdOrCtrl+Backspace"]], scope: "explorer" });
    expect(SHORTCUTS["chat.find"]).toMatchObject({ keys: [["CmdOrCtrl+F"]], menu: false, scope: "chat" });
    expect(SHORTCUTS["file.closeTab"].keys).toEqual([["CmdOrCtrl+W"]]);
    expect(SHORTCUTS["window.close"].keys).toEqual([["CmdOrCtrl+Shift+W"]]);
    expect(SHORTCUTS["chat.focusPending"].keys).toEqual([["CmdOrCtrl+Shift+A"]]);
    expect(SHORTCUTS["view.search"].keys).toEqual([["CmdOrCtrl+Shift+F"]]);
    expect(SHORTCUTS["view.overview"].keys).toEqual([["CmdOrCtrl+Shift+O"]]);
    expect(SHORTCUTS["chat.selectModel"].keys).toEqual([["CmdOrCtrl+Shift+M"]]);
    expect(SHORTCUTS["window.new"].keys).toEqual([["CmdOrCtrl+Shift+N"]]);
  });

  it("같은 scope 안에서 키가 겹치지 않는다", () => {
    const seen = ids.flatMap((id) => SHORTCUTS[id].keys.map((chord) => `${SHORTCUTS[id].scope}:${chord.join(" ")}`));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("전역 scope 키는 맥락 scope 키와도 겹치지 않는다", () => {
    const global = new Set(
      ids.filter((id) => SHORTCUTS[id].scope === "global").flatMap((id) => SHORTCUTS[id].keys.map((c) => c.join(" "))),
    );
    const clashes = ids
      .filter((id) => SHORTCUTS[id].scope !== "global")
      .flatMap((id) => SHORTCUTS[id].keys.map((c) => c.join(" ")))
      .filter((keys) => global.has(keys));
    expect(clashes).toEqual([]);
  });

  it("TS 서버 재시작은 키 없이 명령 팔레트로만 실행", () => {
    expect(SHORTCUTS["ts.restart"]).toMatchObject({ keys: [], menu: false, scope: "palette" });
  });

  it("중단은 ⌘.만 가진다 (Esc 제외)", () => {
    expect(SHORTCUTS["chat.interrupt"].keys).toEqual([["CmdOrCtrl+."]]);
  });
});

describe("toAccelerator", () => {
  it("단일 조합은 그대로, 연속 입력(Esc Esc)과 빈 키는 null", () => {
    expect(toAccelerator(["CmdOrCtrl+N"])).toBe("CmdOrCtrl+N");
    expect(toAccelerator(["Escape", "Escape"])).toBeNull();
    expect(toAccelerator([])).toBeNull();
  });
});

describe("formatKeycap", () => {
  it.each([
    ["CmdOrCtrl+Shift+G", "⌘⇧G"],
    ["CmdOrCtrl+N", "⌘N"],
    ["Ctrl+`", "⌃`"],
    ["Alt+Shift+F", "⌥⇧F"],
    ["CmdOrCtrl+Enter", "⌘⏎"],
    ["CmdOrCtrl+Shift+Enter", "⌘⇧⏎"],
    ["Shift+Tab", "⇧Tab"],
    ["Escape", "Esc"],
    ["CmdOrCtrl+,", "⌘,"],
    ["CmdOrCtrl+.", "⌘."],
    // 휴지통·대화 보관 (macOS 메뉴 기호)
    ["CmdOrCtrl+Backspace", "⌘⌫"],
  ])("%s → %s", (accelerator, expected) => expect(formatKeycap(accelerator)).toBe(expected));
});

describe("formatShortcut", () => {
  it("연속 입력은 공백으로 잇는다", () => {
    expect(formatShortcut("chat.interrupt")).toBe("⌘.");
    expect(formatShortcut("chat.rewind")).toBe("Esc Esc");
    expect(formatShortcut("ts.restart")).toBe("");
  });
});

describe("matchesAccelerator · isGlobalShortcut", () => {
  const press = (code: string, mods: Partial<Omit<KeyPress, "code">> = {}): KeyPress => ({
    code,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it("수식키까지 정확히 같아야 일치", () => {
    expect(matchesAccelerator("CmdOrCtrl+Shift+F", press("KeyF", { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+Shift+F", press("KeyF", { metaKey: true }), true)).toBe(false);
    expect(matchesAccelerator("CmdOrCtrl+Shift+F", press("KeyF", { ctrlKey: true, shiftKey: true }), false)).toBe(true);
  });

  it("⇧⌘⏎는 ⌘⏎가 아님 (승인 카드 '항상 허용'·커밋이 대화 집중 키에 반응하면 안 됨), 숫자패드 Enter는 Enter", () => {
    expect(matchesAccelerator("CmdOrCtrl+Enter", press("Enter", { metaKey: true }), true)).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+Enter", press("Enter", { metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(matchesAccelerator("CmdOrCtrl+Enter", press("NumpadEnter", { metaKey: true }), true)).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+Backspace", press("Backspace", { metaKey: true }), true)).toBe(true);
  });

  it("기호 키는 물리 키(code)로 비교: ⇧⌘. 은 key가 '>'여도 일치", () => {
    expect(matchesAccelerator("CmdOrCtrl+Shift+.", press("Period", { metaKey: true, shiftKey: true }), true)).toBe(
      true,
    );
    expect(matchesAccelerator("Ctrl+`", press("Backquote", { ctrlKey: true }), true)).toBe(true);
  });

  it("앱 전역 키(⌘K·⌘L·⇧⌘⏎)는 전역, 에디터 기본 키(⌘F·⌘/·⌘D)와 수식키 없는 Esc는 아님", () => {
    expect(isGlobalShortcut(press("KeyK", { metaKey: true }), true)).toBe(true);
    expect(isGlobalShortcut(press("KeyL", { metaKey: true }), true)).toBe(true);
    expect(isGlobalShortcut(press("Enter", { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(isGlobalShortcut(press("KeyF", { metaKey: true }), true)).toBe(false);
    expect(isGlobalShortcut(press("Slash", { metaKey: true }), true)).toBe(false);
    expect(isGlobalShortcut(press("KeyD", { metaKey: true }), true)).toBe(false);
    expect(isGlobalShortcut(press("Escape"), true)).toBe(false);
    // ⌘S는 에디터 범위라 에디터가 직접 처리
    expect(isGlobalShortcut(press("KeyS", { metaKey: true }), true)).toBe(false);
  });
});

describe("menuLabelOf", () => {
  it("입력·창이 더 필요한 명령만 말줄임표 (HIG): 설정…, 폴더 열기…", () => {
    expect(menuLabelOf("app.settings")).toBe("설정…");
    expect(menuLabelOf("workspace.openFolder")).toBe("폴더 열기…");
    expect(menuLabelOf("file.quickOpen")).toBe("파일 빠른 열기…");
    expect(menuLabelOf("chat.new")).toBe("새 대화");
    expect(menuLabelOf("file.closeTab")).toBe("탭 닫기");
  });
});

describe("SHORTCUT_GROUPS", () => {
  it("모든 단축키는 정확히 한 묶음에 (설정 › 단축키에서 빠지거나 두 번 나오지 않게)", () => {
    const grouped = SHORTCUT_GROUPS.flatMap((group) => group.ids);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual([...ids].sort());
  });

  it("빼기 키캡은 하이픈이 아닌 빼기 기호 (macOS 메뉴와 같게)", () => {
    expect(formatKeycap("CmdOrCtrl+-")).toBe("⌘−");
  });
});
