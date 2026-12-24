import { useEffect, useState } from "react";
import { dateText } from "#shared/domain/time-text.mts";
import type { ProjectConfig, ProjectConfigPatch } from "#shared/domain/config.mts";
import { Button } from "../../components/ui/Button.tsx";
import { PathText } from "../../components/ui/PathText.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { SettingsGroup, SettingsFootnote } from "./SettingsParts.tsx";
import type { SectionProps } from "./SettingsSections.tsx";

const nameOf = (root: string): string => root.split("/").filter(Boolean).at(-1) ?? root;
// 2026. 10. 19.

const updateProject = async (root: string, patch: ProjectConfigPatch): Promise<boolean> =>
  hasAdeBridge() ? (await window.ade.invoke("project.update", { root, patch })).ok : false;

// 한 줄: 이름 · 경로(모노) · 보조 글 · 오른쪽 동작
const ProjectRow: React.FC<{
  readonly root: string;
  readonly detail: React.ReactNode;
  readonly children: React.ReactNode;
}> = ({ root, detail, children }) => (
  <div data-component="ProjectRow" className="group flex min-h-control-lg items-center gap-stack-lg px-inset-card py-3">
    <div className="flex min-w-0 flex-1 flex-col gap-px">
      <span className="truncate text-body text-fg">{nameOf(root)}</span>
      {/* 같은 이름 폴더를 가르는 건 끝쪽 상위 폴더라 앞을 줄임 */}
      <PathText path={root} className="font-mono text-callout text-fg-tertiary" />
      {detail && <span className="text-callout text-fg-secondary">{detail}</span>}
    </div>
    {children}
  </div>
);

/**
 * 설정 › 신뢰한 폴더 (목업 12-07, WS-03): 신뢰한 프로젝트를 확인·해제. 작업 공간별 기억한 대화 설정은 설정 › 작업 공간 (목업 12-17)
 * 해제는 되돌릴 수 있어 확인 대화상자 없이 실행하고 그 행에서 바로 되돌리기
 */
export const ProjectsSection: React.FC<SectionProps> = ({ config, reload }) => {
  // 방금 해제한 프로젝트 (목록에서 바로 사라지지 않고 되돌리기를 보여 줌)
  const [revoked, setRevoked] = useState<Readonly<Record<string, ProjectConfig>>>({});
  // 날짜 표기 기준 (올해면 연도 생략): 렌더마다 시계를 읽지 않게 열 때 한 번
  const [now] = useState(() => Date.now());
  const projects = Object.entries(config.projects);
  const trusted = [
    ...projects.filter(([, project]) => project.trusted),
    ...Object.entries(revoked).filter(([root]) => !config.projects[root]?.trusted),
  ].toSorted(([a], [b]) => nameOf(a).localeCompare(nameOf(b)));
  const refresh = (): void => void reload?.();
  // 신뢰·기억은 메인 창에서 바뀜 (앱 설정 알림에 실리지 않음): 이 화면을 열 때·창으로 돌아올 때 다시 읽음
  useEffect(() => {
    void reload?.();
    const onFocus = (): void => void reload?.();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);
  const revoke = async (root: string, project: ProjectConfig): Promise<void> => {
    (await updateProject(root, { trusted: false, trustHash: null })) &&
      setRevoked((current) => ({ ...current, [root]: project }));
    refresh();
  };
  const restore = async (root: string): Promise<void> => {
    const before = revoked[root];
    (await updateProject(root, { trusted: true, trustHash: before?.trustHash ?? null })) &&
      setRevoked((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== root)));
    refresh();
  };
  return (
    <>
      {/* 폴더 단위 보안 목록 (저장소·작업 공간 폴더가 섞임) — 신뢰는 여기 한 곳에서만 바꿈 (목업 12-E) */}
      <SettingsGroup>
        {trusted.length === 0 ? (
          <p className="px-inset-card py-3 text-callout text-fg-secondary">
            신뢰한 폴더가 없습니다. 처음 여는 폴더에 hooks·MCP·Claude 설정 파일이 있으면 신뢰할지 묻습니다.
          </p>
        ) : (
          trusted.map(([root, project]) =>
            revoked[root] && !config.projects[root]?.trusted ? (
              <ProjectRow key={root} root={root} detail="신뢰를 해제했습니다. 다음에 열 때 다시 묻습니다.">
                <Button variant="secondary" onClick={() => void restore(root)}>
                  되돌리기
                </Button>
              </ProjectRow>
            ) : (
              <ProjectRow
                key={root}
                root={root}
                detail={project.trustedAt === null ? null : `${dateText(project.trustedAt, now)}에 신뢰함`}
              >
                <Button variant="secondary" onClick={() => void revoke(root, project)}>
                  신뢰 해제
                </Button>
              </ProjectRow>
            ),
          )
        )}
      </SettingsGroup>
      <SettingsFootnote>
        신뢰를 해제해도 이미 열려 있는 창의 hooks·MCP는 바로 멈추지 않고, 다음에 열 때부터 적용됩니다.
      </SettingsFootnote>
    </>
  );
};
