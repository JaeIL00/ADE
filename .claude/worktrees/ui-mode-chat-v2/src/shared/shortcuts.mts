// 단축키 단일 원천 (DS 14장, ARCH 11.3): 메뉴 accelerator·명령 팔레트·키캡 표시가 모두 여기서 파생

// 연속 입력 한 벌: 각 원소는 Electron accelerator 형식 ("Escape", "Escape" = Esc Esc)
export type KeyChord = readonly string[];

export type ShortcutScope = "global" | "chat" | "git" | "composer" | "editor" | "palette" | "explorer" | "sessions";

export type Shortcut = {
  readonly label: string;
  // 대안 키 목록. 메뉴는 첫 번째 키만 accelerator로 사용
  readonly keys: readonly KeyChord[];
  readonly menu: boolean;
  readonly scope: ShortcutScope;
  // 실행 전에 입력·창이 더 필요함: 메뉴에서 이름 뒤에 말줄임표 (HIG, 툴팁엔 붙이지 않음)
  readonly opensMore?: true;
  // 켜고 끄는 항목: 메뉴에서 체크 표시로 상태를 보이고 이름은 명사로 (HIG, VS Code 보기 메뉴)
  readonly menuToggle?: string;
};

export const SHORTCUTS = {
  "window.new": { label: "새 창", keys: [["CmdOrCtrl+Shift+N"]], menu: true, scope: "global" },
  "chat.new": { label: "새 대화", keys: [["CmdOrCtrl+N"]], menu: true, scope: "global" },
  // 작업 공간 (설계 PARALLEL-WORKTREE-UX 10장): ⌘N 새 대화 · ⌘⇧N 새 창과 짝
  "workspace.new": {
    label: "새 작업 공간",
    keys: [["Alt+CmdOrCtrl+N"]],
    menu: true,
    scope: "global",
    opensMore: true,
  },
  "view.workspaces": { label: "모든 작업 공간 개요", keys: [["Ctrl+CmdOrCtrl+W"]], menu: true, scope: "global" },
  // 한 번 = 직전 작업 공간, 누르고 있으면 전환기 (macOS 앱 전환 손버릇) — 누름·뗌을 알아야 해 Renderer가 처리
  "workspace.switcher": { label: "직전 작업 공간 · 전환기", keys: [["Ctrl+Tab"]], menu: false, scope: "global" },
  "workspace.next": { label: "다음 작업 공간", keys: [["Alt+CmdOrCtrl+Down"]], menu: true, scope: "global" },
  "workspace.prev": { label: "이전 작업 공간", keys: [["Alt+CmdOrCtrl+Up"]], menu: true, scope: "global" },
  "workspace.nextAttention": { label: "다음 주의로 이동", keys: [["Alt+CmdOrCtrl+A"]], menu: true, scope: "global" },
  "workspace.goto1": { label: "작업 공간 1", keys: [["Ctrl+1"]], menu: true, scope: "global" },
  "workspace.goto2": { label: "작업 공간 2", keys: [["Ctrl+2"]], menu: true, scope: "global" },
  "workspace.goto3": { label: "작업 공간 3", keys: [["Ctrl+3"]], menu: true, scope: "global" },
  "workspace.goto4": { label: "작업 공간 4", keys: [["Ctrl+4"]], menu: true, scope: "global" },
  "workspace.goto5": { label: "작업 공간 5", keys: [["Ctrl+5"]], menu: true, scope: "global" },
  "workspace.goto6": { label: "작업 공간 6", keys: [["Ctrl+6"]], menu: true, scope: "global" },
  "workspace.goto7": { label: "작업 공간 7", keys: [["Ctrl+7"]], menu: true, scope: "global" },
  "workspace.goto8": { label: "작업 공간 8", keys: [["Ctrl+8"]], menu: true, scope: "global" },
  "workspace.goto9": { label: "작업 공간 9", keys: [["Ctrl+9"]], menu: true, scope: "global" },
  // 팔레트 "작업 공간:" 묶음 (지금 작업 공간 기준)
  "workspace.archive": { label: "작업 공간: 보관", keys: [], menu: false, scope: "palette" },
  "workspace.remove": { label: "작업 공간: 삭제", keys: [], menu: false, scope: "palette" },
  "workspace.syncBase": { label: "작업 공간: 기준 반영", keys: [], menu: false, scope: "palette" },
  "workspace.merge": { label: "작업 공간: 기준 브랜치에 병합", keys: [], menu: false, scope: "palette" },
  "workspace.reveal": { label: "작업 공간: Finder에서 보기", keys: [], menu: false, scope: "palette" },
  "workspace.detach": { label: "작업 공간: 새 창으로 떼어내기", keys: [], menu: false, scope: "palette" },
  "workspace.rename": { label: "작업 공간: 이름 바꾸기", keys: [], menu: false, scope: "palette" },
  "workspace.note": { label: "작업 공간: 메모", keys: [], menu: false, scope: "palette" },
  "workspace.openFolder": { label: "폴더 열기", keys: [["CmdOrCtrl+O"]], menu: true, scope: "global", opensMore: true },
  "file.quickOpen": { label: "파일 빠른 열기", keys: [["CmdOrCtrl+P"]], menu: true, scope: "global", opensMore: true },
  "palette.open": { label: "명령 팔레트", keys: [["CmdOrCtrl+K"]], menu: true, scope: "global", opensMore: true },
  "view.explorer": { label: "탐색기", keys: [["CmdOrCtrl+Shift+E"]], menu: true, scope: "global" },
  "view.search": { label: "코드 검색", keys: [["CmdOrCtrl+Shift+F"]], menu: true, scope: "global" },
  "view.git": { label: "Git", keys: [["CmdOrCtrl+Shift+G"]], menu: true, scope: "global" },
  "view.sessions": { label: "대화 목록", keys: [["CmdOrCtrl+Shift+H"]], menu: true, scope: "global" },
  "view.rssh": { label: "리버스 SSH", keys: [["CmdOrCtrl+Shift+S"]], menu: true, scope: "global" },
  "view.overview": { label: "대화 개요", keys: [["CmdOrCtrl+Shift+O"]], menu: true, scope: "global" },
  // UI 모드 (설계 UI-MODE-PREVIEW): ⌘⇧U는 문제 패널이 씀
  "view.uiMode": {
    label: "UI 모드",
    keys: [["CmdOrCtrl+Shift+I"]],
    menu: true,
    scope: "global",
    menuToggle: "UI 모드",
  },
  "preview.pick": { label: "요소 선택", keys: [["CmdOrCtrl+Shift+C"]], menu: true, scope: "global" },
  "preview.toggleChat": { label: "겹친 대화 펼치기/접기", keys: [["CmdOrCtrl+Shift+J"]], menu: true, scope: "global" },
  "chat.focusComposer": { label: "채팅 입력창 포커스", keys: [["CmdOrCtrl+L"]], menu: true, scope: "global" },
  // 다른 곳에서 작업 중이면 카드가 포커스를 가져가지 않으므로 키보드로 가는 길 (DS 14)
  "chat.focusPending": { label: "승인·질문으로 이동", keys: [["CmdOrCtrl+Shift+A"]], menu: true, scope: "global" },
  "view.toggleReview": {
    label: "검토 패널 토글",
    keys: [["CmdOrCtrl+J"]],
    menu: true,
    scope: "global",
    menuToggle: "검토 패널",
  },
  "view.toggleSide": {
    label: "사이드 패널 토글",
    keys: [["CmdOrCtrl+B"]],
    menu: true,
    scope: "global",
    menuToggle: "사이드 패널",
  },
  "chat.rewind": { label: "되감기", keys: [["Escape", "Escape"]], menu: false, scope: "composer" },
  // 탐색기 파일 동작 (우클릭 메뉴에 같은 키 표시, 선택한 행 기준)
  "explorer.rename": { label: "이름 변경", keys: [["F2"]], menu: false, scope: "explorer" },
  // 대화 목록 행 (목업 10-05·10-06): 탐색기 파일 동작과 같은 키 — 이름 변경 F2, 보관 ⌘⌫ (되돌리기 토스트)
  "sessions.rename": { label: "대화 이름 변경", keys: [["F2"]], menu: false, scope: "sessions" },
  "sessions.archive": { label: "대화 보관", keys: [["CmdOrCtrl+Backspace"]], menu: false, scope: "sessions" },
  "explorer.trash": { label: "휴지통으로 이동", keys: [["CmdOrCtrl+Backspace"]], menu: false, scope: "explorer" },
  "explorer.copyPath": { label: "경로 복사", keys: [["Alt+CmdOrCtrl+C"]], menu: false, scope: "explorer" },
  "explorer.copyRelativePath": {
    label: "상대 경로 복사",
    keys: [["Shift+Alt+CmdOrCtrl+C"]],
    menu: false,
    scope: "explorer",
  },
  // 탐색기 파일을 대화 입력창에 첨부 (FM-07, 목업 03 "채팅에 첨부 ⇧⌘L" — 끌어 놓기와 같은 결과)
  "explorer.attach": { label: "채팅에 첨부", keys: [["CmdOrCtrl+Shift+L"]], menu: false, scope: "explorer" },
  // 대화 패널 안에서만: 메뉴 단축키로 두면 편집기의 Monaco 찾기(⌘F)를 가로챔
  "chat.find": { label: "대화에서 찾기", keys: [["CmdOrCtrl+F"]], menu: false, scope: "chat" },
  "view.problems": { label: "문제 패널", keys: [["CmdOrCtrl+Shift+U"]], menu: true, scope: "global" },
  "view.focusChat": { label: "대화 집중", keys: [["CmdOrCtrl+Shift+Enter"]], menu: true, scope: "global" },
  // 레이아웃 프리셋·초기화 (LY-05): 대화 집중과 같은 묶음
  "view.layoutBalanced": { label: "균형 레이아웃", keys: [], menu: true, scope: "global" },
  "view.layoutReview": { label: "검토 집중", keys: [], menu: true, scope: "global" },
  "view.resetLayout": { label: "레이아웃 초기화", keys: [], menu: true, scope: "global" },
  "ts.restart": { label: "TypeScript 서버 재시작", keys: [], menu: false, scope: "palette" },
  // 로그인 안 됨 (목업 12-03b): 메인 창 터미널에 claude를 입력해 둠 — 설정 창 버튼·팔레트 공용
  "claude.loginTerminal": { label: "터미널에서 Claude Code 로그인", keys: [], menu: false, scope: "palette" },
  // 팔레트로만 찾는 화면 (메뉴·단축키 없이 이름으로): 권한 규칙 시트(목업 14-12) · 사용량 대시보드(US-05)
  "chat.permissionRules": { label: "권한 규칙 관리", keys: [], menu: false, scope: "palette" },
  // # 메모리 모드로 입력창 (목업 14-11): 접두어를 몰라도 이름으로
  "chat.addMemory": { label: "CLAUDE.md에 규칙 추가", keys: [], menu: false, scope: "palette" },
  // Git 동작을 이름으로 (패널을 열고 버튼과 같은 길로 실행 — upstream 확인·실패 안내·토스트 그대로)
  "git.push": { label: "푸시", keys: [], menu: false, scope: "palette" },
  "git.pull": { label: "풀 · 원격 변경 받기", keys: [], menu: false, scope: "palette" },
  "git.stageAll": { label: "변경 사항 모두 stage", keys: [], menu: false, scope: "palette" },
  // PR이 없으면 만들기, 열린 PR이면 수정 (Git 패널 PR 영역·분할 메뉴와 같은 조건)
  // 커밋 메시지 입력으로 (⌘⏎로 커밋) · AI 생성까지 — 키보드만으로 stage → 메시지 → 커밋 → 푸시 → PR
  "git.commitMessage": { label: "커밋…", keys: [], menu: false, scope: "palette" },
  "git.generateMessage": { label: "AI로 커밋 메시지 생성", keys: [], menu: false, scope: "palette" },
  "git.pullRequest": { label: "PR 만들기·수정", keys: [], menu: false, scope: "palette" },
  // 현재 브랜치 PR을 리뷰 스킬로 (새 대화) — 검수·수정은 그 대화의 버튼으로 이어감
  "git.reviewPr": { label: "PR 코드 리뷰 요청", keys: [["Alt+CmdOrCtrl+R"]], menu: true, scope: "global" },
  // 작업 진행 줄의 다음 할 일 (설계 4.9): 커밋… · 푸시 · PR 만들기 · PR 보기 중 지금 차례
  "ship.next": { label: "다음 할 일 (커밋·푸시·PR)", keys: [], menu: false, scope: "palette" },
  "usage.dashboard": { label: "사용량 대시보드", keys: [], menu: false, scope: "palette" },
  "view.toggleTerminal": {
    label: "터미널 토글",
    keys: [["Ctrl+`"]],
    menu: true,
    scope: "global",
    menuToggle: "하단 패널",
  },
  // 앱 확대 (저시력 사용자, VS Code ⌘= 관례): 모든 창이 같은 배율
  "view.zoomIn": { label: "확대", keys: [["CmdOrCtrl+Plus"]], menu: true, scope: "global" },
  "view.zoomOut": { label: "축소", keys: [["CmdOrCtrl+-"]], menu: true, scope: "global" },
  "view.zoomReset": { label: "실제 크기", keys: [["CmdOrCtrl+0"]], menu: true, scope: "global" },
  "file.save": { label: "저장", keys: [["CmdOrCtrl+S"]], menu: true, scope: "editor" },
  // 마크다운 파일 소스 ↔ 미리보기 (목업 04, VS Code ⌘⇧V 관례). 편집기에서만
  "editor.markdownPreview": { label: "마크다운 미리보기", keys: [["CmdOrCtrl+Shift+V"]], menu: false, scope: "editor" },
  // 편집기 안에서 Tab이 들여쓰기 대신 다음 요소로 포커스를 옮김 (WCAG 2.1.2 키보드 갇힘 방지, VS Code ⌃⇧M 관례)
  "editor.toggleTabFocus": { label: "Tab 키로 포커스 이동", keys: [["Ctrl+Shift+M"]], menu: false, scope: "editor" },
  // 줄로 이동 (VS Code ⌃G 관례) · 다음 문제 (F8, 진단 사이를 오가며 그 자리에 메시지)
  "editor.gotoLine": { label: "줄로 이동", keys: [["Ctrl+G"]], menu: false, scope: "editor" },
  "editor.nextProblem": { label: "다음 문제", keys: [["F8"]], menu: false, scope: "editor" },
  // 탭이 있는 macOS 앱 관례 (Safari·터미널·Xcode·VS Code): ⌘W는 탭, ⇧⌘W는 창
  "file.closeTab": { label: "탭 닫기", keys: [["CmdOrCtrl+W"]], menu: true, scope: "global" },
  "window.close": { label: "창 닫기", keys: [["CmdOrCtrl+Shift+W"]], menu: true, scope: "global" },
  // Esc로는 중단하지 않음 (실수로 대화가 끊기지 않게)
  "chat.interrupt": { label: "중단", keys: [["CmdOrCtrl+."]], menu: true, scope: "global" },
  "git.commit": { label: "커밋", keys: [["CmdOrCtrl+Enter"]], menu: false, scope: "git" },
  "chat.cyclePermissionMode": { label: "권한 모드 순환", keys: [["Shift+Tab"]], menu: false, scope: "composer" },
  "app.settings": { label: "설정", keys: [["CmdOrCtrl+,"]], menu: true, scope: "global", opensMore: true },
  // 토스트 영역으로 포커스 (Base UI 기본 키, 닫을 때까지 남는 오류 알림을 키보드로 닫기 — Esc)
  "app.focusNotifications": { label: "알림으로 이동 · Esc로 닫기", keys: [["F6"]], menu: false, scope: "global" },
  "chat.selectModel": {
    label: "모델 선택",
    keys: [["CmdOrCtrl+Shift+M"]],
    menu: true,
    scope: "global",
    opensMore: true,
  },
  // 도구·명령 카드를 요약 한 줄로 접어 응답에 집중 (백로그 6). 레이아웃의 "대화 집중"과는 다른 기능
  "chat.compactView": {
    label: "간결히 보기",
    keys: [["CmdOrCtrl+Shift+."]],
    menu: true,
    scope: "global",
    menuToggle: "간결히 보기",
  },
  // ponytail (목업 18-09, PT-13): 레벨은 CLI 이름 그대로, 턴을 쓰는 명령은 "턴 1개"
  "ponytail.levelOff": { label: "ponytail: off · 규칙 없이", keys: [], menu: false, scope: "palette" },
  "ponytail.levelLite": { label: "ponytail: lite", keys: [], menu: false, scope: "palette" },
  "ponytail.levelFull": { label: "ponytail: full", keys: [], menu: false, scope: "palette" },
  "ponytail.levelUltra": { label: "ponytail: ultra", keys: [], menu: false, scope: "palette" },
  "ponytail.review": { label: "ponytail: 리뷰 (/ponytail-review · 턴 1개)", keys: [], menu: false, scope: "palette" },
  "ponytail.audit": {
    label: "ponytail: 전체 점검 (/ponytail-audit · 턴 1개)",
    keys: [],
    menu: false,
    scope: "palette",
  },
  "ponytail.debt": { label: "ponytail: 부채 목록 (/ponytail-debt · 턴 1개)", keys: [], menu: false, scope: "palette" },
  "ponytail.board": { label: "ponytail: 보드 열기", keys: [], menu: false, scope: "palette" },
  // 설치·켜기·끄기는 메인 창 터미널에서 claude plugin 명령 (설정 창 버튼·팔레트 공용, PT-03·04)
  "ponytail.install": { label: "ponytail 설치 (터미널)", keys: [], menu: false, scope: "palette" },
  "ponytail.enable": { label: "ponytail 켜기 (터미널)", keys: [], menu: false, scope: "palette" },
  "ponytail.disable": { label: "ponytail 끄기 (터미널)", keys: [], menu: false, scope: "palette" },
} as const satisfies Readonly<Record<string, Shortcut>>;

export type ShortcutId = keyof typeof SHORTCUTS;

// 단일 조합일 때만 메뉴 accelerator로 쓸 수 있음
export const toAccelerator = (chord: KeyChord): string | null => (chord.length === 1 ? (chord[0] ?? null) : null);

// accelerator 조각 → 키캡 기호
const KEYCAP_SYMBOLS: Readonly<Record<string, string>> = {
  CmdOrCtrl: "⌘",
  CommandOrControl: "⌘",
  Cmd: "⌘",
  Command: "⌘",
  Shift: "⇧",
  Ctrl: "⌃",
  Control: "⌃",
  Alt: "⌥",
  Option: "⌥",
  Enter: "⏎",
  Return: "⏎",
  Escape: "Esc",
  // 휴지통으로 이동·대화 보관 (macOS 메뉴처럼 ⌘⌫ — 전엔 "⌘Backspace"로 보였음)
  Backspace: "⌫",
  Plus: "+",
  // macOS 메뉴처럼 하이픈 대신 빼기 기호 (⌘−)
  "-": "−",
  Up: "↑",
  Down: "↓",
};

// "CmdOrCtrl+," 처럼 키 자체가 기호일 수 있어 마지막 + 뒤는 통째로 키
const splitAccelerator = (accelerator: string): readonly string[] => {
  const modifiers = accelerator.slice(0, Math.max(accelerator.lastIndexOf("+", accelerator.length - 2), 0));
  const key = modifiers ? accelerator.slice(modifiers.length + 1) : accelerator;
  return [...(modifiers ? modifiers.split("+") : []), key];
};

/**
 * accelerator를 macOS 키캡 문자열로
 * @param accelerator - 예: "CmdOrCtrl+Shift+G"
 * @returns 예: "⌘⇧G"
 */
export const formatKeycap = (accelerator: string): string =>
  splitAccelerator(accelerator)
    .map((part) => KEYCAP_SYMBOLS[part] ?? part)
    .join("");

// 단축키 전체 표시: 대안은 " · ", 연속 입력은 공백
export const formatShortcut = (id: ShortcutId): string =>
  SHORTCUTS[id].keys.map((chord) => chord.map(formatKeycap).join(" ")).join(" · ");

// 키 입력 이벤트 중 비교에 쓰는 부분 (DOM KeyboardEvent와 호환)
export type KeyPress = {
  readonly code: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
};

// accelerator 키 이름 → KeyboardEvent.code (Shift가 바꾸는 key 대신 물리 키로 비교)
const CODE_OF_KEY: Readonly<Record<string, string>> = {
  ".": "Period",
  ",": "Comma",
  "`": "Backquote",
  "/": "Slash",
  Enter: "Enter",
  Return: "Enter",
  Escape: "Escape",
  Tab: "Tab",
  // ⌘+는 Shift 없이 = 키 (Electron 확대 역할과 같음)
  Plus: "Equal",
  "-": "Minus",
  Up: "ArrowUp",
  Down: "ArrowDown",
};

const codeOf = (key: string): string =>
  CODE_OF_KEY[key] ?? (/^[A-Z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key);

/**
 * 단일 accelerator가 키 입력과 정확히 같은지 (수식키 포함)
 * @param accelerator - 예: "CmdOrCtrl+Shift+F"
 * @param mac - CmdOrCtrl을 ⌘로 볼지
 */
export const matchesAccelerator = (accelerator: string, press: KeyPress, mac: boolean): boolean => {
  const parts = splitAccelerator(accelerator);
  const has = (...names: readonly string[]): boolean => parts.some((part) => names.includes(part));
  const cmdOrCtrl = has("CmdOrCtrl", "CommandOrControl");
  const meta = has("Cmd", "Command") || (cmdOrCtrl && mac);
  const ctrl = has("Ctrl", "Control") || (cmdOrCtrl && !mac);
  // 숫자패드 Enter도 Enter로
  const code = press.code === "NumpadEnter" ? "Enter" : press.code;
  return (
    code === codeOf(parts.at(-1) ?? "") &&
    press.metaKey === meta &&
    press.ctrlKey === ctrl &&
    press.shiftKey === has("Shift") &&
    press.altKey === has("Alt", "Option")
  );
};

// 앱 전역 단축키 중 수식키가 있는 단일 조합 (에디터·터미널이 가로채면 안 되는 키)
const GLOBAL_MODIFIED_ACCELERATORS: readonly string[] = Object.values(SHORTCUTS as Readonly<Record<string, Shortcut>>)
  .filter((shortcut) => shortcut.scope === "global")
  .flatMap((shortcut) => shortcut.keys)
  .flatMap((chord) => (chord.length === 1 && chord[0]?.includes("+") ? [chord[0]] : []));

// 키 입력이 앱 전역 단축키인지
export const isGlobalShortcut = (press: KeyPress, mac: boolean): boolean =>
  GLOBAL_MODIFIED_ACCELERATORS.some((accelerator) => matchesAccelerator(accelerator, press, mac));

// 메뉴 항목 이름: 입력이 더 필요한 명령은 말줄임표 ("설정…", "폴더 열기…")
export const menuLabelOf = (id: ShortcutId): string => {
  const shortcut: Shortcut = SHORTCUTS[id];
  return shortcut.menuToggle ?? (shortcut.opensMore ? `${shortcut.label}…` : shortcut.label);
};

/**
 * 단축키 묶음 (단일 원천): 앱 메뉴(파일·보기·대화)와 설정 › 단축키가 같은 순서·같은 묶음으로 보임
 * 맥락 전용 키(메뉴에 없는 것)도 함께 두어 설정에선 어디서 쓰는지 표시
 */
export const SHORTCUT_GROUPS: readonly { readonly label: string; readonly ids: readonly ShortcutId[] }[] = [
  {
    label: "파일",
    ids: [
      "window.new",
      "chat.new",
      "workspace.openFolder",
      "file.quickOpen",
      "file.save",
      "editor.markdownPreview",
      "editor.toggleTabFocus",
      "editor.gotoLine",
      "editor.nextProblem",
      "file.closeTab",
      "window.close",
    ],
  },
  {
    label: "작업 공간",
    ids: [
      "workspace.new",
      "view.workspaces",
      "workspace.switcher",
      "workspace.next",
      "workspace.prev",
      "workspace.nextAttention",
      "workspace.goto1",
      "workspace.goto2",
      "workspace.goto3",
      "workspace.goto4",
      "workspace.goto5",
      "workspace.goto6",
      "workspace.goto7",
      "workspace.goto8",
      "workspace.goto9",
      "workspace.rename",
      "workspace.note",
      "workspace.syncBase",
      "workspace.merge",
      "workspace.reveal",
      "workspace.detach",
      "workspace.archive",
      "workspace.remove",
    ],
  },
  {
    label: "보기",
    ids: [
      "palette.open",
      "view.explorer",
      "view.search",
      "view.git",
      "view.sessions",
      "view.rssh",
      "view.overview",
      "view.uiMode",
      "preview.pick",
      "preview.toggleChat",
      "view.problems",
      "view.toggleSide",
      "view.toggleReview",
      "view.focusChat",
      "view.layoutBalanced",
      "view.layoutReview",
      "view.resetLayout",
      "view.toggleTerminal",
      "view.zoomIn",
      "view.zoomOut",
      "view.zoomReset",
      "usage.dashboard",
    ],
  },
  {
    label: "대화",
    ids: [
      "chat.focusComposer",
      "chat.focusPending",
      "chat.selectModel",
      "chat.compactView",
      "chat.find",
      "chat.interrupt",
      "chat.rewind",
      "chat.cyclePermissionMode",
      "chat.permissionRules",
      "chat.addMemory",
      "git.reviewPr",
    ],
  },
  {
    label: "탐색기",
    ids: ["explorer.rename", "explorer.trash", "explorer.copyPath", "explorer.copyRelativePath", "explorer.attach"],
  },
  { label: "대화 목록", ids: ["sessions.rename", "sessions.archive"] },
  {
    label: "Git",
    ids: [
      "git.commit",
      "git.stageAll",
      "git.commitMessage",
      "git.generateMessage",
      "git.push",
      "git.pull",
      "git.pullRequest",
      "ship.next",
    ],
  },
  { label: "앱", ids: ["app.settings", "app.focusNotifications", "ts.restart", "claude.loginTerminal"] },
  {
    label: "ponytail",
    ids: [
      "ponytail.levelOff",
      "ponytail.levelLite",
      "ponytail.levelFull",
      "ponytail.levelUltra",
      "ponytail.review",
      "ponytail.audit",
      "ponytail.debt",
      "ponytail.board",
      "ponytail.install",
      "ponytail.enable",
      "ponytail.disable",
    ],
  },
];

// 맥락 전용 키의 쓰는 곳 (설정 › 단축키 보조 문구)
export const SCOPE_NOTE: Readonly<Partial<Record<ShortcutScope, string>>> = {
  composer: "입력창에서",
  git: "Git 패널에서",
  editor: "편집기에서",
  chat: "대화에서",
  explorer: "탐색기에서",
  sessions: "대화 목록에서",
  palette: "명령 팔레트에서",
};
