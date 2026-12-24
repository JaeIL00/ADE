import { useQuery } from "@tanstack/react-query";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { useEffect, useState } from "react";
import {
  MODEL_FAMILIES,
  type ModelFamily,
  type UsageDay,
  type UsageReport,
  axisMax,
  cacheReadRatio,
  formatTokens,
  periodStart,
} from "#shared/domain/usage-report.mts";
import {
  type CommitLines,
  type HabitReport,
  type HabitWeek,
  aiShareOf,
  committedIn,
  weekStartsOf,
  weeklySharesOf,
} from "#shared/domain/usage-habits.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { Button } from "../../components/ui/Button.tsx";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { useUsageTabStore } from "../../stores/usage-tab.mts";
import type { AgentClient } from "../chat/use-chat-controller.mts";
import { dayAxisLabels, dayLabelOf, dayTitleOf, tipSideOf } from "./daily-axis.mts";

// workspace·root: 열린 작업 공간 (작업 습관의 AI 작성 비중 분모, HB-03)
type UsageDashboardProps = {
  readonly client: AgentClient | null;
  readonly workspace?: WorkspaceClient | null;
  readonly root?: string | null;
};

const DAYS_OPTIONS = [
  { value: "7", label: "7일" },
  { value: "30", label: "30일" },
] as const;

// 막대 색 (목업 11-08): Opus accent · Sonnet info · Haiku tertiary · 기타 separator-strong
const FAMILY_COLOR: Readonly<Record<ModelFamily, string>> = {
  Opus: "bg-accent",
  Sonnet: "bg-info",
  Haiku: "bg-fg-tertiary",
  기타: "bg-separator-strong",
};

// 모델 색 표식: 범례·툴팁·모델별 표가 같은 8px 원 (예전엔 6px 사각 · 4px · 6px 원으로 제각각)
const ModelSwatch: React.FC<{ readonly family: ModelFamily }> = ({ family }) => (
  <span data-model-swatch className={cn("size-4 shrink-0 rounded-full", FAMILY_COLOR[family])} />
);

// y축 눈금 단위 (0.4M, 30일·적은 사용량이면 작게)
const stepOf = (max: number): number =>
  max > 2_000_000 ? 1_000_000 : max > 400_000 ? 400_000 : max > 100_000 ? 100_000 : 20_000;

const percentText = (ratio: number): string => `${Math.round(ratio * 100)}%`;
const timeText = (ms: number): string =>
  new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

// 요약 카드 (값은 고정폭 숫자, 설명은 한 줄). skeleton: 같은 구조에 빈 글로 자리만 — 결과가 와도 높이가 그대로
const StatCard: React.FC<{
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly skeleton?: boolean;
}> = ({ label, value, detail, skeleton = false }) => (
  <div
    data-component={skeleton ? "StatCardSkeleton" : "StatCard"}
    {...(skeleton ? { "data-skeleton": "" } : {})}
    className={cn(
      "flex min-w-0 flex-col gap-1 rounded-lg border p-inset-card",
      skeleton ? "border-transparent text-transparent" : "border-separator",
    )}
  >
    <span className={cn("truncate text-caption", !skeleton && "text-fg-secondary")}>{label}</span>
    <span className={cn("text-title-1 numeric", !skeleton && "text-fg")}>{value}</span>
    <span className={cn("truncate text-caption", !skeleton && "text-fg-tertiary")}>{detail}</span>
  </div>
);

// 막대 hover 툴팁 (목업 11-08 ChartTooltip): 날짜 · 모델별 값 · 합계 — 막대 옆 12px, 오른쪽 절반 막대는 왼쪽에
const ChartTooltip: React.FC<{
  readonly day: UsageDay;
  readonly today: string | undefined;
  readonly style: React.CSSProperties;
}> = ({ day, today, style }) => (
  <div
    data-component="ChartTooltip"
    aria-hidden
    style={style}
    className="pointer-events-none absolute z-10 flex min-w-(--usage-tip-min-w) translate-y-1/2 flex-col gap-1 rounded-md px-4 py-3 text-caption whitespace-nowrap numeric glass-l3-sm"
  >
    <span className="font-semibold text-fg">{dayTitleOf(day.date, today)}</span>
    {(Object.entries(day.byModel) as [ModelFamily, number][])
      .filter(([, value]) => value > 0)
      .map(([family, value]) => (
        <span key={family} className="flex items-center gap-3 text-fg-secondary">
          <ModelSwatch family={family} />
          <span className="flex-1">{family}</span>
          {formatTokens(value)}
        </span>
      ))}
    <span className="mt-1 flex gap-3 border-t border-separator pt-2 font-semibold text-fg">
      <span className="flex-1">합계</span>
      {formatTokens(day.total)}
    </span>
  </div>
);

// 일별 토큰 · 모델별 누적 막대 (hover: 열 배경 + 툴팁에 모델별 값)
const DailyChart: React.FC<{ readonly days: readonly UsageDay[] }> = ({ days }) => {
  const max = Math.max(0, ...days.map((day) => day.total));
  const top = axisMax(max, stepOf(max));
  const today = days.at(-1)?.date;
  // 마우스가 올라간 막대 (툴팁)
  const [hovered, setHovered] = useState<number | null>(null);
  const hoveredDay = hovered === null ? undefined : days[hovered];
  return (
    <figure data-component="DailyTokenChart" className="flex flex-col gap-2">
      <figcaption className="flex items-center gap-4">
        <span className="flex-1 text-headline text-fg">일별 토큰</span>
        {/* 범례: 막대 색이 어느 모델인지 (표는 아래라 멀리 있음) — 기간에 쓴 모델만 */}
        {MODEL_FAMILIES.filter((family) => days.some((day) => day.byModel[family] > 0)).map((family) => (
          <span key={family} className="flex items-center gap-1 text-caption text-fg-secondary">
            <ModelSwatch family={family} />
            {family}
          </span>
        ))}
      </figcaption>
      {/* 플롯: 오른쪽 칸에 눈금 라벨, 절반·최대에 점선 — 막대 값을 눈으로 가늠 (예전엔 맨 아래 "0 · 최대"만) */}
      <div className="relative pr-(--usage-axis-w)">
        {[top, top / 2].map((value, index) => (
          <div
            key={value}
            data-component="ChartGridline"
            aria-hidden
            className="pointer-events-none absolute right-(--usage-axis-w) left-0 border-t border-dashed border-separator"
            style={{ top: `${index * 50}%` }}
          >
            <span className="absolute left-full -translate-y-1/2 pl-2 text-caption-2 text-fg-tertiary numeric">
              {formatTokens(value)}
            </span>
          </div>
        ))}
        <span
          data-component="ChartGridline"
          aria-hidden
          className="absolute right-0 bottom-0 w-(--usage-axis-w) translate-y-1/2 pl-2 text-caption-2 text-fg-tertiary numeric"
        >
          0
        </span>
        {/* relative: 점선(위치 지정)보다 나중에 그려 막대가 선을 덮음 */}
        <div className="relative flex h-(--usage-chart-h) items-end gap-1 border-b border-separator-strong">
          {days.map((day, index) => {
            const label = day.date === today ? "오늘" : dayLabelOf(day.date);
            const parts = (Object.entries(day.byModel) as [ModelFamily, number][]).filter(([, value]) => value > 0);
            return (
              <div
                key={day.date}
                role="img"
                aria-label={`${label} ${formatTokens(day.total)}${parts.map(([family, value]) => `, ${family} ${formatTokens(value)}`).join("")}`}
                onPointerEnter={() => setHovered(index)}
                onPointerLeave={() => setHovered((current) => (current === index ? null : current))}
                className={cn(
                  "group flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-t-xs",
                  hovered === index && "bg-hover",
                )}
              >
                {/* 오늘은 아직 집계 중이라 흐리게 */}
                <div
                  className={cn(
                    "flex w-full max-w-(--usage-bar-max-w) flex-col-reverse overflow-hidden rounded-t-xs",
                    day.date === today && "opacity-60",
                  )}
                  style={{ height: `${(day.total / top) * 100}%` }}
                >
                  {parts.map(([family, value]) => (
                    <div
                      key={family}
                      className={FAMILY_COLOR[family]}
                      style={{ height: `${(value / day.total) * 100}%` }}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {hovered !== null && hoveredDay && (
            <ChartTooltip
              day={hoveredDay}
              today={today}
              style={{
                // 막대 높이 근처, 위아래로 플롯을 벗어나지 않게
                bottom: `${Math.min(Math.max((hoveredDay.total / top) * 100, 25), 55)}%`,
                // 막대(칸 가운데, 최대 40px) 가장자리에서 12px — 7일은 칸이 넓어 칸 경계 기준이면 막대와 멀어짐
                ...(tipSideOf(hovered, days.length) === "left"
                  ? {
                      right: `calc(${100 - ((hovered + 0.5) / days.length) * 100}% + min(var(--usage-bar-max-w), ${100 / days.length}%) / 2 + 12px)`,
                    }
                  : {
                      left: `calc(${((hovered + 0.5) / days.length) * 100}% + min(var(--usage-bar-max-w), ${100 / days.length}%) / 2 + 12px)`,
                    }),
              }}
            />
          )}
        </div>
      </div>
      {/* 라벨은 막대 가운데에 두고 칸 밖으로 넘치게 (30일은 칸이 좁아 잘리면 "9/…"만 남음) */}
      <div
        data-component="DailyAxis"
        className="flex gap-1 pr-(--usage-axis-w) text-caption-2 text-fg-tertiary numeric"
      >
        {dayAxisLabels(
          days.map((day) => day.date),
          today,
        ).map((label, index) => (
          <span key={days[index]?.date ?? index} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
            {label}
          </span>
        ))}
      </div>
    </figure>
  );
};

// 모델별 비율: 100% 가로 막대 + 표
const ModelShare: React.FC<{ readonly report: UsageReport }> = ({ report }) => (
  <section data-component="ModelShare" className="flex flex-col gap-2">
    <h3 className="text-headline text-fg">모델별</h3>
    {/* 조각 사이 2px (목업 11-08) — 이웃한 모델 색이 맞붙어 경계가 흐려지지 않게 */}
    <div data-component="ModelRatioBar" className="flex h-(--usage-ratio-h) gap-1 overflow-hidden rounded-full">
      {report.models.map((model) => (
        <div
          key={model.family}
          className={FAMILY_COLOR[model.family]}
          style={{ width: `${(model.tokens / report.totals.tokens) * 100}%` }}
        />
      ))}
    </div>
    {/* 프로젝트별 표와 같은 문법: 열 머리 · 행 구분선 */}
    <table className="w-full text-callout">
      <thead className="text-caption text-fg-tertiary">
        <tr className="h-control-sm">
          <th className="text-left font-medium">모델</th>
          <th className="text-right font-medium">토큰</th>
          <th className="text-right font-medium">비율</th>
        </tr>
      </thead>
      <tbody>
        {report.models.map((model) => (
          <tr key={model.family} className="h-control-md border-t border-separator">
            {/* 칸 자체를 flex로 두면 표 칸의 세로 가운데 정렬이 깨져 이름만 위로 뜸 — 안쪽에서 묶음 */}
            <td>
              <span className="flex items-center gap-2">
                <ModelSwatch family={model.family} />
                {model.family}
              </span>
            </td>
            <td className="w-(--usage-col-w) text-right numeric">{formatTokens(model.tokens)}</td>
            <td className="w-(--usage-col-w) text-right text-fg-secondary numeric">
              {percentText(model.tokens / report.totals.tokens)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </section>
);

// 프로젝트별 표 (마지막 사용 시각은 행 툴팁)
type ProjectTableProps = {
  readonly report: UsageReport;
  readonly selected: string | null;
  readonly onSelect: (project: { readonly cwd: string; readonly name: string } | null) => void;
};

const ProjectTable: React.FC<ProjectTableProps> = ({ report, selected, onSelect }) => (
  <section data-component="ProjectUsageTable" className="flex flex-col gap-2">
    <h3 className="text-headline text-fg">프로젝트별</h3>
    <table className="w-full text-callout">
      <thead className="text-caption text-fg-tertiary">
        <tr className="h-control-sm">
          <th className="text-left font-medium">프로젝트</th>
          <th className="text-right font-medium">대화</th>
          <th className="text-right font-medium">토큰</th>
        </tr>
      </thead>
      <tbody>
        {report.projects.map((project) => {
          const active = project.cwd === selected;
          // 행을 누르면 그 프로젝트만 (다시 누르면 전체)
          const toggle = (): void => onSelect(active ? null : { cwd: project.cwd, name: project.name });
          return (
            <tr
              key={project.cwd}
              title={`${project.cwd}\n마지막 사용 ${new Date(project.lastUsed).toLocaleString("ko-KR")}`}
              onClick={toggle}
              className={cn(
                "h-control-md cursor-default border-t border-separator hover:bg-hover",
                active && "bg-selected-inactive hover:bg-selected-inactive",
              )}
            >
              <td className="max-w-0">
                {/* 키보드·읽기 프로그램: 이름이 필터 버튼 (행 클릭은 마우스 편의) */}
                <button
                  type="button"
                  aria-pressed={active}
                  aria-label={`${project.name}만 보기`}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggle();
                  }}
                  className="block w-full truncate rounded-xs text-left"
                >
                  {project.name}
                </button>
              </td>
              <td className="w-(--usage-col-w) text-right numeric">{project.sessions}</td>
              <td className="w-(--usage-col-w) text-right numeric">{formatTokens(project.tokens)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </section>
);

// 머리 필터 칩 (목업 11-08): 지금 어느 프로젝트만 보는지 + 눌러서 해제
const ProjectFilterChip: React.FC<{ readonly name: string; readonly onClear: () => void }> = ({ name, onClear }) => (
  <button
    type="button"
    data-component="ProjectFilterChip"
    aria-label={`프로젝트 필터 해제: ${name}`}
    onClick={onClear}
    className="flex h-control-sm max-w-(--usage-chip-max-w) items-center gap-2 rounded-full bg-accent-subtle px-4 text-caption text-fg hover:bg-hover"
  >
    <Icon concept="folder" size={12} className="shrink-0 text-fg-secondary" />
    <span className="truncate">{name}</span>
    <Icon concept="close" size={12} className="shrink-0 text-fg-secondary" />
  </button>
);

// 처음 집계 중 (목업 11-10): 카드·차트 자리를 스켈레톤으로 잡아 결과가 와도 흔들리지 않게 — 빨리 끝나면 보이지 않음
const UsageSkeleton: React.FC = () => (
  <DelayedLoading>
    <div data-component="UsageSkeleton" role="status" className="flex flex-col gap-stack-lg">
      <span className="sr-only">사용량 집계 중</span>
      <div className="grid grid-cols-3 gap-stack-md">
        {["tokens", "sessions", "cache"].map((key) => (
          <StatCard key={key} label={"\u00a0"} value={"\u00a0"} detail={"\u00a0"} skeleton />
        ))}
      </div>
      <div data-skeleton className="h-(--usage-chart-h) rounded-lg" />
    </div>
  </DelayedLoading>
);

// 기록이 없을 때 (목업 11-10): 무엇이 없는지 + 다음 동작 하나 (필터 해제 → 30일 → 새 대화 안내)
const UsageEmpty: React.FC<{
  readonly days: 7 | 30;
  readonly project: string | null;
  readonly onClearProject: () => void;
  readonly onWiden: () => void;
}> = ({ days, project, onClearProject, onWiden }) => (
  <EmptyState
    component="UsageEmpty"
    icon="chart"
    fill={false}
    title={
      project
        ? `최근 ${days}일 동안 ${project}에서 기록된 대화가 없습니다`
        : `최근 ${days}일 동안 기록된 대화가 없습니다`
    }
    // 출처(~/.claude/projects)는 바로 아래 각주가 늘 말하므로 여기선 다음 일만
    description="Claude와 대화하면 여기에 사용량이 쌓입니다."
    actions={
      project ? (
        <Button size="sm" variant="secondary" onClick={onClearProject}>
          모든 프로젝트 보기
        </Button>
      ) : days === 7 ? (
        <Button size="sm" variant="secondary" onClick={onWiden}>
          30일 보기
        </Button>
      ) : undefined
    }
  >
    {/* 30일에도 없으면 버튼 대신 단축키 안내 한 줄 (목업 11-10) — 설명 끝에 붙이면 키만 다음 줄로 떨어짐 */}
    {days === 30 && !project && (
      <p className="flex items-center gap-2 text-callout text-fg-secondary">
        새 대화 <Kbd shortcut="chat.new" />
      </p>
    )}
  </EmptyState>
);

// 주별 AI 작성 비중 꺾은선 (목업 21-08): 기준선 50%·80%는 옅은 점선, 경고 색 없음
// 주 hover → 떠 있는 툴팁 (그 주의 비중 · Claude 줄 · 내 커밋 줄 · 변경 설명)
const CHART_W = 640;
const CHART_H = 160;
const yOf = (share: number): number => CHART_H - share * (CHART_H - 10);
const weekLabelOf = (start: number, last: boolean): string =>
  last ? "이번 주" : `${new Date(start).getMonth() + 1}/${new Date(start).getDate()}주`;
const weekTitleOf = (start: number, last: boolean): string =>
  `${new Date(start).getMonth() + 1}월 ${new Date(start).getDate()}일 주${last ? " (이번 주)" : ""}`;

// 주 hover 툴팁 (목업 21-08): 비중이 없으면(내 커밋 0) "—"
const HabitTooltip: React.FC<{
  readonly week: HabitWeek;
  readonly share: number | null;
  readonly committed: number;
  readonly title: string;
  readonly style: React.CSSProperties;
}> = ({ week, share, committed, title, style }) => {
  const rows: readonly (readonly [string, string])[] = [
    ["AI 작성 비중", share === null ? "—" : percentText(share)],
    ["Claude 줄 · 내 커밋 줄", `${week.aiLines.toLocaleString("ko-KR")} · ${committed.toLocaleString("ko-KR")}`],
    ["변경 설명 요청", String(week.explains)],
  ];
  return (
    <div
      data-component="HabitTooltip"
      aria-hidden
      style={style}
      className="pointer-events-none absolute z-10 flex min-w-(--usage-tip-min-w) -translate-y-1/2 flex-col gap-1 rounded-md px-4 py-3 text-caption whitespace-nowrap numeric glass-l3-sm"
    >
      <span className="font-semibold text-fg">{title}</span>
      {rows.map(([label, value]) => (
        <span key={label} className="flex gap-3 text-fg-secondary">
          <span className="flex-1">{label}</span>
          <span className="text-fg">{value}</span>
        </span>
      ))}
    </div>
  );
};

const HabitTrend: React.FC<{
  readonly weeks: readonly HabitWeek[];
  readonly commits: readonly CommitLines[];
  readonly shares: readonly (number | null)[];
}> = ({ weeks, commits, shares }) => {
  const starts = weeks.map((week) => week.start);
  const [hovered, setHovered] = useState<number | null>(null);
  const xOf = (index: number): number => 40 + (index * (CHART_W - 60)) / Math.max(1, shares.length - 1);
  // 분모 0인 주에서 선을 끊음
  const segments = shares
    .map((share, index) => (share === null ? null : `${xOf(index)},${yOf(share)}`))
    .reduce<string[][]>(
      (acc, point) => (point === null ? [...acc, []] : [...acc.slice(0, -1), [...(acc.at(-1) ?? []), point]]),
      [[]],
    )
    .filter((points) => points.length > 1);
  return (
    <figure data-component="HabitTrendChart" className="flex flex-col gap-2">
      <figcaption className="flex items-center gap-4">
        <span className="flex-1 text-headline text-fg">주별 AI 작성 비중</span>
        <span className="text-caption text-fg-tertiary">최근 {shares.length}주</span>
      </figcaption>
      {/* 넓은 패널에서 글자·점이 함께 커지지 않게 원래 크기(CHART_W)까지만 */}
      <div className="relative w-full" style={{ maxWidth: CHART_W }} onMouseLeave={() => setHovered(null)}>
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H + 30}`}
          role="img"
          aria-label="주별 AI 작성 비중"
          className="w-full overflow-visible"
        >
          <line x1={40} y1={CHART_H} x2={CHART_W - 20} y2={CHART_H} className="stroke-separator" />
          {[0.5, 0.8].map((ref) => (
            <g key={ref}>
              <line
                x1={40}
                y1={yOf(ref)}
                x2={CHART_W - 20}
                y2={yOf(ref)}
                strokeDasharray="4 4"
                className="stroke-separator-strong"
              />
              <text x={0} y={yOf(ref) + 4} className="fill-fg-tertiary text-caption">{`${ref * 100}%`}</text>
            </g>
          ))}
          {segments.map((points) => (
            <polyline key={points[0]} points={points.join(" ")} fill="none" strokeWidth={2} className="stroke-accent" />
          ))}
          {shares.map((share, index) =>
            share === null ? null : (
              <circle
                key={starts[index]}
                cx={xOf(index)}
                cy={yOf(share)}
                r={4}
                strokeWidth={2}
                className={cn("stroke-accent", index === shares.length - 1 ? "fill-accent" : "fill-surface")}
              />
            ),
          )}
          {starts.map((start, index) => (
            <text
              key={start}
              x={xOf(index)}
              y={CHART_H + 22}
              textAnchor="middle"
              className="fill-fg-tertiary text-caption"
            >
              {weekLabelOf(start, index === starts.length - 1)}
            </text>
          ))}
          {/* 주마다 세로 띠 hit 영역 (점이 작아도 쉽게 올림) */}
          {starts.map((start, index) => (
            <rect
              key={`hit-${start}`}
              x={xOf(index) - (CHART_W - 60) / Math.max(1, starts.length - 1) / 2}
              y={0}
              width={(CHART_W - 60) / Math.max(1, starts.length - 1)}
              height={CHART_H}
              fill="transparent"
              onMouseEnter={() => setHovered(index)}
            />
          ))}
        </svg>
        {hovered !== null && weeks[hovered] && (
          <HabitTooltip
            week={weeks[hovered]}
            share={shares[hovered] ?? null}
            committed={committedIn(commits, weeks[hovered].start, weeks[hovered + 1]?.start)}
            title={weekTitleOf(weeks[hovered].start, hovered === weeks.length - 1)}
            style={{
              top: `${(yOf(shares[hovered] ?? 0) / (CHART_H + 30)) * 100}%`,
              // 오른쪽 절반은 점 왼쪽에 (일별 막대 툴팁과 같은 규칙)
              ...(xOf(hovered) > CHART_W / 2
                ? { right: `calc(${100 - (xOf(hovered) / CHART_W) * 100}% + 12px)` }
                : { left: `calc(${(xOf(hovered) / CHART_W) * 100}% + 12px)` }),
            }}
          />
        )}
      </div>
    </figure>
  );
};

/**
 * 작업 습관 구역 (HB-01, 목업 21-08·09): AI 작성 비중(추정) · 변경 설명 요청 + 주별 추세
 * AI 비중은 열린 작업 공간 기록 ÷ 그 저장소의 내 커밋 줄만 (결정 D3). 판정하지 않음 — 경고 색·목표선 없음
 */
const HabitSection: React.FC<{
  readonly habits: HabitReport;
  readonly rootHabits: HabitReport | null;
  // null: 저장소가 아님 · "noEmail": user.email이 없어 내 커밋을 모름 · undefined: 집계 중
  readonly commits: readonly CommitLines[] | "noEmail" | null | undefined;
  readonly days: 7 | 30;
  readonly now: number;
  readonly scopeName: string;
  // 다른 프로젝트를 고름 (열린 작업 공간이 아님)
  readonly otherProject: boolean;
  readonly onWiden: () => void;
}> = ({ habits, rootHabits, commits: authored, days, now, scopeName, otherProject, onWiden }) => {
  const commits = authored === "noEmail" ? null : authored;
  const committed = commits ? committedIn(commits, periodStart(now, days)) : 0;
  const ai = rootHabits?.aiLines ?? 0;
  const share = otherProject || !commits ? null : aiShareOf(ai, committed);
  const aiDetail = otherProject
    ? "열린 작업 공간에서만 계산합니다"
    : authored === "noEmail"
      ? "git user.email이 없어 내 커밋을 알 수 없습니다"
      : commits === null || rootHabits === null
        ? "Git 저장소가 아님"
        : commits === undefined
          ? "커밋 집계 중"
          : committed === 0
            ? `이 기간에 내가 커밋한 줄이 없습니다 · Claude ${ai.toLocaleString("ko-KR")}줄`
            : `Claude ${ai.toLocaleString("ko-KR")}줄 · 내 커밋 ${committed.toLocaleString("ko-KR")}줄`;
  const shares = rootHabits && commits && !otherProject ? weeklySharesOf(rootHabits.weeks, commits) : [];
  const empty = habits.aiLines === 0 && habits.explains === 0 && ai === 0;
  return (
    <section data-component="HabitSection" aria-labelledby="habit-title" className="flex flex-col gap-stack-md pt-4">
      <header className="flex items-baseline gap-4">
        <h3 id="habit-title" className="text-title-2 text-fg">
          작업 습관
        </h3>
        <span className="text-callout text-fg-secondary">
          {scopeName} · 지난 {days}일
        </span>
      </header>
      {empty ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-separator p-inset-dialog text-callout text-fg-secondary">
          이 기간에 Claude가 파일을 바꾼 기록이 없습니다
          {days === 7 && (
            <Button size="sm" variant="plain" onClick={onWiden}>
              30일 보기
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-stack-md">
          <div title="Claude 편집 도구가 쓴 줄 ÷ 내가 커밋한 추가 줄. 고친 뒤 커밋했거나 커밋 안 한 변경이 있어 추정값입니다">
            <StatCard label="AI 작성 비중 (추정)" value={share === null ? "—" : percentText(share)} detail={aiDetail} />
          </div>
          <StatCard label="변경 설명 요청" value={String(habits.explains)} detail="바뀐 코드를 이해하려고 물은 횟수" />
        </div>
      )}
      {shares.some((value) => value !== null) && rootHabits && (
        <HabitTrend weeks={rootHabits.weeks} commits={commits ?? []} shares={shares} />
      )}
      <p className="text-caption text-fg-tertiary">
        Claude 줄·변경 설명은 대화 기록에서, 내 커밋 줄은 열린 작업 공간의 git log(내 이메일, lock 파일·병합 커밋
        제외)에서 셉니다. 판정하지 않습니다.
      </p>
    </section>
  );
};

/**
 * 사용량 대시보드 (US-05, 목업 11-08): 검토 패널의 앱 전용 탭. 대화는 그대로 두고 옆에서 봄
 * 로컬 JSONL을 Agent Host가 집계 (바뀐 파일만 다시 읽음), 턴이 끝나면 다시 집계
 */
export const UsageDashboard: React.FC<UsageDashboardProps> = ({ client, workspace = null, root = null }) => {
  const days = useUsageTabStore((state) => state.days);
  const setDays = useUsageTabStore((state) => state.setDays);
  const project = useUsageTabStore((state) => state.project);
  const setProject = useUsageTabStore((state) => state.setProject);
  const query = useQuery({
    queryKey: ["usageReport", days, project?.cwd ?? null, root],
    enabled: client !== null,
    // 필터를 바꾸는 동안 이전 집계를 그대로 두어 화면이 "집계 중"으로 깜빡이지 않게
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const result = await client?.request("usage.report", { days, cwd: project?.cwd ?? null, root });
      return result?.ok ? result.value : Promise.reject(result?.error);
    },
  });
  const refetch = query.refetch;
  useEffect(
    () =>
      client?.onEvent((event) => {
        event.type === "turn.end" && void refetch();
      }),
    [client, refetch],
  );
  const report = query.data;
  // 작업 습관 분모: 추세 8주 첫 주부터의 내 커밋 (하루 단위 키로 다시 집계를 줄임)
  // 집계 시각 기준 (렌더 중 Date.now를 부르지 않음), 주 시작이라 다시 집계해도 키가 같음
  const since = report ? (weekStartsOf(report.generatedAt)[0] ?? 0) : null;
  const commits = useQuery({
    queryKey: ["authoredLines", root, since],
    enabled: workspace !== null && root !== null && since !== null,
    queryFn: async () => {
      const result = await workspace?.request("git.authoredLines", { since: since ?? 0 });
      return result?.ok ? result.value : Promise.reject(result?.error);
    },
  });
  const refetchCommits = commits.refetch;
  const ratio = report ? cacheReadRatio(report.totals) : null;
  const change = report && report.previousTokens > 0 ? report.totals.tokens / report.previousTokens - 1 : null;
  return (
    <div data-component="UsageDashboard" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-stack-lg px-inset-page py-stack-xl">
        <header className="flex items-center gap-2">
          <h2 className="text-title-1 text-fg">사용량</h2>
          {project && <ProjectFilterChip name={project.name} onClear={() => setProject(null)} />}
          <span className="flex-1" />
          <Segmented
            label="기간"
            size="sm"
            value={String(days) as "7" | "30"}
            onValueChange={(value) => setDays(value === "30" ? 30 : 7)}
            options={DAYS_OPTIONS}
          />
          {report && <span className="text-caption text-fg-tertiary numeric">{timeText(report.generatedAt)} 집계</span>}
          <IconButton
            icon="restart"
            label="다시 집계"
            loading={query.isFetching}
            onClick={() => {
              void refetch();
              void refetchCommits();
            }}
          />
        </header>
        {query.isError ? (
          <InlineError
            component="UsageError"
            message="사용량을 집계하지 못했습니다."
            detail={(query.error as { readonly message?: string } | null)?.message}
            onRetry={() => void refetch()}
            retrying={query.isFetching}
          />
        ) : !report ? (
          <UsageSkeleton />
        ) : report.totals.responses === 0 ? (
          <UsageEmpty
            days={days}
            project={project?.name ?? null}
            onClearProject={() => setProject(null)}
            onWiden={() => setDays(30)}
          />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-stack-md">
              <StatCard
                label="총 토큰"
                value={formatTokens(report.totals.tokens)}
                detail={
                  change === null
                    ? `입력 ${formatTokens(report.totals.input)} · 출력 ${formatTokens(report.totals.output)}`
                    : `직전 ${days}일보다 ${change >= 0 ? "+" : "−"}${percentText(Math.abs(change))}`
                }
              />
              <StatCard
                label="대화 수"
                value={String(report.totals.sessions)}
                detail={`응답 ${report.totals.responses.toLocaleString("ko-KR")}개`}
              />
              <StatCard
                label="캐시 읽기 비율"
                value={ratio === null ? "—" : percentText(ratio)}
                detail={`캐시 읽기 ${formatTokens(report.totals.cacheRead)}`}
              />
            </div>
            <DailyChart days={report.days} />
            <ModelShare report={report} />
            <ProjectTable report={report} selected={project?.cwd ?? null} onSelect={setProject} />
            <HabitSection
              habits={report.habits}
              rootHabits={report.rootHabits}
              commits={root === null ? null : commits.isError ? null : commits.data}
              days={days}
              now={report.generatedAt}
              scopeName={project?.name ?? "모든 프로젝트"}
              otherProject={project !== null && project.cwd !== root}
              onWiden={() => setDays(30)}
            />
          </>
        )}
        {/* 데이터 출처는 늘 (P5): 무엇을 세고 무엇을 빼는지 */}
        <p className="text-caption text-fg-tertiary">
          이 Mac의 Claude Code 대화 기록(~/.claude/projects)을 모아 셉니다. 토큰은 입력 + 출력이며 캐시 읽기는 따로
          셉니다. 다른 기기에서 쓴 양과 요금은 포함하지 않습니다.
        </p>
      </div>
    </div>
  );
};
