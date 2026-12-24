import { describe, expect, it } from "vitest";
import {
  type Attachment,
  FILE_MAX_BYTES,
  IMAGE_MAX_BYTES,
  mergeAttachments,
  numberPastedImages,
  ACTIVE_FILE_ID,
  attachmentMeta,
  classifyAttachment,
  diagnosticAttachment,
  formatBytes,
  isLargePaste,
  PASTE_MAX_CHARS,
  PASTE_MAX_LINES,
  pastedAttachment,
  resendable,
  SELECTION_MAX_LINES,
  selectionAttachment,
  shortenDir,
  TERMINAL_MAX_LINES,
  terminalAttachment,
  gitHookAttachment,
  toSentAttachment,
  toUserMessage,
  activeFileCoverage,
  withActiveFile,
  uiRequestTextOf,
  uiTargetsOf,
  attachmentKey,
} from "./attachment.mts";
import type { UiTarget } from "./ui-request.mts";

describe("classifyAttachment", () => {
  const cases: readonly [string, Parameters<typeof classifyAttachment>[0], string][] = [
    ["png 확장자", { name: "a.PNG", size: 10, projectPath: null }, "image"],
    ["MIME만 있는 붙여넣기", { name: "image", size: 10, mime: "image/webp", projectPath: null }, "image"],
    ["이미지 5MB 경계 허용", { name: "a.jpg", size: IMAGE_MAX_BYTES, projectPath: null }, "image"],
    ["이미지 5MB 초과", { name: "a.jpg", size: IMAGE_MAX_BYTES + 1, projectPath: null }, "rejected"],
    ["프로젝트 안 이미지도 base64", { name: "a.gif", size: 10, projectPath: "img/a.gif" }, "image"],
    ["프로젝트 안 파일은 크기 무관", { name: "big.log", size: FILE_MAX_BYTES * 2, projectPath: "big.log" }, "project"],
    ["밖의 파일 20MB 경계 허용", { name: "x.pdf", size: FILE_MAX_BYTES, projectPath: null }, "file"],
    ["밖의 파일 20MB 초과", { name: "x.pdf", size: FILE_MAX_BYTES + 1, projectPath: null }, "rejected"],
    ["svg는 이미지 블록이 아님", { name: "x.svg", size: 10, projectPath: null }, "file"],
    ["프로젝트 안 폴더는 @경로 참조", { name: "src", size: 0, projectPath: "src", isDirectory: true }, "project"],
    ["프로젝트 밖 폴더는 거부", { name: "logs", size: 0, projectPath: null, isDirectory: true }, "rejected"],
  ];
  it.each(cases)("%s", (_, input, kind) => expect(classifyAttachment(input).kind).toBe(kind));

  it("거부 사유에 제한 크기", () => {
    expect(classifyAttachment({ name: "a.png", size: IMAGE_MAX_BYTES + 1, projectPath: null })).toEqual({
      kind: "rejected",
      reason: "이미지는 5MB까지 첨부할 수 있습니다.",
    });
  });
});

describe("toUserMessage", () => {
  const attachments: readonly Attachment[] = [
    { kind: "image", id: "1", name: "a.png", mediaType: "image/png", data: "AAA", size: 3 },
    { kind: "project", id: "2", name: "App.tsx", path: "src/App.tsx" },
    { kind: "file", id: "3", name: "e.log", path: "/u/x/e.log", size: 1 },
    { kind: "rejected", id: "4", name: "big.png", reason: "x" },
  ];
  it("이미지는 블록, 파일은 본문 끝 참조, 거부는 제외", () => {
    expect(toUserMessage(" 봐줘 ", attachments)).toEqual({
      text: "봐줘\n\n@src/App.tsx\n첨부 파일: /u/x/e.log",
      images: [{ mediaType: "image/png", data: "AAA" }],
    });
  });
  it("첨부 없으면 텍스트만", () => expect(toUserMessage("hi", [])).toEqual({ text: "hi" }));
});

describe("withActiveFile", () => {
  const picked: Attachment = { kind: "project", id: "1", name: "a.mts", path: "src/a.mts" };
  const active: Attachment = { kind: "project", id: "active-file", name: "App.tsx", path: "src/App.tsx" };

  it("보고 있는 파일을 맨 앞에 프로젝트 첨부로", () =>
    expect(withActiveFile("봐줘", [picked], "src/App.tsx")).toEqual([active, picked]));
  it("보고 있는 파일이 없으면 그대로", () => expect(withActiveFile("봐줘", [picked], null)).toEqual([picked]));
  it("이미 첨부한 경로면 그대로", () => expect(withActiveFile("봐줘", [picked], "src/a.mts")).toEqual([picked]));
  it("본문에 @경로가 있으면 그대로", () => expect(withActiveFile("@src/App.tsx 봐줘", [], "src/App.tsx")).toEqual([]));
  it("다른 경로의 앞부분만 겹치면 넣음", () =>
    expect(withActiveFile("@src/App.tsx.bak 봐줘", [], "src/App.tsx")).toEqual([active]));
  it("스킬 명령에는 붙이지 않음", () => expect(withActiveFile("/clear", [], "src/App.tsx")).toEqual([]));
  it("보낼 때 본문 끝에 @경로", () =>
    expect(toUserMessage("봐줘", withActiveFile("봐줘", [], "src/App.tsx"))).toEqual({
      text: "봐줘\n\n@src/App.tsx",
    }));
  it("커서·선택 줄이 있으면 이름은 파일:줄, 본문은 @경로 (줄)", () => {
    const one = withActiveFile("봐줘", [], "src/App.tsx", "text", false, { startLine: 42, endLine: 42 });
    expect(one[0]).toMatchObject({ name: "App.tsx:42", focus: { startLine: 42, endLine: 42 } });
    expect(toUserMessage("봐줘", one)).toEqual({ text: "봐줘\n\n@src/App.tsx (42줄)" });
    const range = withActiveFile("봐줘", [], "src/App.tsx", "text", false, { startLine: 10, endLine: 20 });
    expect(toUserMessage("봐줘", range)).toEqual({ text: "봐줘\n\n@src/App.tsx (10-20줄)" });
  });
});

describe("selectionAttachment", () => {
  const selection = { path: "src/a.ts", startLine: 3, endLine: 5, text: "const a = 1;\nconst b = 2;\nconst c = 3;\n" };

  it("이름은 파일:줄 범위, 상한 안이면 코드 포함", () =>
    expect(selectionAttachment(selection, "s1")).toEqual({
      kind: "selection",
      id: "s1",
      name: "a.ts:3-5",
      path: "src/a.ts",
      startLine: 3,
      endLine: 5,
      text: selection.text,
    }));

  it("상한을 넘으면 코드 없이 위치만", () => {
    const big = { ...selection, endLine: 3 + SELECTION_MAX_LINES };
    expect(selectionAttachment(big, "s2")).toMatchObject({ text: null });
  });

  it("전송 본문: 위치 + 언어 표시 펜스, 큰 선택은 @경로와 줄 범위", () => {
    expect(toUserMessage("설명해줘", [selectionAttachment(selection, "s1")])).toEqual({
      text: "설명해줘\n\n선택한 코드: src/a.ts:3-5\n```ts\nconst a = 1;\nconst b = 2;\nconst c = 3;\n```",
    });
    const big = selectionAttachment({ ...selection, endLine: 3 + SELECTION_MAX_LINES }, "s2");
    expect(toUserMessage("", [big]).text).toBe(`선택한 코드: @src/a.ts (3-${3 + SELECTION_MAX_LINES}줄)`);
  });

  it("코드에 ``` 가 있으면 더 긴 펜스", () =>
    expect(toUserMessage("", [selectionAttachment({ ...selection, text: "```\nx\n```" }, "s3")]).text).toContain(
      "````ts\n```\nx\n```\n````",
    ));

  it("같은 파일 선택 영역이 있으면 보고 있는 파일은 덧붙이지 않음", () => {
    const attached = [selectionAttachment(selection, "s1")];
    expect(withActiveFile("봐줘", attached, "src/a.ts")).toEqual(attached);
  });
});

describe("attachmentMeta", () => {
  const cases: readonly [string, Attachment, { title: string; detail: string }][] = [
    [
      "프로젝트 파일: 이름 + 폴더",
      { kind: "project", id: "1", name: "ChatPanel.tsx", path: "src/renderer/features/chat/ChatPanel.tsx" },
      { title: "ChatPanel.tsx", detail: "src/renderer/features/chat" },
    ],
    [
      "폴더 참조: 이름 + 폴더 · 위치",
      { kind: "project", id: "1", name: "components", path: "src/components/" },
      { title: "components", detail: "폴더 · src" },
    ],
    [
      "루트 폴더",
      { kind: "project", id: "1", name: "src", path: "src/" },
      { title: "src", detail: "폴더 · 프로젝트 루트" },
    ],
    [
      "루트 파일",
      { kind: "project", id: "1", name: "README.md", path: "README.md" },
      { title: "README.md", detail: "프로젝트 루트" },
    ],
    [
      "보고 있는 파일",
      { kind: "project", id: ACTIVE_FILE_ID, name: "a.mts", path: "src/a.mts" },
      { title: "a.mts", detail: "보고 있는 파일" },
    ],
    [
      "선택 영역: 줄 범위 · 줄 수",
      { kind: "selection", id: "1", name: "x", path: "src/ChatPanel.tsx", startLine: 120, endLine: 148, text: "a" },
      { title: "ChatPanel.tsx", detail: "120–148줄 · 29줄" },
    ],
    [
      "한 줄 선택",
      { kind: "selection", id: "1", name: "x", path: "a.ts", startLine: 7, endLine: 7, text: "a" },
      { title: "a.ts", detail: "7줄" },
    ],
    [
      "큰 선택은 위치만",
      { kind: "selection", id: "1", name: "x", path: "a.ts", startLine: 120, endLine: 900, text: null },
      { title: "a.ts", detail: "120–900줄 · 위치만 보냄" },
    ],
    [
      "밖의 파일: 종류 · 크기",
      { kind: "file", id: "1", name: "spec.pdf", path: "/u/spec.pdf", size: 2_300_000 },
      { title: "spec.pdf", detail: "PDF · 2.3MB · 프로젝트 밖" },
    ],
    [
      "거부: 이유",
      { kind: "rejected", id: "1", name: "huge.mov", reason: "너무 큼" },
      { title: "huge.mov", detail: "너무 큼" },
    ],
    [
      "이미지: 종류 · 크기 · 해상도",
      {
        kind: "image",
        id: "1",
        name: "shot.png",
        mediaType: "image/png",
        data: "A",
        size: 2048,
        thumbnail: { url: "data:", width: 800, height: 600 },
      },
      { title: "shot.png", detail: "PNG · 2KB · 800×600" },
    ],
    [
      "확장자 없는 붙여넣기 이미지는 MIME",
      { kind: "image", id: "1", name: "붙여넣은 이미지", mediaType: "image/jpeg", data: "A", size: 10 },
      { title: "붙여넣은 이미지", detail: "JPEG · 10B" },
    ],
    [
      "붙여넣은 텍스트: 줄 수",
      { kind: "pasted", id: "1", name: "첫 줄", text: "a\nb\nc\n" },
      { title: "첫 줄", detail: "붙여넣은 텍스트 · 3줄" },
    ],
  ];
  it.each(cases)("%s", (_, attachment, meta) => expect(attachmentMeta(attachment)).toEqual(meta));
});

describe("formatBytes · shortenDir", () => {
  it("크기 단위 (Finder처럼 10진)", () => {
    expect([
      formatBytes(12),
      formatBytes(999),
      formatBytes(184_320),
      formatBytes(1_000_000),
      formatBytes(6_140_000),
      formatBytes(2_500_000_000),
    ]).toEqual(["12B", "999B", "184KB", "1MB", "6.1MB", "2.5GB"]);
  });
  it("긴 폴더는 앞쪽을 줄이고 뒤쪽 폴더를 남김", () => {
    expect(shortenDir("src/renderer/features/chat/components/deep/nested", 30)).toBe("…/chat/components/deep/nested");
    expect(shortenDir("src/chat", 30)).toBe("src/chat");
    expect(shortenDir("averyveryveryverylongfoldername", 10)).toBe("averyveryveryverylongfoldername");
  });
});

describe("toSentAttachment · resendable", () => {
  const image: Attachment = {
    kind: "image",
    id: "1",
    name: "a.png",
    mediaType: "image/png",
    data: "BASE64",
    size: 3,
    thumbnail: { url: "data:image/webp;base64,T", width: 2, height: 2 },
  };
  it("이미지는 원본 base64를 빼고 축소본만", () => {
    const sent = toSentAttachment(image);
    expect(sent).toEqual({
      kind: "image",
      id: "1",
      name: "a.png",
      mediaType: "image/png",
      size: 3,
      thumbnail: { url: "data:image/webp;base64,T", width: 2, height: 2 },
    });
    expect(JSON.stringify(sent)).not.toContain("BASE64");
  });
  it("거부는 남기지 않고 나머지는 그대로", () => {
    const project: Attachment = { kind: "project", id: "2", name: "a", path: "a" };
    expect(toSentAttachment({ kind: "rejected", id: "3", name: "x", reason: "r" })).toBeNull();
    expect(toSentAttachment(project)).toBe(project);
  });
  it("다시 보낼 때 이미지는 뺌", () => {
    const project: Attachment = { kind: "project", id: "2", name: "a", path: "a" };
    const sent = [toSentAttachment(image), project].flatMap((entry) => (entry ? [entry] : []));
    expect(resendable(sent)).toEqual([project]);
  });
});

describe("큰 붙여넣기", () => {
  it("글자 수·줄 수 기준", () => {
    expect(isLargePaste("짧은 글")).toBe(false);
    expect(isLargePaste("a".repeat(PASTE_MAX_CHARS))).toBe(true);
    expect(isLargePaste("a\n".repeat(PASTE_MAX_LINES))).toBe(true);
    expect(isLargePaste("a\n".repeat(PASTE_MAX_LINES - 2))).toBe(false);
  });
  it("이름은 비어 있지 않은 첫 줄, 본문 끝에 펜스로 붙음", () => {
    const pasted = pastedAttachment("\n  첫 줄 로그  \n둘째\n", "p1");
    expect(pasted).toMatchObject({ kind: "pasted", name: "첫 줄 로그" });
    expect(toUserMessage("봐줘", [pasted]).text).toBe("봐줘\n\n붙여넣은 텍스트:\n```\n\n  첫 줄 로그  \n둘째\n```");
  });
  it("본문에 ```가 있으면 더 긴 펜스", () => {
    expect(toUserMessage("", [pastedAttachment("```js\nx\n```", "p")]).text).toContain("````\n```js");
  });
});

describe("diagnosticAttachment (TS-07)", () => {
  it("칩은 'TS 오류 · 파일:줄', 본문은 고쳐 달라는 말 + 위치·코드·메시지 (첨부만 보내도 할 일이 분명)", () => {
    const attachment = diagnosticAttachment(
      "src/broken.ts",
      {
        severity: "error",
        message: "Type 'string' is not assignable to type 'number'.",
        code: 2322,
        startLine: 1,
        startColumn: 14,
      },
      "id",
    );
    expect(attachment).toEqual({
      kind: "pasted",
      id: "id",
      name: "TS 오류 · broken.ts:1",
      source: "diagnostic",
      severity: "error",
      text: "다음 TypeScript 오류를 고쳐 주세요.\nsrc/broken.ts:1:14 TS2322 Type 'string' is not assignable to type 'number'.",
    });
  });
});

describe("진단 첨부 표기", () => {
  it("칩 보조 문구와 본문 머리말이 '붙여넣은 텍스트'가 아님", () => {
    const attachment = diagnosticAttachment(
      "src/a.ts",
      { severity: "warning", message: "unused", code: null, startLine: 3, startColumn: 1 },
      "id",
    );
    expect(attachmentMeta(attachment).detail).toBe("문제 패널에서");
  });
});

describe("terminalAttachment (TM-06)", () => {
  it("칩은 '터미널 출력 · N줄', 색 코드·줄 끝 공백·끝 빈 줄은 빼고 텍스트만", () => {
    const attachment = terminalAttachment("\u001b[31merror\u001b[0m TS2345   \r\n  at a.ts:1  \n\n\n", "id");
    expect(attachment).toEqual({
      kind: "pasted",
      id: "id",
      name: "터미널 출력 · 2줄",
      source: "terminal",
      text: "error TS2345\n  at a.ts:1",
    });
    expect(attachmentMeta(attachment).detail).toBe("터미널에서");
    expect(toUserMessage("고쳐 줘", [attachment]).text).toBe(
      "고쳐 줘\n\n터미널 출력:\n```\nerror TS2345\n  at a.ts:1\n```",
    );
  });
  it("2,000줄을 넘으면 앞뒤 1,000줄만 보내고 카드에 알림 (줄 수는 실제 선택한 줄)", () => {
    const output = Array.from({ length: TERMINAL_MAX_LINES + 5 }, (_, index) => `line ${index + 1}`).join("\n");
    const attachment = terminalAttachment(output, "id");
    const lines = attachment.kind === "pasted" ? attachment.text.split("\n") : [];
    expect(attachment.name).toBe(`터미널 출력 · ${TERMINAL_MAX_LINES + 5}줄`);
    expect(lines).toHaveLength(TERMINAL_MAX_LINES + 1);
    expect(lines[1000]).toBe("… (가운데 5줄 생략) …");
    expect(lines.at(-1)).toBe(`line ${TERMINAL_MAX_LINES + 5}`);
    expect(attachmentMeta(attachment).detail).toBe("터미널에서 · 앞뒤 1,000줄씩만 보냄");
  });
});

describe("mergeAttachments", () => {
  const project = (id: string, path: string): Attachment => ({ kind: "project", id, name: path, path });

  it("새 첨부는 뒤에 붙임", () => {
    const result = mergeAttachments([project("a", "src/a.ts")], [project("b", "src/b.ts")]);
    expect(result.next.map((item) => item.id)).toEqual(["a", "b"]);
    expect(result.repeated).toEqual([]);
  });

  it("같은 프로젝트 파일은 추가하지 않고 기존 id를 강조 대상으로", () => {
    const result = mergeAttachments([project("a", "src/a.ts")], [project("b", "src/a.ts")]);
    expect(result.next.map((item) => item.id)).toEqual(["a"]);
    expect(result.repeated).toEqual(["a"]);
  });

  it("이번에 두 번 들어온 것도 하나만", () => {
    const result = mergeAttachments([], [project("a", "x.md"), project("b", "x.md")]);
    expect(result.next.map((item) => item.id)).toEqual(["a"]);
    expect(result.repeated).toEqual(["a"]);
  });

  it("선택 영역은 같은 범위만 같은 첨부, 이미지는 내용까지", () => {
    const selection = (id: string, start: number): Attachment => ({
      kind: "selection",
      id,
      name: "a.ts",
      path: "a.ts",
      startLine: start,
      endLine: start + 2,
      text: "x",
    });
    expect(mergeAttachments([selection("a", 1)], [selection("b", 4)]).next).toHaveLength(2);
    const image = (id: string, data: string): Attachment => ({
      kind: "image",
      id,
      name: "shot.png",
      mediaType: "image/png",
      data,
      size: 3,
    });
    expect(mergeAttachments([image("a", "AAA")], [image("b", "BBB")]).next).toHaveLength(2);
    expect(mergeAttachments([image("a", "AAA")], [image("b", "AAA")]).repeated).toEqual(["a"]);
  });
});

describe("activeFileCoverage", () => {
  const project: Attachment = { kind: "project", id: "1", name: "a.ts", path: "src/a.ts" };
  const selection: Attachment = {
    kind: "selection",
    id: "2",
    name: "a.ts",
    path: "src/a.ts",
    startLine: 1,
    endLine: 3,
    text: "x",
  };

  it("다른 길이 없으면 none", () => expect(activeFileCoverage("봐줘", [], "src/a.ts")).toBe("none"));
  it("같은 파일 첨부 → attached (선택 영역보다 우선)", () =>
    expect(activeFileCoverage("봐줘", [selection, project], "src/a.ts")).toBe("attached"));
  it("같은 파일 선택 영역만 → selection", () =>
    expect(activeFileCoverage("봐줘", [selection], "src/a.ts")).toBe("selection"));
  it("본문 @경로 → mention", () => expect(activeFileCoverage("@src/a.ts 고쳐", [], "src/a.ts")).toBe("mention"));
  it("스킬 명령 → command", () => expect(activeFileCoverage("  /review", [project], "src/a.ts")).toBe("command"));
  it("이 대화에서 이미 보낸 파일 → sent, 보낼 때 담지 않음", () => {
    expect(activeFileCoverage("봐줘", [], "src/a.ts", "text", true)).toBe("sent");
    expect(withActiveFile("봐줘", [], "src/a.ts", "text", true)).toEqual([]);
    // 사용자가 직접 다시 첨부·@로 고르면 그대로 보냄
    expect(activeFileCoverage("봐줘", [project], "src/a.ts", "text", true)).toBe("attached");
  });
});

describe("보고 있는 파일 종류", () => {
  it("바이너리·너무 큰 파일은 보내지 않음, 이미지는 보냄", () => {
    expect(activeFileCoverage("봐줘", [], "data.bin", "binary")).toBe("binary");
    expect(activeFileCoverage("봐줘", [], "dump.log", "tooLarge")).toBe("tooLarge");
    expect(activeFileCoverage("봐줘", [], "logo.png", "image")).toBe("none");
    expect(withActiveFile("봐줘", [], "data.bin", "binary")).toEqual([]);
    expect(withActiveFile("봐줘", [], "logo.png", "image")).toHaveLength(1);
  });

  it("명시 첨부·스킬 명령이 종류보다 앞섬", () => {
    const project: Attachment = { kind: "project", id: "1", name: "data.bin", path: "data.bin" };
    expect(activeFileCoverage("봐줘", [project], "data.bin", "binary")).toBe("attached");
    expect(activeFileCoverage("/review", [], "data.bin", "binary")).toBe("command");
  });
});

describe("gitHookAttachment (목업 08-08 Claude에게 보내기)", () => {
  it("커밋 hook 출력: 색 코드·끝 빈 줄 정리, 이름·출처, 카드 설명", () => {
    const attachment = gitHookAttachment(
      "\u001b[31msrc/a.ts:8:3 error TS2322\u001b[0m\nhusky - pre-commit failed\n\n",
      "h1",
    );
    expect(attachment).toMatchObject({
      kind: "pasted",
      name: "커밋 hook 출력 · 2줄",
      source: "gitHook",
      text: "src/a.ts:8:3 error TS2322\nhusky - pre-commit failed",
    });
    expect(attachmentMeta(attachment).detail).toBe("Git 패널에서 · 커밋 실패");
  });
});

describe("numberPastedImages (목업 07-04)", () => {
  const image = (
    id: string,
    name: string,
    mediaType: "image/png" | "image/jpeg" = "image/png",
    data = id,
  ): Attachment => ({ kind: "image", id, name, mediaType, data, size: 1 });

  it("클립보드 이름(image.png·이름 없음)은 순번 이름, 확장자는 형식대로", () => {
    const named = numberPastedImages([], [image("a", "image.png"), image("b", "붙여넣은 이미지", "image/jpeg")]);
    expect(named.map((item) => item.name)).toEqual(["붙여넣은 이미지 1.png", "붙여넣은 이미지 2.jpg"]);
  });

  it("순번은 이미 있는 것 다음부터, 사용자가 고른 이름은 그대로", () => {
    const named = numberPastedImages(
      [image("a", "붙여넣은 이미지 3.png")],
      [image("b", "design.png"), image("c", "image.png")],
    );
    expect(named.map((item) => item.name)).toEqual(["design.png", "붙여넣은 이미지 4.png"]);
  });

  it("이미지는 이름이 달라도 내용이 같으면 같은 첨부 (순번 이름이 붙어도 다시 붙인 것을 알아봄)", () => {
    const result = mergeAttachments([image("a", "붙여넣은 이미지 1.png")], [image("b", "image.png", "image/png", "a")]);
    expect(result.repeated).toEqual(["a"]);
  });
});

describe("UI 대상 첨부 (설계 UI-MODE-CHAT-V2 5장)", () => {
  const image = (id: string, data: string): Extract<Attachment, { kind: "image" }> => ({
    kind: "image",
    id,
    name: `${id}.png`,
    mediaType: "image/png",
    data,
    size: 3,
    thumbnail: { url: "data:image/png;base64,T", width: 2, height: 1 },
  });
  const target = (url: string, screenshot: boolean): UiTarget => ({
    url,
    viewport: { width: 1280, height: 800 },
    pick: {
      kind: "element",
      element: {
        tag: "button",
        classes: [],
        text: "",
        path: "main > button",
        source: "src/a/LoginForm.tsx:42:7",
        rect: { x: 10.4, y: 20, width: 120, height: 40 },
      },
    },
    note: "",
    screenshot,
  });
  // 테스트 도우미: 대상 + 스크린샷 → 첨부
  const uiTargetAttachment = (
    uiTarget: UiTarget,
    shot: Extract<Attachment, { kind: "image" }> | null,
  ): Extract<Attachment, { kind: "uiTarget" }> => ({
    kind: "uiTarget",
    id: crypto.randomUUID(),
    name: "<button> · LoginForm.tsx:42",
    target: uiTarget,
    image: shot,
  });
  const SHOT_A = image("shot", "SHOT");
  const IMG = image("img", "IMG");
  const a = uiTargetAttachment(target("http://localhost:5173/login", true), SHOT_A);
  const b = uiTargetAttachment(target("http://localhost:5173/signup", false), null);

  it("이미지는 대상 스크린샷 먼저, 본문은 요청 글", () => {
    const message = toUserMessage(uiRequestTextOf("맞춰 주세요", [a, IMG, b]), [a, IMG, b]);
    expect(message.images?.map((item) => item.data)).toEqual([SHOT_A.data, IMG.data]);
    expect(message.text.split("\n")[0]).toBe("화면에서 고른 대상 2개를 고쳐 주세요.");
    expect(message.text).toContain("## 대상 2\n- 화면: http://localhost:5173/signup");
  });

  it("UI 대상이 없으면 글 그대로", () => expect(uiRequestTextOf("그냥 글", [IMG])).toBe("그냥 글"));

  it("칩 순서대로 모음", () => expect(uiTargetsOf([IMG, b, a]).map((item) => item.id)).toEqual([b.id, a.id]));

  it("같은 대상·같은 메모면 같은 열쇠, 메모가 다르면 다른 열쇠", () => {
    expect(attachmentKey(a)).toBe(attachmentKey({ ...a, id: "other" }));
    expect(attachmentKey(a)).not.toBe(attachmentKey({ ...a, target: { ...a.target, note: "다른 메모" } }));
  });

  it("보낸 첨부는 스크린샷 원본 없이, 다시 보내기에서 뺌", () => {
    const sent = toSentAttachment(a);
    expect(sent).not.toHaveProperty("image.data");
    expect(sent).toHaveProperty("image.thumbnail.width", 2);
    expect(resendable(sent ? [sent] : [])).toEqual([]);
  });

  it("카드 문구: 칩 글 · 메모 또는 스크린샷 없음", () => {
    expect(attachmentMeta(b)).toEqual({ title: "<button> · LoginForm.tsx:42", detail: "스크린샷 없음" });
    expect(attachmentMeta({ ...b, target: { ...b.target, note: "모서리는\n그대로" } }).detail).toBe("모서리는 그대로");
  });
});
