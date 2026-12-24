# M0 기술 검증 스파이크

IMPLEMENTATION_PLAN.md 6장. **버리는 코드**이며 앱 빌드·린트·포맷 대상이 아닙니다.

- 실행: `npx tsx spikes/<이름>.mts` (시스템 Node 22.14는 `.mts`를 바로 실행하지 못함)
- 녹화: `spikes/.recordings/`(git 제외)에 JSONL로 저장 → 선별·정리(`spikes/lib/sanitize.mts`)해 `src/hosts/agent/__fixtures__/`로 옮김 (S12)
- 결과: [docs/spikes/M0-results.md](../docs/spikes/M0-results.md), 설계를 바꾸는 결정은 [docs/adr/](../docs/adr/)
- 실제 구독 계정을 호출하는 스파이크(S1~S9, S12, S13)는 **사용자 승인 후** 실행합니다 (한도 소모)
- `pathToClaudeCodeExecutable`은 `which claude` 결과, `env`에서 `ANTHROPIC_API_KEY` 제거
