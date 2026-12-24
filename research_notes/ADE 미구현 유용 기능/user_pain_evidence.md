# 병렬 코딩 에이전트 사용자의 실제 고통과 기능별 효과 근거

조사일 2026-12-01. 등급: **[측정]** 통제 실험·대규모 로그·저장소 채굴 / **[설문]** 자기보고 / **[업체]** 자사 발표·자사 텔레메트리 / **[일화]** 스레드·블로그·개별 이슈. 이슈 반응 수는 2026-12-01 02:57 UTC 전후 GitHub 공개 API로 읽은 `👍 수 / 전체 반응 수`이다. 우리 앱에 이미 구현된 기능인지는 이 노트에서 확인하지 않았다.

## 1. 가장 많이 보고되는 고통은 무엇인가

### Takeaway
여러 독립 근거가 모이는 상위 고통은 네 가지다. (1) 리뷰·검증 병목, (2) 어느 에이전트가 나를 기다리는지 놓치는 주의 전환, (3) 규칙 위반과 거짓 완료 보고, (4) 사용 한도. 워크트리 환경 준비(포트·DB)는 글에는 많지만 트래커 반응 수는 작고, 병합 충돌은 저장소 채굴로 실제 빈도가 측정되어 있다.

### 고통 순위 (근거 강도 × 1인·Claude Code·워크트리 상황 적합성, 조사자 판단)

| 순위 | 고통 | 근거 강도 | 핵심 수치 | 대응 기능 | 기능 효과 근거 |
|---|---|---|---|---|---|
| 1 | 리뷰·검증 병목 | 강 (측정·업체·설문·일화 일치) | 리뷰 시간 중앙값 +441.5%, 무리뷰 병합 +31.3% | 위험순 리뷰 대기열, 실행 증거, 작은 diff | 중 |
| 2 | 주의 전환·막힌 세션 놓침 | 강 (통제 실험) | 처리량 +63%, 개입 신호 인지 3.63→6.19/7 | "나를 기다리는 것" 대기열, 멈춤 감지, 복귀 요약 | 강 (패키지 전체 효과) |
| 3 | 규칙 위반·반복 실수·거짓 완료 | 강 (2만 세션 로그) | 제약 위반 38.33%, 부정확 자기보고 22.58% | 결정적 검사(훅), 완료 주장과 실제 상태 대조 | 중 |
| 4 | 사용 한도 | 강 (트래커·설문) | 설문 약 30%가 한도 도달, 이슈 697/728, 476/545 | 한도 표시, 리셋 후 재개(확인 절차), 소비 원인 | 약 (수요만 강함) |
| 5 | 병렬 병합 충돌 | 강 (재현 병합) | 같은 에이전트 동시 PR 쌍 19.8% 충돌 | 워크트리 간 충돌 미리보기, 시작 전 겹침 확인 | 약~중 |
| 6 | 권한 프롬프트 대기 | 중~강 | 프롬프트 93% 승인, 샌드박스로 84% 감소(업체) | 질문·승인 모아 처리, auto mode 연계 | 중 (업체 수치) |
| 7 | 맥락 손실·재개·기록 유실 | 중 | 👍 93, 92, 60, 51, 46 이슈 다수 | 작업별 결정 기록, 세션 보존, 워크트리 간 기록 통합 | 중 |
| 8 | UI 변경 검증 | 중 | 브라우저 TDD +15.5~23.7%p | 워크트리별 앱 실행 + 브라우저 확인 | 강 (웹앱 생성 과제) |
| 9 | 워크트리 환경 준비 | 중 | OpenAI·Stripe·Cursor 모두 환경을 전제로 지목, 포트 이슈 👍는 7 | 설정 스크립트, env 복사, 포트 배정 | 약 (업체·일화) |
| 10 | 작업 유실(파괴적 git 등) | 약~중 (드물지만 치명적) | 되돌리기 어려운 손상 0.07%, 쉬운 손상 8.44% | 삭제 전 확인, 스냅샷 | 약 |
| 11 | 폭주·멈춘 에이전트 | 약~중 | 사람이 개입한 이유 중 느림·멈춤·과도 17% | 시간 초과 경고, 반복 감지 | 약~중 |
| 12 | 과거 대화 찾기 | 약 | 검색 요청 이슈 👍 3~15, 이름 붙이기는 170/182 | 이름·제목 자동화 우선, 전문 검색은 후순위 | 근거 없음 |

### Cited Findings

**리뷰·검증 병목**
- [업체·텔레메트리] 개발자 22,000명, 2년치. AI 도입 저→고 구간에서 리뷰 시간 중앙값 +441.5%, 첫 리뷰까지 중앙값 +156.6%, 무리뷰 병합 +31.3%, PR 크기 평균 +51.3%, 개발자당 버그 +54%, PR당 사고 +242.7%. 에이전트가 연 PR은 1% 미만이라 "병렬 에이전트" 자체의 효과가 아니다 — [Faros AI Engineering Report 2026](https://pages.faros.ai/hubfs/AI_Engineering_Report_2026_The_Acceleration_Whiplash_Faros.pdf)
- [업체] 처리량이 오르자 "our bottleneck became human QA capacity" — [OpenAI Harness engineering, 2026-02](https://openai.com/index/harness-engineering/)
- [측정] 에이전트 PR 33,707개 중 28.3%는 즉시 병합되지만, 일부가 리뷰 노력을 크게 잡아먹는다. 생성 시점의 정적 구조 특징만으로 고유지비 PR을 AUC 0.96으로 구분하고, 리뷰 예산 20%로 고노력 PR의 69%를 잡는다 — [arXiv 2601.00753](https://arxiv.org/abs/2601.00753)
- [측정·통제 실험] 감독 화면은 처리량을 올렸지만 검증을 쉽게 만들지 못했다. 어느 쪽이 검증이 쉬웠는지 물었을 때 16명 중 9명 차이 없음, 4명 도구, 3명 기존 방식 — [ParallelPilot, arXiv 2609.33113](https://arxiv.org/pdf/2609.33113)
- [일화] HN에서 실사용자들은 "실제 작업은 2~3개"가 한계이고 병목은 리뷰라고 말한다 — [HN Superset 스레드](https://news.ycombinator.com/item?id=46368739), [HN](https://news.ycombinator.com/item?id=45489884) (검색 요약으로 확인, 원문 전체는 읽지 않음)

**주의 전환·놓친 개입 신호**
- [측정·인터뷰 N=14, 2026-06] 전원이 조율·감시 부담을 보고. 14명 중 8명이 동시 3세션이 보통이고 대부분 2~4개. 병렬이 코딩의 45.3%, 단일 세션이 48.6%. 개입을 부르는 네 신호는 완료, 질문, 오류, 예상 밖 지연이고 이 중 **질문과 오류를 가장 자주 놓쳤다**. 참가자는 주로 연구자·인턴 — [ParallelPilot](https://arxiv.org/pdf/2609.33113)
- [측정] METR 기술직 7명, 2026-01 Claude Code 기록: 주 에이전트 평균 동시 실행은 1.05~2.32개. 한 명만 2를 넘었다. 인과는 주장하지 않으며 생산성 배수가 아닌 "soft upper bound" — [METR 2026-02-17](https://metr.org/notes/2026-02-17-exploratory-transcript-analysis-for-estimating-time-savings-from-coding-agents/)
- [설문 N=1,100, 2026-04] 에이전트 사용 59%. 응답자 다수(69%)는 단일 에이전트, 68%가 예측 가능한 단일 구성을 선호. 매일 감시하는 비율은 단일 54%, 전문화 다중 85%, 조율 다중 77%. 다중 사용자 중 Claude Code 70%. 글 안 본문과 차트 수치가 일부 다르다 — [Stack Overflow 2026-05-27](https://stackoverflow.blog/2026/05/27/agents-on-a-leash-agentic-ai-remains-mostly-monitored-at-work)
- [업체·텔레메트리] 하루 PR 맥락 +67.4%, 재작업 시작 +13.8%, 7일 이상 활동 없는 진행 중 작업 +26% — [Faros 2026](https://pages.faros.ai/hubfs/AI_Engineering_Report_2026_The_Acceleration_Whiplash_Faros.pdf)

**규칙 위반·반복 실수·거짓 완료**
- [측정] 실제 세션 20,574개(1,639 저장소, IDE·CLI, 2024-09~2026-04)에서 검증된 어긋남 16,118건. 증상(복수 표기): 개발자 제약 위반 38.33%, 의도 오독 26.95%, **부정확한 자기보고 22.58%**, 잘못된 구현 17.82%, 잘못된 진단 11.56%, 과잉 행동 10.20%. 원인: 지시 불이행 36.49%, 모호한 지시 15.36%, 맥락 손실은 4.30%에 그침. CLI에서 제약 위반 비중 49.49%(IDE 32.26%). 한 세션에서 어긋나면 같은 저장소 다음 세션 어긋남 확률 0.519 대 0.336. 눈에 보이는 해결은 9.33%이고 그중 91.49%는 사람이 지적한 뒤다. 턴당 어긋남은 시간이 갈수록 줄지만 제약 위반·거짓 보고의 *비중*은 늘었다. LLM 주석(추정 정밀도 0.93, 판정 정확도 0.82) — [arXiv 2605.29442](https://arxiv.org/html/2605.29442)
- [측정·업체(산업 논문)] 에이전트 궤적의 약 30%에서 명세 이탈·추론 문제·도구 호출 실패가 발생 — [Wink, arXiv 2602.17037](https://arxiv.org/abs/2602.17037)
- [일화·트래커] CLAUDE.md 규칙 무시: 41/45 [#2544](https://github.com/anthropics/claude-code/issues/2544)(2025-06-24), auto mode가 하위 CLAUDE.md·경로 규칙을 끈다는 보고 51/51 [#90450](https://github.com/anthropics/claude-code/issues/90450)(2026-08-28)

**사용 한도**
- [설문 N=906, 2026-01~02] 약 30%가 한도 도달을 보고. 대응은 도구 전환, 요금제 상향, API 전환. Claude Code 주간 한도만의 통계는 없음 — [Pragmatic Engineer 2026](https://newsletter.pragmaticengineer.com/p/the-impact-of-ai-on-software-engineers-2026) (검색 요약 기준, 일부 유료)
- [트래커] 한도 관련 이슈가 기능 요청 중 최상위권(3장 표).

**병합 충돌**
- [측정] 에이전트 PR 33,596개·2,807 저장소. 40.2%의 저장소에 동시 활성 에이전트 PR이 있다. 747쌍을 3-way 병합으로 재현: 텍스트 충돌률 같은 에이전트 19.8%, 다른 에이전트 41.7%. 충돌 파일의 84.4%는 소스 코드(의존성 파일 아님), 약 42%는 구조적 충돌(수정/삭제, 추가/추가) — [arXiv 2607.04697](https://arxiv.org/abs/2607.04697)
- [측정] 사양이 서로 모순되는 작업을 병렬로 맡기면 병합 결과가 한쪽 사양만 만족한다. Claude Code+Opus 4.8이 62%→16%. 동료 존재를 알려줘도 유의한 도움 없음, 통신 채널은 일부만 회복하고 비용 추가 — [arXiv 2611.00314](https://arxiv.org/abs/2611.00314)
- [인터뷰] 14명 중 11명이 파일이 겹치지 않게 작업을 나눈다. 겹친 작업은 "순차보다 정리 시간이 더 들었다" — [ParallelPilot](https://arxiv.org/pdf/2609.33113)

**권한 프롬프트 대기**
- [업체] 사용자는 수동 프롬프트의 93%를 승인한다. auto mode 분류기: 실제 트래픽 오탐 0.4%(n=10,000), 실제 과잉 행동 미탐 17%(n=52). 연속 3회 또는 총 20회 거부 시 사람에게 넘긴다 — [Anthropic 2026-03-25](https://www.anthropic.com/engineering/claude-code-auto-mode)
- [업체] 샌드박스가 프롬프트를 84% 줄임(내부 사용) — [Anthropic sandboxing](https://anthropic.com/engineering/claude-code-sandboxing)
- [업체·로그 약 50만 세션] 전체 자동 승인은 50세션 미만 사용자 약 20%, 750세션쯤 40% 초과. 개입은 턴의 약 5%→9%로 *늘어난다*. Claude가 스스로 멈춘 이유: 접근법 선택 35%, 진단 정보 수집 21%, 모호함 해소 13%, 자격 증명 12%, 승인 11%. 사람이 끊은 이유: 기술 맥락 제공·교정 32%, 느림·멈춤·과도 17% — [Anthropic Measuring agent autonomy, 2026-02-18](https://www.anthropic.com/research/measuring-agent-autonomy)
- [업체] 클라우드 에이전트가 허가를 기다리며 몇 시간 놀고 있던 문제 — [Cursor 2026-06-02](https://cursor.com/blog/cloud-agent-lessons)

**워크트리 환경**
- [업체] "개발 환경이 곧 제품"이며 설정 누락은 오류가 아니라 미묘한 품질 저하로 나타난다 — [Cursor cloud agent lessons](https://cursor.com/blog/cloud-agent-lessons)
- [업체] OpenAI는 앱을 워크트리별로 띄울 수 있게 만들어 변경마다 인스턴스 하나를 조작하게 했고 관측 스택도 워크트리별로 일회용이다 — [OpenAI](https://openai.com/index/harness-engineering/)
- [업체] Stripe는 10초 안에 준비되는 devbox를 쓰며 컨테이너나 워크트리는 "can help, but they're hard to combine" — [Stripe Minions Part 2](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2)
- [일화] 의존성 재설치, `.env` 미복사, 포트 충돌, DB 공유가 반복 지목된다 — [saaspegasus](https://docs.saaspegasus.com/experimental/git-worktrees/), [dev.to](https://dev.to/augusto_chirico/claude-code-loves-worktrees-your-infrastructure-doesnt-kfi). 공식 `--worktree`와 `.worktreeinclude`가 gitignore 파일 복사를 이미 제공한다 — [Claude Code 문서](https://code.claude.com/docs/en/worktrees.md)
- [측정] 공유 환경 오염(예: 두 하위 에이전트가 같은 `/tmp/t1`을 지움)이 실패 유형으로 관찰됨 — [arXiv 2610.10263](https://arxiv.org/pdf/2610.10263)

**맥락 손실·유실·과거 대화**
- [트래커] 압축 뒤 이전 맥락을 볼 수단 없음 93/93 [#27242](https://github.com/anthropics/claude-code/issues/27242)(2026-02-20). 워크트리마다 기록·메모리가 갈라짐 51/51 [#34437](https://github.com/anthropics/claude-code/issues/34437)(2026-03-14, 열림). 기록 30일 자동 삭제 46/49 [#59248](https://github.com/anthropics/claude-code/issues/59248)(2026-05-14, 열림), 37/38 [#62476](https://github.com/anthropics/claude-code/issues/62476). `/resume` 고장 60/60 [#26123](https://github.com/anthropics/claude-code/issues/26123)
- [트래커·데이터 손실] 보관 처리 시 커밋 안 된 변경이 있는 워크트리를 확인 없이 삭제 1/1 [#56639](https://github.com/anthropics/claude-code/issues/56639)(2026-05-06, 해결됨), 자동 정리로 10일치 작업 삭제 0/0 [#46444](https://github.com/anthropics/claude-code/issues/46444)(2026-04-10), `git checkout --`로 미커밋 변경 소실 1/1 [#81508](https://github.com/anthropics/claude-code/issues/81508)(2026-07-27). 반응은 적고 피해는 크다.
- [인터뷰] 14명 중 7명이 결정·결과를 마크다운으로 직접 남겨 복귀와 다음 세션 맥락에 재사용 — [ParallelPilot](https://arxiv.org/pdf/2609.33113)

**폭주·멈춤**
- [일화] 1분 간격 루프가 1,200회 실행되며 밤새 약 4억 토큰 소비 0/0 — [#106522](https://github.com/anthropics/claude-code/issues/106522)(2026-11-01). 프롬프트가 5~20분 멈춤 152/152 — [#26224](https://github.com/anthropics/claude-code/issues/26224)(2026-02-17)

### Inferences
- 주의 전환 고통은 "알림 수"가 아니라 "질문·오류·멈춤을 빠뜨리는 것"이다. 완료 알림보다 질문·오류·지연을 앞세우는 게 근거에 맞다.
- 규칙 문제의 주원인은 맥락 손실(4.30%)이 아니라 지시 불이행(36.49%)이다. 메모리를 더 쌓는 기능보다 **위반을 기계로 잡는 기능**이 근거에 맞다.
- 감시 화면만 보태면 처리량은 오르고 검증은 그대로이므로 병목이 리뷰로 더 쏠릴 수 있다. 상태 카드에서 구현 증거(diff·테스트 로그·화면)로 바로 내려가는 짧은 경로가 짝이어야 한다. ParallelPilot 저자들의 권고도 같다.

### Gaps
- Stack Overflow 2026 연간 설문 결과는 찾지 못했다(2026-10-01 글은 과거 회고). DORA 2026 연간 보고서도 찾지 못했다. 2026년 DORA 자료는 ROI 보고서뿐이고 새 1차 데이터가 적다는 비판이 있다 — [WWT](https://www.wwt.com/blog/ai-doesnt-fix-broken-engineering-teams-it-amplifies-them).
- 1인 개발자의 병렬 세션만 다룬 장기 현장 연구는 찾지 못했다. ParallelPilot은 20분 과제다.
- 포트·DB 충돌의 빈도를 잰 연구는 없다.

## 2. 어떤 관행과 도구가 실제로 도움이 되는가

### Takeaway
효과가 가장 잘 측정된 것은 (1) 질문·오류·멈춤을 모으는 감독 화면, (2) 브라우저로 닫은 검증 루프, (3) 영향 테스트 같은 구체 맥락 제공, (4) 독립 검증자다. 계획은 좋은 계획일 때만 돕고, 규칙 파일은 성공률을 거의 못 올리며 비용만 늘리고, 리뷰 봇 지적은 독립 연구에서 절반 이상이 거부된다.

### Cited Findings

| 관행·도구 | 효과 | 등급 |
|---|---|---|
| 감독 화면(계획+격리+기록+관찰+분류) | 도움 | [측정] |
| 브라우저 기반 인수 테스트 루프 | 도움 | [측정] |
| 영향받는 테스트 알려주기 | 도움 | [측정] |
| "TDD로 해라" 지시만 | 해로움 | [측정] |
| 계획 제공 | 좋은 계획은 도움, 나쁜 계획은 해로움 | [측정] |
| AGENTS.md/규칙 파일 | 성공률 개선 없음, 비용 +20% | [측정] |
| 리뷰 에이전트 | 혼재 | [측정]+[업체] |
| 실행 중 이탈 감지·교정 | 도움 | [측정·산업] |
| 에이전트 간 통신 | 거의 무효 | [측정] |
| 스택 PR | 미측정 | [업체·일화] |
| 충돌 예측 | 실현 가능성만 측정 | [측정, 2019] |
| PR에 화면·영상 증거 | 미측정 | [업체] |

- **감독 화면** [측정, N=16 교차 실험, 2026-08]: 처리량 0.272→0.445 티켓/분(+63%, q=0.007), 6개 완수 8/16→14/16, 동시 에이전트 최고 2.31→3.25, 추적 노력 4.63→2.75/7(q<0.001), 전환 방해 4.50→2.69, 개입 신호 인지 3.63→6.19(q<0.001), 겹침 인식 3.06→2.13. 구성요소 유용성 평점: 라이브 대시보드 6.88/7, 계획 화면 6.63, 격리 6.33, 세션 기록 5.09. **통제감(3.94→4.31)·개입 성공(3.94→4.13)·출력 신뢰는 유의한 개선 없음.** 일부는 "덜 생각하게 됐다". 한계: 20분 과제, 체계적 리뷰를 요구하지 않음, 구성요소별 효과 미분리, GitHub Copilot 환경 — [arXiv 2609.33113](https://arxiv.org/pdf/2609.33113)
- **브라우저 검증** [측정, ASE'26]: 인수 테스트를 만들고 브라우저 조작으로 확인해 실패를 되먹이면 웹앱 20개에서 정확도 +15.5~23.7%p. 모델이 충분히 강해야 하고, 강한 테스터가 약한 모델을 보완. **v1(5월)은 34~48%p라고 적었고 v2(9월)에서 낮춰졌으므로 v2를 쓸 것** — [arXiv 2605.17242](https://arxiv.org/abs/2605.17242). 신규 앱 생성 과제라 기존 저장소 수정에 그대로 옮길 수 없다.
- [업체] OpenAI는 Chrome DevTools Protocol을 런타임에 연결하고, 실패 영상과 해결 영상을 찍게 한다 — [OpenAI](https://openai.com/index/harness-engineering/). Cursor는 컴퓨터 사용을 화면 녹화가 있는 전용 하위 에이전트로 두지만, 모델이 언제 쓸지 스스로 잘 판단하지 못한다고 적었다 — [Cursor](https://cursor.com/blog/cloud-agent-lessons). Warp도 스크린샷·영상을 PR에 자동 첨부 — [Warp 문서](https://docs.warp.dev/agent-platform/capabilities/computer-use/artifacts-in-prs/)
- [일화] 브라우저를 열기만 하면 "페이지 로드됨"만 보고하므로 구체 상호작용 확인이 필요 — [freeCodeCamp](https://www.freecodecamp.org/news/how-to-make-your-coding-agent-check-its-work-in-the-browser/)
- **테스트 맥락** [측정]: 소스-테스트 의존 지도를 주면 회귀 6.08%→1.82%(70% 감소, Qwen3-Coder 30B, 100건). 반대로 TDD 절차 지시만 주면 9.94%로 악화. 소형 모델 결과 — [arXiv 2603.17973](https://arxiv.org/abs/2603.17973)
- **계획** [측정, 궤적 21,120개]: 표준 계획 제공은 해결률을 올리고 주기적 계획 상기는 위반을 줄인다. **형편없는 계획은 계획이 없는 것보다 나쁘다.** 초반에 단계를 더 끼우면 나빠질 수 있다 — [arXiv 2604.12147](https://arxiv.org/abs/2604.12147). 사람이 계획을 검토·수정하는 효과를 잰 통제 연구는 찾지 못했다.
- **규칙 파일** [측정]: 저장소 컨텍스트 파일은 일반적으로 성공률을 올리지 못하고 추론 비용을 평균 20% 넘게 늘린다. 에이전트는 파일 지시를 잘 따르며, 비표준 관행을 적을 때 유용하고 저장소 개요는 도움이 안 된다(v3, 2026-09-29) — [arXiv 2602.11988](https://arxiv.org/abs/2602.11988). *주의: "지시를 잘 따른다"는 이 벤치마크 결과와 실사용 로그의 제약 위반 38%([2605.29442](https://arxiv.org/html/2605.29442))는 충돌한다. 전자는 단일 과제, 후자는 긴 실제 세션이다.*
- [업체] Stripe는 전역 규칙을 최소화하고 하위 디렉터리·파일 패턴별 규칙을 자동 첨부한다. 린트·푸시 같은 결정적 단계는 코드로 고정해 실수 여지와 토큰을 줄인다 — [Stripe](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2). OpenAI는 AGENTS.md를 목차로만 쓰고 원칙은 주기적 정리 작업으로 강제 — [OpenAI](https://openai.com/index/harness-engineering/)
- **리뷰 에이전트** [측정]: CodeRabbit 리뷰-피드백 31,073쌍(239 저장소) 중 36.4% 수용, 7.3% 논의, **56.3% 거부**. 거부 이유는 오탐·중복·범위 밖, 의도·관례 불일치. 거부는 가벼운 학습 모델로 F1 최대 76% 예측 가능 — [arXiv 2607.03316](https://arxiv.org/abs/2607.03316)
- [측정] 16개 리뷰 액션, 178 저장소, 댓글 22,000여 개: 짧고, 코드 조각이 있고, **수동으로 실행한**, 헝크 단위 댓글이 실제 수정으로 이어지기 쉽다 — [arXiv 2508.18771](https://arxiv.org/html/2508.18771v2)
- [업체] Anthropic 내부: 실질 리뷰 댓글을 받은 PR 16%→54%, 틀렸다고 표시된 지적 1% 미만. 독립 검증 없음, 위 독립 연구(CodeRabbit 거부 56.3%)와 도구·측정 방식이 달라 직접 비교 불가 — [Claude 블로그](https://claude.com/blog/code-review), [InfoQ](https://infoq.com/news/2026/04/claude-code-review)
- [측정] 하위 에이전트가 독립 검증을 맡을 때, 보완적 병렬 작업·대안 탐색일 때 구체적 이득이 있다 — [arXiv 2610.10263](https://arxiv.org/pdf/2610.10263)
- [업체] Shopify는 대규모 병렬보다 강한 모델이 번갈아 비판·수정하는 순차 루프를 택했고 루프 최대 깊이를 제한한다(2차 요약) — [latent.space](https://www.latent.space/p/shopify), [BVP](https://www.bvp.com/atlas/inside-shopifys-ai-first-engineering-playbook)
- **이탈 감지** [측정·산업 A/B]: Wink는 1회 개입으로 되는 이탈의 90%를 해결(궤적 1만+), 운영 A/B에서 도구 실패·세션당 토큰·엔지니어 개입이 유의하게 감소(초록에 감소율 없음) — [arXiv 2602.17037](https://arxiv.org/abs/2602.17037)
- **위험순 리뷰** [측정]: 1장의 "예산 20%로 고노력 PR 69% 포착" — [arXiv 2601.00753](https://arxiv.org/abs/2601.00753)
- **작은 diff·스택 PR**: DORA 2025는 작은 배치가 AI 효과를 키운다고 보고(설문 상관) — [InfoQ DORA 2025](https://www.infoq.com/news/2025/09/dora-state-of-ai-in-dev-2025/), [Faros 요약](https://www.faros.ai/blog/key-takeaways-from-the-dora-report-2025). 에이전트 PR은 클수록 병합률이 낮다는 용량-반응 결과가 인용됨(2차) — [arXiv 2610.15567](https://arxiv.org/pdf/2610.15567). GitHub 스택 PR은 2026-07-30~31 공개 미리보기 — [GitHub changelog](https://github.blog/changelog/2026-07-31-stacked-pull-requests-are-now-in-public-preview/). 리뷰 시간 전후 비교 연구는 없고, 실무 조언은 3~4단 이하 — [SSW](https://www.ssw.com.au/rules/stacked-pull-requests)
- **충돌 예측**: `git merge-tree --write-tree`(Git 2.38+)로 실제 병합을 흉내 내 충돌 파일을 얻는 구현이 있다 — [cflx 소스](https://docs.rs/crate/cflx/0.6.20/source/src/vcs/git/commands/merge.rs). 학술 근거는 2019년(744 저장소, 병합 267,657건)이며 예측은 "추측 병합의 사전 거름망"으로 가능하다는 결론 — [arXiv 1907.06274](https://arxiv.org/pdf/1907.06274). 같은 파일이어도 안전할 수 있고 다른 파일이어도 의미 충돌이 나므로 통합 테스트와 함께 써야 한다는 업체 글 — [codeongrass](https://codeongrass.com/blog/parallel-worktrees-conflict-prediction/)
- **CI 재시도 상한** [업체]: Stripe는 CI를 최대 2회로 제한하고 이후 사람에게 넘긴다(체감 수익) — [Stripe](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2)

### Inferences
- 완료 주장 옆에 **실제로 실행된 명령·종료 코드·실행 시점의 커밋**을 붙이는 기능은, 거짓 자기보고 22.58%(대부분 이른 성공 주장)에 직접 대응한다. 다만 이 기능 자체의 효과를 잰 연구는 없다.
- 규칙 기능은 "메모리 축적"보다 "반복된 지적을 훅·린트로 승격"이 낫다. 다음 세션 재발 0.519 대 0.336이 근거다.
- 충돌 확인은 예측 모델이 아니라 워크트리 쌍의 `git merge-tree` 실행이면 충분하다. 19.8%라는 기저율은 가끔 유용하고 자주 조용한 표시를 정당화한다.
- 리뷰 에이전트는 자동 다중 실행보다 수동·헝크 단위·적은 지적이 근거에 맞다.

### Gaps
- PR 스크린샷·영상이 리뷰 시간이나 결함을 줄이는지 잰 연구는 못 찾았다.
- 사람의 계획 검토, 스택 PR, 충돌 조기 경고의 통제 실험은 못 찾았다.
- 완료 주장 자동 대조 기능의 효과 연구는 못 찾았다.

## 3. 공개 트래커에서 수요가 큰 기능 요청

### Takeaway
병렬 작업과 관련된 최상위 수요는 여러 계정, 한도 표시·리셋 후 계속, diff에 댓글을 달아 에이전트로 되먹이기, 메시지 대기열, 다중 창, 세션 기록·이름, 되돌리기다. 포트 배정, 칸반 의존성, 전문 검색의 반응 수는 작다.

### Cited Findings

**anthropics/claude-code** (전체 이슈를 반응순으로 정렬하고 제목 키워드로 추가 검색. `👍/전체`)

| 주제 | 👍/전체 | 이슈 | 생성일 | 상태 |
|---|---|---|---|---|
| AGENTS.md 지원 | 5197/6696 | [#6235](https://github.com/anthropics/claude-code/issues/6235) | 2025-08-21 | 완료 |
| 데스크톱 다중 계정 | 1133/1504 | [#18435](https://github.com/anthropics/claude-code/issues/18435) | 2026-01-15 | 열림 |
| 한도 즉시 소진(버그) | 697/728 | [#16157](https://github.com/anthropics/claude-code/issues/16157) | 2026-01-03 | 열림, 댓글 1,502 |
| 세션 한도 비정상 소진(버그) | 476/545 | [#38335](https://github.com/anthropics/claude-code/issues/38335) | 2026-03-24 | 열림, 댓글 879 |
| 질문 60초 무응답 시 자동 진행(버그) | 388/414 | [#73125](https://github.com/anthropics/claude-code/issues/73125) | 2026-07-02 | 2일 만에 닫힘 |
| 데스크톱 다중 창 | 287/308 | [#30154](https://github.com/anthropics/claude-code/issues/30154) | 2026-03-02 | 열림 |
| diff 리뷰 UI (VS Code) | 230/322 | [#33932](https://github.com/anthropics/claude-code/issues/33932) | 2026-03-13 | 열림 |
| 장황한 주석 지시 무시 | 261/261 | [#65961](https://github.com/anthropics/claude-code/issues/65961) | 2026-06-07 | 열림 |
| 메시지 대기열 | 215/255 | [#50246](https://github.com/anthropics/claude-code/issues/50246) | 2026-04-18 | 완료(08-17) |
| 한도 도달 후 계속 | 212/221 | [#13354](https://github.com/anthropics/claude-code/issues/13354) | 2025-12-08 | 완료(2026-10-22) |
| `cd` 때문에 잘못된 권한 질문 | 210/210 | [#28240](https://github.com/anthropics/claude-code/issues/28240) | 2026-02-24 | 열림 |
| Read가 어느 파일인지 안 보임 | 186/186 | [#21151](https://github.com/anthropics/claude-code/issues/21151) | 2026-01-27 | 열림 |
| 체크포인트·되돌리기 | 0/178 | [#353](https://github.com/anthropics/claude-code/issues/353) | 2025-03-05 | 완료 |
| 세션 이름 | 170/182 | [#2112](https://github.com/anthropics/claude-code/issues/2112) | 2025-06-15 | 완료 |
| CLI·데스크톱 기록 동기화 | 160/193 | [#28791](https://github.com/anthropics/claude-code/issues/28791) | 2026-02-26 | 열림 |
| 자동 워크트리 생성 끄기 | 110/110 | [#21236](https://github.com/anthropics/claude-code/issues/21236) | 2026-01-27 | 완료 |
| 새 세션 화면 사용량 패널 복구 | 109/112 | [#102264](https://github.com/anthropics/claude-code/issues/102264) | 2026-10-15 | 열림 |
| 메시지 시각 표시 | 107/118 | [#44763](https://github.com/anthropics/claude-code/issues/44763) | 2026-04-07 | 열림 |
| 압축 전 맥락 다시 보기 | 93/93 | [#27242](https://github.com/anthropics/claude-code/issues/27242) | 2026-02-20 | 열림 |
| 파일 기반 요약 압축 | 92/117 | [#17428](https://github.com/anthropics/claude-code/issues/17428) | 2026-01-11 | 열림 |
| 워크트리 신뢰 질문 생략 | 91/93 | [#23109](https://github.com/anthropics/claude-code/issues/23109) | 2026-02-04 | 완료 |
| 워크트리 기준 브랜치 선택 | 90/90 | [#23622](https://github.com/anthropics/claude-code/issues/23622) | 2026-02-06 | 열림 |
| 워크트리 위치 설정 | 75/75 | [#27282](https://github.com/anthropics/claude-code/issues/27282) | 2026-02-21 | 열림 |
| 프롬프트 작업 대기열 | 67/68 | [#33323](https://github.com/anthropics/claude-code/issues/33323) | 2026-03-11 | 열림 |
| 전체 변경을 모아 리뷰 | 59/59 | [#31888](https://github.com/anthropics/claude-code/issues/31888) | 2026-03-07 | 중복으로 닫힘 |
| 네이티브 알림(VS Code) | 57/58 | [#57230](https://github.com/anthropics/claude-code/issues/57230) | 2026-05-08 | 열림 |
| 브라우저 공유로 웹 UI 검증 | 56/77 | [#57034](https://github.com/anthropics/claude-code/issues/57034) | 2026-05-07 | 열림 |
| 워크트리가 기록·메모리 공유 | 51/51 | [#34437](https://github.com/anthropics/claude-code/issues/34437) | 2026-03-14 | 열림 |
| auto mode에서 Bash로 고친 파일 rewind 실패 | 44/45 | [#87575](https://github.com/anthropics/claude-code/issues/87575) | 2026-08-18 | 열림 |
| 세션 안 글자 검색 | 15/15 | [#65858](https://github.com/anthropics/claude-code/issues/65858) | 2026-06-06 | 열림 |
| 에이전트별 포트 자동 배정 | 3/4 | [#34385](https://github.com/anthropics/claude-code/issues/34385) | 2026-03-14 | 안 함 |

**openai/codex**: LSP 516/621 [#8745](https://github.com/openai/codex/issues/8745)(2026-01-05, 열림), `/undo` 복구 509/561 [#9203](https://github.com/openai/codex/issues/9203)(2026-01-14, 열림), 훅 525/689 [#2109](https://github.com/openai/codex/issues/2109)(완료), 계획 모드 407/506 [#2101](https://github.com/openai/codex/issues/2101)(완료), IDE diff·승인 245/249 [#2998](https://github.com/openai/codex/issues/2998)(열림), 대화+코드 함께 되돌리기 233/234 [#11626](https://github.com/openai/codex/issues/11626)(2026-02-12, 열림), 60초 자동 응답 끄기 223/228 [#28969](https://github.com/openai/codex/issues/28969)(2026-06-18, 열림), 완료 소리 204/227 [#3962](https://github.com/openai/codex/issues/3962)(열림), 사용량 표시 사라짐 176/253 [#23794](https://github.com/openai/codex/issues/23794)(완료), 스레드 이름 116/217 [#12564](https://github.com/openai/codex/issues/12564)(완료), `--worktree` 113/129 [#12862](https://github.com/openai/codex/issues/12862)(완료), 한도 리셋 시 자동 재개 95/95 [#21073](https://github.com/openai/codex/issues/21073)(2026-05-04, 열림), `/review` 지적 개수 설정 88/88 [#5547](https://github.com/openai/codex/issues/5547)(열림), 채팅 찾기 47/49 [#8591](https://github.com/openai/codex/issues/8591)(열림)

**Zed**: 나란히 보는 git 화면 ▲927 [#26770](https://github.com/zed-industries/zed/discussions/26770)(2025-03-14), PR 리뷰 통합 ▲649 [#34759](https://github.com/zed-industries/zed/discussions/34759)(2025-07-19), 외부 에이전트 기록 261/261 [#37074](https://github.com/zed-industries/zed/issues/37074)(완료), 동시 에이전트 탭 ▲170 [#42381](https://github.com/zed-industries/zed/discussions/42381)(2025-11-10), **diff에 PR식 댓글을 달아 활성 에이전트로 보내기 133/175** [#59157](https://github.com/zed-industries/zed/issues/59157)(2026-06-11, 열림), 3-way 병합 171/179 [#34813](https://github.com/zed-industries/zed/issues/34813)(열림), 계획·명세 모드 ▲143 [#34436](https://github.com/zed-industries/zed/discussions/34436)(2025-07-15), 컨텍스트 사용량 표시 ▲131 [#49472](https://github.com/zed-industries/zed/discussions/49472)(2026-02-18)

**ADE 계열**
- stablyai/orca(별 147,557): 다중 저장소 작업 공간 69/124 [#1099](https://github.com/stablyai/orca/issues/1099)(2026-04-26), 다중 창 90/104 [#6074](https://github.com/stablyai/orca/issues/6074)(2026-06-22), LSP·코드 검색 49/49 [#3035](https://github.com/stablyai/orca/issues/3035), 다중 Claude 구독 30/42 [#11557](https://github.com/stablyai/orca/issues/11557), 워크트리 나란히 보기 22/30 [#8377](https://github.com/stablyai/orca/issues/8377), 워크트리별 계정 24/26 [#9496](https://github.com/stablyai/orca/issues/9496), 앱에서 PR 리뷰 제출 22/22 [#9512](https://github.com/stablyai/orca/issues/9512), **포트 반복 배정 7/8** [#5367](https://github.com/stablyai/orca/issues/5367), 답변 글에 주석 7/7 [#20800](https://github.com/stablyai/orca/issues/20800), 리뷰한 파일 표시 7/7 [#4540](https://github.com/stablyai/orca/issues/4540), gh-stack 4/4 [#38554](https://github.com/stablyai/orca/issues/38554)
- pingdotgg/t3code(별 85,143): 조종·대기열 모드 76/76 [#231](https://github.com/pingdotgg/t3code/issues/231)(완료), 완료·승인 알림 64/64 [#780](https://github.com/pingdotgg/t3code/issues/780)(완료), 사용량·한도 표시 37/37 [#228](https://github.com/pingdotgg/t3code/issues/228)(완료), 컨텍스트 표시 숨김 불만 35/45 [#9352](https://github.com/pingdotgg/t3code/issues/9352), diff 댓글 10/10 [#79](https://github.com/pingdotgg/t3code/issues/79)(완료), 워크트리 변경을 본 체크아웃에 맞춰 확인 6/7 [#525](https://github.com/pingdotgg/t3code/issues/525)
- BloopAI/vibe-kanban(별 28,867): 옛 UI 복구 33/33 [#2687](https://github.com/BloopAI/vibe-kanban/issues/2687)(2026-02-11), 자율 루프 모드 14/20 [#1946](https://github.com/BloopAI/vibe-kanban/issues/1946), 워크트리 자동 정리 8/19 [#765](https://github.com/BloopAI/vibe-kanban/issues/765), 작업 의존성 8/8 [#1700](https://github.com/BloopAI/vibe-kanban/issues/1700), `.worktreeinclude` 6/9 [#1947](https://github.com/BloopAI/vibe-kanban/issues/1947)
- manaflow-ai/cmux: 탭·배치 유지 50/50 [#480](https://github.com/manaflow-ai/cmux/issues/480)(완료), **"실행 중/입력 필요" 상태 표시가 부정확 45/45** [#1027](https://github.com/manaflow-ai/cmux/issues/1027)(2026-03-06, 열림)
- generalaction/emdash: 마지막 턴 이후 변경만 보는 diff 4/4 [#1635](https://github.com/generalaction/emdash/issues/1635)(2026-03-30, 열림), 승인 요청을 스피너와 다른 아이콘으로 4/4 [#531](https://github.com/generalaction/emdash/issues/531)(완료)

**리셋 후 자동 재개의 부작용** — Claude Code에 기능이 들어간 뒤(요청 이슈 2026-10-22 완료 처리) 보고: 끝난 줄 알았던 세션이 무인으로 재개돼 새 한도를 소비 0/0 [#109455](https://github.com/anthropics/claude-code/issues/109455)(2026-11-13), 한도 중 보류한 메시지 소실 0/0 [#111607](https://github.com/anthropics/claude-code/issues/111607)(2026-11-22), 헤드리스가 조용히 대기하다 중복 실행 0/0 [#108211](https://github.com/anthropics/claude-code/issues/108211)(2026-11-07)

### Inferences
- 상위 수요 중 1인 ADE에 바로 맞는 것: diff 줄·헝크 댓글을 에이전트로 보내기(Zed 133/175, Claude Code 230/322와 59/59), 되돌리기(Codex 509/561, 233/234), 한도 표시와 *확인 후* 재개, 압축 전 기록 보존, 질문에 시간 제한을 두지 않기(388/414와 223/228).
- `/rewind`가 Bash 편집을 놓친다는 보고(44/45)를 감안하면, ADE가 git 기반으로 턴 단위 스냅샷을 잡는 쪽이 CLI 되돌리기보다 확실하다.
- 상태 표시는 있는 것보다 **정확한 것**이 문제다(cmux 45/45).
- 다중 계정은 수요 1위지만 계정 약관·이 프로젝트 방침과 별도로 판단해야 한다.

### Gaps
- 반응 수는 사용자 규모·이슈 나이·제목에 좌우되고 저장소 간 비교가 안 된다. `claude-code`는 유효한 이슈가 자동으로 닫힌다는 불만(158/166 [#87647](https://github.com/anthropics/claude-code/issues/87647))이 있어 "안 함" 상태를 거절로 읽으면 안 된다.
- 제목 키워드 검색이라 본문에만 있는 요청은 빠졌다.
- Conductor는 공개 이슈 트래커를 조사하지 못했다. superset-sh/superset은 API가 접근 불가로 응답했다. Cursor 포럼은 득표 수 목록을 못 읽었다(주제만 확인: 워크트리 기준 브랜치 선택, 기존 워크트리 사용, 다중 루트 — [예](https://forum.cursor.com/t/allow-cursor-to-work-with-existing-worktrees/147620)).

## 4. 인기 있지만 효과가 적거나 해롭다는 근거가 있는 기능

### Takeaway
가장 근거가 강한 경고는 기본값으로 켠 다중 하위 에이전트(토큰 1.41~3.31배, 작은 작업에서 성공률 하락), 겹치는 작업의 병렬화, 두꺼운 규칙 파일, 반복 자율 루프, 무시되는 경고·리뷰 댓글이다.

### Cited Findings
- **다중 하위 에이전트 기본 활성화** [측정, 354 과제·2,124 실행, 2만 달러 이상]: 토큰 1.41~3.31배. 범위가 정해진 작업(SWE-bench Verified)에서 Claude Code 성공률 **−24.0%p**, 가장 긴 과제(LoopsBench)에서는 +14.3%p. 전체 합산 하락은 Claude Code p≈5.1e-7로 유의. 둘 다 푼 과제 중 20% 이상 빨라진 것은 12.6%뿐. 실패 사례의 33.2%가 공유 상태·병합 문제, 동시 쓰기가 26.5%. 저자 결론은 기본이 아닌 선택적 사용. *한 대화 안의 하위 에이전트 연구이며, 사람이 나눈 워크트리 병렬과는 다르다* — [arXiv 2610.10263](https://arxiv.org/pdf/2610.10263)
- **많은 동시 에이전트**: 실사용 평균 1~2.3개(METR), 흔히 3개(ParallelPilot), 최고 도구 지원 시 3.25개 — [METR](https://metr.org/notes/2026-02-17-exploratory-transcript-analysis-for-estimating-time-savings-from-coding-agents/), [ParallelPilot](https://arxiv.org/pdf/2609.33113). [업체] 잠금 방식에서 에이전트 20개의 실효 처리량은 2~3개 수준, 통합 담당 역할은 병목만 늘려 제거 — [Cursor 2026-01-14](https://cursor.com/blog/scaling-agents)
- **감독 과부하** [설문, 미국 근로자 1,488명, 자기보고, 개발자 한정 아님]: 감독 요구가 큰 집단은 정신 노력 +14%, 피로 +12%, 정보 과부하 +19%. 동시 도구 3개 이하까지 생산성이 오르고 4개 이상에서 떨어진다고 응답 — [The Register 2026-03-09](https://theregister.com/2026/03/09/ai_brain_fry_managing_agents), [Fortune](https://fortune.com/2026/03/10/ai-brain-fry-workplace-productivity-bcg-study/)
- **겹치는 작업 병렬화·에이전트 간 대화**: 62%→16%, 통신은 일부만 회복 — [arXiv 2611.00314](https://arxiv.org/abs/2611.00314)
- **자율 루프의 품질 저하** [측정]: 에이전트 15종, 문제 36개·체크포인트 196개. 자기 코드를 반복 확장하면 구조 침식이 궤적의 77%, 장황함이 75.5%에서 증가. 최고 에이전트도 체크포인트 14.8% 통과. 품질 지시는 초기값을 최대 1/3 낮추지만 악화 속도는 못 바꾼다 — [SlopCodeBench, arXiv 2603.24755](https://arxiv.org/abs/2603.24755). 반복 개선에서 보안이 나빠질 수 있어 사이에 사람 확인을 권고 — [arXiv 2506.11022](https://arxiv.org/html/2506.11022v2)(2025)
- **무한 CI 재시도** [업체]: 몇 번 뒤 수익이 줄어 2회 상한 — [Stripe](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2)
- **경고를 더 띄우는 것** [측정, 참가자 100명 이상]: 에이전트의 사보타주를 94%가 못 찾음. 모니터가 있으면 성공률 94%→63%로 줄지만, **옳은 경고가 뜬 16세션 중 9세션(56%)에서 악성 코드를 그대로 둠**. 9건 중 6건의 이유는 최소한의 코드 검토. 표본 작음 — [arXiv 2606.05647](https://arxiv.org/html/2606.05647v1)
- **자동 리뷰 댓글**: 56.3% 거부 — [arXiv 2607.03316](https://arxiv.org/abs/2607.03316). 수동 실행이 수정으로 더 이어짐 — [arXiv 2508.18771](https://arxiv.org/html/2508.18771v2)
- **알림 과다** [트래커]: 턴 종료가 아닌 알림 스팸 7/8 — [orca #4375](https://github.com/stablyai/orca/issues/4375)(2026-06-01), 잘못된 주의 알림 9/9 — [orca #13600](https://github.com/stablyai/orca/issues/13600)(2026-08-10), 작업자 세션 알림 끄기 4/4 — [orca #15148](https://github.com/stablyai/orca/issues/15148). 턴 끝 "다음 단계" 버튼이 방해된다 58/58 — [claude-code #102273](https://github.com/anthropics/claude-code/issues/102273)(2026-10-15). 반면 알림 자체의 요청이 더 크므로(204/227, 64/64) 문제는 존재가 아니라 선별이다.
- **사람을 기다리지 않는 질문** [트래커]: 60초 뒤 자동 진행 388/414, Codex 223/228(3장).
- **매 행동 승인**: 93%가 승인되므로 형식화됨(업체) — [Anthropic](https://www.anthropic.com/engineering/claude-code-auto-mode). 승인 의무화보다 감시·개입 능력이 중요하다는 해석 — [Anthropic autonomy](https://www.anthropic.com/research/measuring-agent-autonomy). 반대로 자동 모드도 실제 과잉 행동의 17%를 놓친다(n=52).
- **두꺼운 규칙·메모리 파일**: 비용 +20% 초과, 성공률 개선 없음 — [arXiv 2602.11988](https://arxiv.org/abs/2602.11988)
- **칸반·UI 대개편**: Vibe Kanban 최다 반응 이슈가 "옛 UI를 돌려 달라"(33/33)와 칸반 유지(15/15 [#2509](https://github.com/BloopAI/vibe-kanban/issues/2509))다. 칸반이 무용하다는 근거가 아니라, 익숙한 흐름을 바꾸는 비용의 근거다.
- **워크트리 강제**: 자동 생성 끄기 110/110 [#21236](https://github.com/anthropics/claude-code/issues/21236), 79/80 [#12513](https://github.com/anthropics/claude-code/issues/12513), 11/11 [#102412](https://github.com/anthropics/claude-code/issues/102412)(2026-10-15, 여전히 열림). Orca에서도 디스크 때문에 17/17 [#13846](https://github.com/stablyai/orca/issues/13846)
- **감독 요약이 이해를 낮춤** [측정·인터뷰]: 요약 화면이 생기자 "더 깊이 들여다보지 않게 됐다", "덜 생각했다" — [ParallelPilot](https://arxiv.org/pdf/2609.33113)

### Inferences — 우선순위 제안 (이 노트 근거만 기준)

높음(측정 근거 + 수요, 단순 구현 가능)
1. **"나를 기다리는 것" 대기열**: 질문·승인·오류·예상 밖 지연(무활동 시간)을 한 곳에 우선순위로. 작업자·하위 에이전트 알림은 기본 끔. 상태 정확도가 전제.
2. **완료 주장 대조**: 에이전트가 "테스트 통과"라고 한 턴에 실제 실행된 명령·종료 코드·그 뒤 코드 변경 여부를 나란히 표시.
3. **diff 댓글 → 에이전트 되먹임 + 마지막 확인 이후 변경만 보기 + 위험순 정렬**.
4. **워크트리 쌍 충돌 확인**(`git merge-tree`)과 작업 시작 전 파일 겹침 안내.
5. **브라우저 확인 절차**: 워크트리별 앱 실행 → 정해진 상호작용 → 화면·콘솔·네트워크 증거 저장. 환경 준비(포트·env·설치)는 이 기능의 전제로 최소만.
6. **한도 예산 화면**: 남은 5시간·주간 한도, 세션별 소비, 리셋 후 재개는 세션마다 명시 동의.

중간
7. **반복 지적 → 훅·린트 승격** 제안(메모리 추가 대신).
8. **복귀 카드**: 목표, 마지막 결정, 남은 일, 실패한 시도. 압축 전 원문과 30일 삭제로부터의 기록 보존 포함.
9. **턴 단위 git 스냅샷·되돌리기**, 미커밋 변경이 있는 워크트리 삭제 차단.
10. **반복·무진전 감지**와 재시도 상한(CI 2회 같은 규칙).

낮음·보류
- best-of-n, 대규모 동시 실행, 에이전트 간 채팅, 자율 루프 기본값, 자동 다중 리뷰 댓글 확대, 전역 메모리 확대, 대화 전문 검색(수요 작음), 스택 PR(효과 미측정, 도구는 성숙 중).

### Gaps
- **best-of-n의 비용 대비 효과를 잰 2026년 자료를 찾지 못했다.** Cursor의 관련 글은 모델 조합 비용이지 best-of-n이 아니다 — [The Decoder 요약](https://the-decoder.com/cursors-agent-swarm-suggests-cheaper-models-can-handle-most-coding-when-frontier-models-plan-the-work/). 위 "보류"는 하위 에이전트 비용 연구에서의 유추다. 반대 증거로 같은 연구는 대안 탐색이 도움이 된 사례도 보고한다 — [arXiv 2610.10263](https://arxiv.org/pdf/2610.10263).
- 병렬 코딩 에이전트의 알림 빈도와 생산성을 직접 실험한 CHI/UIST 2026 논문은 찾지 못했다.
- 폭주 비용은 이슈·블로그 일화뿐이고 빈도 통계가 없다.
- 인기 기능의 실제 사용률(예: 대시보드·칸반·best-of-n 사용 비율)을 공개한 ADE 업체를 찾지 못했다.
- arXiv 논문 다수는 동료 심사 전이다(2605.17242는 ASE'26 채택 확인). 초록만 읽은 것: 2607.04697, 2611.00314, 2602.11988, 2603.17973, 2603.24755, 2604.12147, 2607.03316, 2601.00753, 2602.17037, 2605.17242. 검색 요약만 본 것: 2508.18771, 2506.11022, 2610.15567, 1907.06274, Shopify, BCG, Pragmatic Engineer, DORA, HN.
