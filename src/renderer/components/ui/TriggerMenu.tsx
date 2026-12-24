import { useEffect, useRef } from "react";
import { matchRange } from "#shared/domain/skill.mts";
import { cn } from "../../lib/cn.mts";
import { ResultCount } from "./ResultCount.tsx";

export type TriggerMenuItem = {
  readonly id: string;
  readonly label: string;
  // 이름 앞 흐린 글자 ("/", "superpowers:")
  readonly prefix?: string;
  // 행 둘째 줄 (파일 경로처럼 짧은 글)
  readonly description?: string;
  // 선택했을 때만 아래 상세 영역에 보이는 글 (스킬 설명처럼 긴 글)
  readonly detail?: string;
  // 인자 형식 등 오른쪽 보조 글자 (mono)
  readonly hint?: string;
  readonly badge?: string;
  // 이름 앞 아이콘 (@ 파일 메뉴의 파일·폴더)
  readonly icon?: React.ReactNode;
  // 같은 section이 이어지면 한 그룹 (제목 표시)
  readonly section?: string;
};

type TriggerMenuProps = {
  // 입력창의 aria-controls·aria-activedescendant가 가리키는 id
  readonly id: string;
  readonly label: string;
  readonly items: readonly TriggerMenuItem[];
  readonly activeIndex: number;
  // 일치 글자 강조용 검색어
  readonly query?: string;
  readonly onSelect: (index: number) => void;
  readonly onHover: (index: number) => void;
  // 목록 아래 한 줄 안내 (예: 나머지 명령은 첫 메시지 뒤에 불러옴)
  readonly footer?: React.ReactNode;
};

// 항목 DOM id (aria-activedescendant)
export const triggerOptionId = (menuId: string, index: number): string => `${menuId}-option-${index}`;

const detailIdOf = (menuId: string): string => `${menuId}-detail`;

// 일치 구간만 강조
const Highlight: React.FC<{ readonly text: string; readonly query: string; readonly className: string }> = ({
  text,
  query,
  className,
}) => {
  const range = matchRange(text, query);
  return range ? (
    <>
      {text.slice(0, range[0])}
      <mark className={cn("bg-transparent", className)}>{text.slice(range[0], range[1])}</mark>
      {text.slice(range[1])}
    </>
  ) : (
    <>{text}</>
  );
};

type Group = {
  readonly section: string | undefined;
  readonly entries: readonly (readonly [TriggerMenuItem, number])[];
};

// 이웃한 같은 section 항목을 한 그룹으로 (index는 전체 목록 기준 유지)
const groupOf = (items: readonly TriggerMenuItem[]): readonly Group[] =>
  items.reduce<readonly Group[]>((groups, item, index) => {
    const last = groups.at(-1);
    return last && last.section === item.section
      ? [...groups.slice(0, -1), { ...last, entries: [...last.entries, [item, index] as const] }]
      : [...groups, { section: item.section, entries: [[item, index] as const] }];
  }, []);

/**
 * 입력창 트리거 메뉴 (/ 스킬, @ 파일, UX 2): 포커스는 입력창에 두고 aria-activedescendant로 탐색 (ARCH 9.3)
 * description이 있으면 2줄 행, 없으면 1줄 행. 선택은 둥근 채움 하이라이트, section이 있으면 listbox > group으로 묶음
 * 선택 항목에 detail이 있으면 아래 상세 영역에 (최대 2줄)
 */
export const TriggerMenu: React.FC<TriggerMenuProps> = ({
  id,
  label,
  items,
  activeIndex,
  query = "",
  onSelect,
  onHover,
  footer,
}) => {
  const detail = items[activeIndex]?.detail;
  const listRef = useRef<HTMLUListElement>(null);
  // 키보드로 옮긴 항목이 보이도록
  useEffect(() => {
    listRef.current?.querySelector(`#${CSS.escape(triggerOptionId(id, activeIndex))}`)?.scrollIntoView({
      block: "nearest",
    });
  }, [id, activeIndex]);

  const option = ([item, index]: readonly [TriggerMenuItem, number]): React.ReactNode => {
    const active = index === activeIndex;
    return (
      <li
        key={item.id}
        id={triggerOptionId(id, index)}
        role="option"
        aria-selected={active}
        aria-describedby={active && item.detail ? detailIdOf(id) : undefined}
        // 입력창 포커스 유지 (mousedown 기본 동작이 포커스를 가져감)
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onSelect(index)}
        onMouseMove={() => !active && onHover(index)}
        className={cn(
          "flex shrink-0 cursor-default flex-col justify-center rounded-md px-4 py-1",
          item.description ? "min-h-(--trigger-row-h)" : "min-h-(--trigger-row-compact-h)",
          active && "bg-accent-subtle",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {item.icon}
          <span className="min-w-0 truncate text-headline text-fg">
            {item.prefix && <span className="font-regular text-fg-tertiary">{item.prefix}</span>}
            <Highlight text={item.label} query={query} className="text-accent" />
          </span>
          {item.badge && <span className="shrink-0 text-caption text-fg-tertiary">{item.badge}</span>}
          <span className="flex-1" />
          {item.hint && (
            <span className="max-w-1/2 shrink-0 truncate font-mono text-caption text-fg-tertiary">{item.hint}</span>
          )}
        </span>
        {item.description && (
          <span className="line-clamp-2 text-callout text-fg-secondary">
            <Highlight text={item.description} query={query} className="font-semibold text-fg" />
          </span>
        )}
      </li>
    );
  };

  return (
    <div
      data-component="TriggerMenu"
      className="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-(--trigger-menu-max-h) flex-col overflow-hidden rounded-lg popover-solid"
    >
      <ResultCount count={items.length} query={query} />
      <ul
        ref={listRef}
        id={id}
        role="listbox"
        aria-label={label}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2"
      >
        {groupOf(items).map((group, groupIndex) =>
          group.section ? (
            <li key={`${group.section}-${groupIndex}`} role="presentation">
              <div aria-hidden className="px-4 pt-2 pb-1 text-caption text-fg-tertiary">
                {group.section}
              </div>
              <ul role="group" aria-label={group.section} className="flex flex-col">
                {group.entries.map(option)}
              </ul>
            </li>
          ) : (
            group.entries.map(option)
          ),
        )}
      </ul>
      {detail && (
        <div data-component="TriggerMenuDetail" className="shrink-0 border-t border-separator px-4 py-2">
          <p id={detailIdOf(id)} className="line-clamp-2 text-caption text-fg-secondary">
            {detail}
          </p>
        </div>
      )}
      {footer && (
        <p
          data-component="TriggerMenuFooter"
          className="shrink-0 border-t border-separator px-4 py-2 text-caption text-fg-tertiary"
        >
          {footer}
        </p>
      )}
    </div>
  );
};
