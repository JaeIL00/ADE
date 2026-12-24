// 요청에 나열할 충돌 파일 상한 (넘으면 개수만)
const MAX_PATHS = 50;

/**
 * 병합 충돌 해결 요청: 새 대화의 첫 사용자 메시지
 * 먼저 어느 브랜치를 pull 받았는지 사용자에게 물음 (들어온 쪽 판단 기준)
 * 앱은 충돌을 직접 고치지 않고 Claude Code가 파일을 읽고 고침. 해결한 파일만 stage해 남은 충돌이 보이게 하고, 커밋은 사용자가 검토 후 직접
 * @param paths - 충돌 파일 경로 (프로젝트 기준)
 */
export const buildConflictRequest = (paths: readonly string[]): string => {
  const shown = paths.slice(0, MAX_PATHS).map((path) => `- ${path}`);
  const rest = paths.length - shown.length;
  return [
    `Git 병합 충돌이 난 파일 ${paths.length}개를 해결해 주세요.`,
    ["충돌 파일:", ...shown, ...(rest > 0 ? [`- … 외 ${rest}개 파일`] : [])].join("\n"),
    [
      "진행 방법:",
      "0. 파일을 고치기 전에 먼저 AskUserQuestion 도구로 '어느 브랜치의 소스 코드를 pull(병합) 받았는지' 저에게 물어보고 답을 기다리세요. 그 브랜치가 들어온 쪽 변경이라는 걸 기준으로 양쪽 의도를 판단하세요.",
      "1. `git status`로 진행 중인 작업(merge·rebase·cherry-pick)을 확인하고, 각 파일의 충돌 표시(<<<<<<<, =======, >>>>>>>)를 읽어 양쪽 변경의 의도를 파악하세요.",
      "2. 두 변경을 모두 살리는 방향으로 합치세요. 한쪽을 버려야 하면 어느 쪽을 왜 버렸는지 알려 주세요.",
      "3. 충돌 표시를 모두 지운 뒤, 타입 체크나 관련 테스트가 있으면 실행해 확인하세요.",
      "4. 충돌을 다 해결한 파일은 `git add`로 stage하세요. 아직 해결 못 한 파일은 stage하지 마세요. 커밋, `merge --continue`, `rebase --continue`도 실행하지 마세요. 제가 검토한 뒤 직접 합니다.",
      "5. 끝나면 파일별로 어떻게 합쳤는지 짧게 정리해 주세요.",
    ].join("\n"),
  ].join("\n\n");
};
