import { type BaseWindow, Menu, type MenuItemConstructorOptions, app } from "electron";
import {
  SHORTCUTS,
  SHORTCUT_GROUPS,
  type Shortcut,
  type ShortcutId,
  menuLabelOf,
  toAccelerator,
} from "#shared/shortcuts.mts";
import { type ViewState, viewChecksOf } from "#shared/domain/view-state.mts";

// 메뉴 그룹별 항목 (SHORTCUTS의 menu: true 항목만)
// 앱 메뉴 묶음: 단축키 묶음(SHORTCUT_GROUPS)에서 파일·보기·대화의 메뉴 항목만 (설정 › 단축키와 같은 순서)
const MENU_GROUPS: readonly { readonly label: string; readonly ids: readonly ShortcutId[] }[] = SHORTCUT_GROUPS.filter(
  (group) => ["파일", "작업 공간", "보기", "대화"].includes(group.label),
).map((group) => ({ label: group.label, ids: group.ids.filter((id) => SHORTCUTS[id].menu) }));

// 메뉴 명령 전송: target은 메뉴를 누를 때 포커스한 창 (명령을 받을 창)
type SendCommand = (command: ShortcutId, target: BaseWindow | undefined) => void;

// 단축키 → 메뉴 항목 (첫 번째 키만 accelerator)
const toMenuItem = (id: ShortcutId, send: SendCommand): MenuItemConstructorOptions => {
  const [chord] = SHORTCUTS[id].keys;
  const accelerator = chord ? toAccelerator(chord) : null;
  // id: 테스트에서 메뉴 항목을 찾아 실행 (합성 키 입력은 메뉴 단축키를 거치지 않음)
  return {
    id,
    label: menuLabelOf(id),
    // 켜고 끄는 항목은 체크 표시 (상태는 applyViewChecks가 포커스한 창 기준으로 맞춤)
    ...((SHORTCUTS[id] as Shortcut).menuToggle ? { type: "checkbox" as const, checked: false } : {}),
    ...(accelerator ? { accelerator } : {}),
    click: (_item, target) => send(id, target),
  };
};

/**
 * 앱 메뉴 생성: 클릭·단축키는 menu.command로 Renderer에 전달 (ARCH 11.3)
 * @param send - Renderer로 명령 전송 (포커스한 창)
 * @param openLogs - 도움말 > 로그 폴더 열기
 */
export const buildAppMenu = (send: SendCommand, openLogs?: () => void): Menu =>
  Menu.buildFromTemplate([
    {
      label: app.name,
      // 표준 항목도 한국어 (role 기본 이름은 영어라 "파일·보기" 옆에 "Hide Others"가 섞였음, macOS 한국어 메뉴 이름)
      submenu: [
        { role: "about", label: `${app.name}에 관하여` },
        { type: "separator" },
        toMenuItem("app.settings", send),
        { type: "separator" },
        { role: "services", label: "서비스" },
        { type: "separator" },
        { role: "hide", label: `${app.name} 가리기` },
        { role: "hideOthers", label: "기타 가리기" },
        { role: "unhide", label: "모두 보기" },
        { type: "separator" },
        { role: "quit", label: `${app.name} 종료` },
      ],
    },
    // 보기 메뉴 끝에 전체 화면 (HIG 표준 보기 메뉴, ⌃⌘F)
    ...MENU_GROUPS.map(({ label, ids }) => ({
      label,
      submenu: [
        ...ids.map((id) => toMenuItem(id, send)),
        ...(label === "보기"
          ? [{ type: "separator" as const }, { role: "togglefullscreen" as const, label: "전체 화면 시작" }]
          : []),
      ],
    })),
    // 편집: role 동작(⌘Z·⌘C 등)은 그대로, 이름만 macOS 한국어
    {
      label: "편집",
      submenu: [
        { role: "undo", label: "실행 취소" },
        { role: "redo", label: "실행 복귀" },
        { type: "separator" },
        { role: "cut", label: "오려두기" },
        { role: "copy", label: "복사하기" },
        { role: "paste", label: "붙여넣기" },
        { role: "pasteAndMatchStyle", label: "붙여넣고 스타일 일치시키기" },
        { role: "delete", label: "삭제" },
        { role: "selectAll", label: "모두 선택" },
      ],
    },
    // 기본 윈도우 메뉴의 "닫기 ⌘W"는 파일 메뉴의 탭 닫기와 겹쳐 뺌 (창 목록은 role "window"가 붙임)
    {
      role: "window",
      label: "윈도우",
      submenu: [
        { role: "minimize", label: "최소화" },
        { role: "zoom", label: "확대/축소" },
        { type: "separator" },
        { role: "front", label: "모두 앞으로 가져오기" },
      ],
    },
    ...(openLogs
      ? [
          {
            role: "help" as const,
            label: "도움말",
            submenu: [{ id: "app.openLogs", label: "로그 폴더 열기", click: openLogs }],
          },
        ]
      : []),
  ]);

/**
 * 보기 메뉴 체크 표시를 창 상태에 맞춤 (포커스가 바뀌거나 상태가 바뀔 때)
 * @param menu - 앱 메뉴 (없으면 무시)
 */
export const applyViewChecks = (menu: Menu | null, state: ViewState): void =>
  viewChecksOf(state).forEach(([id, checked]) => {
    const item = menu?.getMenuItemById(id);
    item && (item.checked = checked);
  });

// 창을 닫는 명령 (탭 닫기는 닫을 탭이 없으면 창)
const CLOSE_COMMANDS: ReadonlySet<ShortcutId> = new Set(["file.closeTab", "window.close"]);

/**
 * 메인 창이 아닌 창(설정 창)에서 닫기 명령을 눌렀는지: 그 창을 직접 닫아야 함
 * @param mainId - 대상이 메인 창이면 그 id, 아니면 null
 */
export const closesWindowItself = (
  command: ShortcutId,
  target: BaseWindow | undefined,
  mainId: number | null,
): boolean => CLOSE_COMMANDS.has(command) && target !== undefined && mainId === null;

// 메인 창이 아닌 곳에서도 그대로 처리하는 명령 (설정 창 열기·새 창·닫기)
const ANY_WINDOW_COMMANDS: ReadonlySet<ShortcutId> = new Set(["app.settings", "window.new", ...CLOSE_COMMANDS]);

/**
 * 설정 창에서 누른 메인 창 명령(⌘K·⌘L·보기 전환 등): 결과가 보이게 마지막 메인 창을 앞으로
 * (그대로 보내면 설정 창 뒤의 메인 창에서 일어나 아무 일도 없어 보였음)
 */
export const bringsMainForward = (
  command: ShortcutId,
  target: BaseWindow | undefined,
  mainId: number | null,
): boolean => !ANY_WINDOW_COMMANDS.has(command) && target !== undefined && mainId === null;
