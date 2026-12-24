# 사람–AI 에이전트 감독(oversight) UX: 단순하고 신뢰할 수 있는 흐름을 위한 근거

> 범위: 사람이 AI 코딩 에이전트를 감독하는 방식(목표·기준 설정, 진행 보기, 검증, 리뷰, 승인)에 관한 학술·산업 근거. 각 항목의 `↳ ADE:`는 Claude ADE(정의 → 구현 → 검증 → 리뷰 → 병합 → 병합 후 감시, 단계 막대 + 다음 행동 + 단계 서랍 + 기호 ■▲◆●◌)에 대한 적용 메모다.
> 표기: **[동료 심사]** 학회·저널 논문, **[프리프린트]** arXiv 미심사, **[벤더]** 회사 자체 주장, **[2차]** 2차 요약 출처.
> 고전 논문의 DOI는 연구자의 기존 지식으로 기재했고 이번 세션에서 페이지를 다시 열어 확인하지는 않았다(아래 Gaps 참고).

---

## 1. Amershi et al. 2019 "Guidelines for Human-AI Interaction" 18개 지침과 Horvitz 1999 mixed-initiative 원칙 — 무엇이 여기에 중요한가

### Takeaway
18개 지침 중 ADE에 가장 중요한 것은 G1·G2(할 수 있는 것과 얼마나 잘하는지 알리기), G4(지금 맥락에 맞는 정보만), G8·G9(쉽게 무시·수정), G11(왜 그렇게 했는지), G15(세분화된 피드백), G17(전역 제어)이다. Horvitz의 핵심은 "불확실할 때 행동 대신 질문하고, 잘못된 추측의 비용을 최소화하라"이며, 이는 승인 게이트를 줄이고 중요한 지점에서만 사람을 부르는 설계를 뒷받침한다.

### Cited Findings
- **[동료 심사]** Amershi et al.은 20년치 AI 설계 권고를 모아 18개 지침으로 정리하고, 49명의 디자인 실무자가 20개 AI 제품에 적용해 검증했다. 지침은 시점별로 4묶음: 처음(Initially), 상호작용 중(During interaction), 틀렸을 때(When wrong), 시간이 지나며(Over time) — [Amershi et al., CHI 2019, DOI 10.1145/3290605.3300233](https://doi.org/10.1145/3290605.3300233)
- 18개 지침 목록 — 같은 출처 및 [Microsoft HAX Toolkit](https://www.microsoft.com/en-us/haxtoolkit/):
  - 처음: **G1** 시스템이 무엇을 할 수 있는지 알린다 / **G2** 그것을 얼마나 잘하는지 알린다
  - 상호작용 중: **G3** 맥락에 맞춰 시점을 정한다 / **G4** 맥락에 맞는 정보를 보여준다 / **G5** 사회적 규범에 맞춘다 / **G6** 사회적 편향을 줄인다
  - 틀렸을 때: **G7** 쉽게 호출 / **G8** 쉽게 무시(dismiss) / **G9** 쉽게 수정(correct) / **G10** 확신 없으면 범위를 좁힌다 / **G11** 왜 그렇게 했는지 설명한다
  - 시간이 지나며: **G12** 최근 상호작용을 기억 / **G13** 사용자 행동에서 학습 / **G14** 업데이트·적응은 조심스럽게 / **G15** 세분화된 피드백 장려 / **G16** 사용자 행동의 결과를 알린다 / **G17** 전역 제어 제공 / **G18** 변경 사항을 알린다
  - ↳ ADE: G1·G2는 "이 작업에서 Claude가 하는 일 / 사람이 하는 일"을 첫 화면 한 줄로. G4는 단계 막대 전체보다 **지금 필요한 다음 행동 하나**를 기본으로 보이게 하는 근거. G8·G9·G15는 리뷰 지적의 고침/기각/나중에 3버튼과 정확히 맞는다(기각은 한 번 클릭 + 선택적 사유). G13·G14·G18은 "규칙 승격"에 해당 — 규칙을 자동 적용하기 전에 알리고, 되돌릴 수 있게.
- **[동료 심사]** Horvitz의 mixed-initiative 원칙(12개): 사용자 목표의 불확실성을 고려, 행동/질문/무행동의 기대 효용 비교, 불확실하면 대화로 해소, 직접 호출과 종료를 쉽게, 잘못된 추측의 비용 최소화, 불확실성에 맞춰 서비스 정밀도 조절, 최근 상호작용의 작업 기억 유지 등 — [Horvitz, CHI 1999, DOI 10.1145/302979.303030](https://doi.org/10.1145/302979.303030)
  - ↳ ADE: "정의" 단계에서 Claude가 기준 초안을 쓰고 **불확실한 항목만** 사람에게 묻는 형태가 Horvitz와 일치. 모든 기준에 승인 클릭을 요구하는 것보다 "확실한 것은 기본값, 애매한 것만 질문"이 낫다.
- **[동료 심사]** IBM의 생성형 AI 설계 원칙 6개: 책임 있는 설계, 사용자 mental model을 위한 설계, 적절한 신뢰·의존을 위한 설계, 생성 결과의 변동성을 위한 설계, 공동 창작을 위한 설계, 불완전성을 위한 설계 — [Weisz et al., CHI 2024, DOI 10.1145/3613904.3642466](https://doi.org/10.1145/3613904.3642466)
  - ↳ ADE: "불완전성을 위한 설계" = 검증·리뷰 단계를 숨기지 말되, 결과가 틀릴 수 있다는 사실을 상태 문구로 자연스럽게 알리는 것.
- **[벤더]** Anthropic은 실사용 데이터 분석 후 제품 개발자에게 "승인 게이트에만 의존하지 말고, 에이전트 행동의 가시성과 간단한 개입 수단을 제공하라"고 권고하며, 목표는 "중요할 때 개입할 수 있는 위치"라고 말한다. 모든 행동 승인을 의무화하면 "안전 이득 없이 마찰만 만든다" — [Anthropic, Measuring AI agent autonomy in practice, 2026-02-18](https://www.anthropic.com/research/measuring-agent-autonomy)
  - ↳ ADE: G17(전역 제어)과 Horvitz의 "쉬운 종료"가 산업 데이터로도 지지됨 — 언제든 멈출 수 있는 큰 정지 버튼 + 진행 가시성이 단계별 승인 클릭보다 우선.

### Inferences
- 18개 지침을 모두 화면 요소로 만들 필요는 없다. ADE의 복잡도 문제는 지침을 "더 보여주는" 방향으로 적용한 결과일 수 있다. G4(맥락 정보만)와 G10(확신 없으면 범위 축소)은 오히려 **덜 보여주라**는 지침이다.
- Horvitz + Anthropic 권고를 합치면: 사람의 개입 지점은 (1) 기준 승인, (2) Claude가 스스로 멈춰 묻는 순간, (3) 병합 버튼 — 이 셋으로 압축 가능하다. 나머지는 "보이되 요구하지 않음".

### Gaps
- Amershi 지침을 **에이전트형 코딩 도구**에 적용해 효과를 측정한 동료 심사 연구는 찾지 못했다. HAX 지침은 주로 단발형 AI 기능(추천·자동완성)을 대상으로 만들어졌다.
- Horvitz 12개 원칙의 정확한 문구는 이번 세션에서 원문을 열어 재확인하지 않았다.

---

## 2. 신뢰 보정과 자동화 연구 (Lee & See 2004, Parasuraman & Riley 1997, 자동화 수준, 코드 리뷰의 automation bias)

### Takeaway
목표는 "신뢰를 높이는 것"이 아니라 **신뢰를 실제 능력에 맞추는 것(calibration)**이다. 사람은 검증 비용이 높으면 합리적으로 과의존한다. 따라서 UX의 핵심 레버는 경고문이나 승인 클릭 추가가 아니라 **검증 비용을 낮추는 것**(증거를 기준 옆에 바로 붙이기)이다. 승인 클릭이 많으면 오히려 무심코 승인(approval fatigue)이 생긴다.

### Cited Findings
- **[동료 심사]** Lee & See: 적절한 의존은 신뢰가 자동화의 실제 능력과 맞을 때(calibration) 생긴다. 신뢰의 근거는 performance(무엇을 얼마나 잘하나), process(어떻게 하나), purpose(왜 하나)이며, 이를 사용자에게 보여주도록 설계해야 한다 — [Lee & See, Human Factors 2004, DOI 10.1518/hfes.46.1.50_30392](https://doi.org/10.1518/hfes.46.1.50_30392)
  - ↳ ADE: performance = 기준별 검증 증거, process = 채팅/로그, purpose = 완료 기준. 이미 세 축이 있으니 **새 표시 요소를 늘리지 말고 이 셋에 연결**만 하면 된다.
- **[동료 심사]** Parasuraman & Riley: 자동화의 use / misuse(과의존) / disuse(불신에 의한 미사용) / abuse(사람 역할을 고려 없이 자동화) 구분. 오경보가 잦은 경보 시스템은 무시된다 — [Parasuraman & Riley, Human Factors 1997, DOI 10.1518/001872097778543886](https://doi.org/10.1518/001872097778543886)
  - ↳ ADE: 리뷰 지적이 노이즈가 많으면 사람은 전부 기각한다(disuse). Anthropic의 "합의된 지적만 게시"(배경 분석 B)는 이 연구와 정확히 맞는다. 지적 수를 줄이는 것이 신뢰를 지키는 길.
- **[동료 심사]** Parasuraman, Sheridan & Wickens: 자동화는 4단계(정보 수집 / 정보 분석 / 결정 선택 / 행동 실행)마다 다른 수준으로 설계할 수 있다. 결과가 크거나 되돌리기 어려운 결정·실행 단계는 낮은 자동화가 권장된다 — [Parasuraman et al., IEEE TSMC-A 2000, DOI 10.1109/3468.844354](https://doi.org/10.1109/3468.844354)
  - ↳ ADE: 증거 수집·리뷰 지적 생성(수집·분석)은 높게 자동화, 지적 처리 결정은 중간(Claude 추천 + 사람 확정), 병합(실행)은 사람. ADE의 현재 단계 구분과 일치하므로 **단계 수를 줄이기보다 사람이 손대는 단계를 줄이는** 방향이 맞다.
- **[동료 심사]** Bainbridge "Ironies of Automation": 자동화가 늘수록 사람에게 남는 일은 감시와 이례 상황 처리인데, 사람은 장시간 감시에 약하고 직접 하지 않으면 기술이 퇴화한다 — [Bainbridge, Automatica 1983, DOI 10.1016/0005-1098(83)90046-8](https://doi.org/10.1016/0005-1098(83)90046-8)
  - ↳ ADE: "병합 후 감시" 단계를 사람이 상시 보는 화면으로 만들면 안 된다. 이상이 있을 때만 알리는 방식이 맞다.
- **[동료 심사]** Parasuraman & Manzey: complacency와 automation bias는 초보자·전문가 모두에게 나타나고, 훈련이나 지시만으로 쉽게 사라지지 않는다 — [Parasuraman & Manzey, Human Factors 2010, DOI 10.1177/0018720810376055](https://doi.org/10.1177/0018720810376055)
- **[동료 심사]** AI 설명은 AI가 맞을 때나 틀릴 때나 수용률을 높여, 사람+AI 팀 성능이 기대만큼 오르지 않았다 — [Bansal et al., CHI 2021, DOI 10.1145/3411764.3445717](https://doi.org/10.1145/3411764.3445717)
  - ↳ ADE: Claude의 "왜 이렇게 했는지" 설명은 검증을 대체하지 못한다. 설명보다 **관찰된 증거**(테스트 출력, 스크린샷, 실행 기록)를 기준 옆에 둬야 한다.
- **[동료 심사]** Cognitive forcing function(결정 전에 스스로 판단하게 강제)은 과의존을 줄이지만 사용자가 가장 싫어하는 설계였다 — [Buçinca et al., CSCW 2021, DOI 10.1145/3449287](https://doi.org/10.1145/3449287)
  - ↳ ADE: 강제 확인 단계는 **고위험 변경(보안·데이터·CI 설정)에만** 쓰고, 일반 작업에는 쓰지 않는다. "단순함 vs 신뢰"의 절충점.
- **[동료 심사]** 과의존은 검증 비용과 이득을 따지는 전략적 선택이다. 설명이 검증 비용을 낮출 때만 과의존이 줄었다 — [Vasconcelos et al., CSCW 2023, DOI 10.1145/3579605](https://doi.org/10.1145/3579605)
  - ↳ ADE: 가장 직접적인 설계 근거. 기준 하나를 클릭하면 그 증거가 바로 보이는 구조(검증 비용 ↓)가 경고 문구나 추가 승인보다 효과적이다.
- **[동료 심사]** AI 보조를 받은 참가자는 보안성이 낮은 코드를 쓰면서도 자기 코드가 안전하다고 더 확신했다 — [Perry et al., ACM CCS 2023, DOI 10.1145/3576915.3623157](https://doi.org/10.1145/3576915.3623157)
- **[프리프린트]** 숙련 오픈소스 개발자 16명·246개 작업 RCT에서 AI 도구 사용 시 19% 더 느렸지만, 참가자는 사후에도 약 20% 빨라졌다고 믿었다 — [METR, 2025-07-10](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/) (arXiv 2507.09089)
  - ↳ ADE: 사용자의 체감 신뢰·속도는 실제와 어긋난다. 신뢰 보정은 체감이 아니라 사실(증거 유무, 되돌림 비율)로 해야 한다 — 병합 차단을 "사실"에만 거는 ADE 방침과 일치.
- **[벤더]** Claude Code 사용자는 수동 권한 프롬프트의 93%를 승인했고, 잦은 승인 요청은 "approval fatigue"로 주의력 저하를 낳는다. 이를 줄이려 auto mode는 분류기를 쓰며, 실제 과잉 행동에 대한 미탐률은 17%로 공개됐다(Anthropic은 이를 "정직한 수치"라 부름). 3회 연속 또는 세션 20회 거부 시 사람에게 넘긴다 — [Anthropic Engineering, Claude Code auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode)
  - 반론/불일치: 다른 2차 기사는 97% 승인율을 인용 — [DevOps.com (2차)](https://devops.com/?p=187317). 1차 출처의 93%를 우선.
  - **[벤더/2차]** 샌드박싱으로 권한 프롬프트가 84% 줄었다는 수치가 Anthropic 내부 테스트로 인용됨 — [Claude Code sandboxing docs](https://code.claude.com/docs/en/sandboxing), 수치는 [InfoQ (2차)](https://www.infoq.com/news/2025/11/anthropic-claude-code-sandbox)
  - ↳ ADE: 단계마다 "승인" 버튼을 늘리면 93% 무심코 승인 패턴이 반복된다. 사람의 승인은 **기준 승인과 병합 두 번**으로 제한하고, 나머지는 구조(샌드박스, 사실 기반 차단)로 막는 편이 안전하고 단순하다.
- **[벤더]** 경험이 쌓이면 사용자는 완전 자동 승인을 더 많이 쓰지만(신규 약 20% → 약 750세션 후 40%+) 동시에 개입도 늘린다(턴당 약 5% → 약 9%). Anthropic은 이를 감독 포기가 아니라 "능동적 감시"로 해석한다 — [Anthropic, Measuring AI agent autonomy](https://www.anthropic.com/research/measuring-agent-autonomy)
  - ↳ ADE: 숙련자는 "사전 승인"에서 "보다가 끊기"로 옮겨 간다. 초보 기본값과 숙련 기본값이 달라도 된다(예: 처음엔 단계 설명 표시, 몇 번 쓰면 접기).

### Inferences
- 신뢰 연구와 Anthropic 데이터가 같은 방향을 가리킨다: **승인 횟수는 신뢰도의 대리 지표가 아니다.** 사람을 부르는 횟수를 줄이고, 부를 때는 증거와 함께 부른다.
- "단순함"과 "신뢰" 사이의 실제 절충은 강제 확인(cognitive forcing)의 사용 범위다. 연구는 이를 고위험 변경에만 쓰는 것을 지지한다.

### Gaps
- 코드 리뷰 상황에서 automation bias를 직접 측정한 동료 심사 연구는 찾지 못했다. 관련 수치(예: "AI PR 1.7배 이슈", "96% 불신·48%만 검증")는 블로그 2차 인용뿐이라 제외했다 — [tianpan.co (2차)](https://tianpan.co/blog/2026/04/14/ai-code-review-automation-bias).
- [arXiv 2601.08045](https://www.arxiv.org/pdf/2601.08045)(LLM 보조 개발의 인지 편향, 관찰 14명·설문 22명)는 검색 결과로만 확인, 본문 미확인.

---

## 3. AI 코딩 도우미·에이전트 UX 실증 연구 (Copilot 연구, Copilot Workspace, AI 코드/PR 리뷰, 계획 가시성, steering·verification 부담)

### Takeaway
2023~2026 연구가 일관되게 보여주는 것: 병목은 코드 생성이 아니라 **의도 전달(steering)과 검증**이다. 실제 개발자는 감독 노력을 **계획 단계에 집중**하고, 리뷰에서는 "계획을 결과의 대리로 본다", "테스트 통과 = 정답" 같은 효율 휴리스틱을 쓴다. 이 휴리스틱은 단순하지만 AI가 테스트까지 쓰면 깨진다. 좋은 UX는 휴리스틱을 금지하지 않고 **휴리스틱이 안전하게 작동하도록** 계획·증거를 믿을 만하게 만든다.

### Cited Findings
**Copilot 계열 기초 연구**
- **[동료 심사]** 사용자는 두 모드로 상호작용: acceleration(무엇을 할지 알고 빨리 쓰기)과 exploration(무엇을 할지 모를 때 탐색). 모드에 따라 필요한 지원이 다르다 — [Barke, James & Polikarpova, OOPSLA 2023, DOI 10.1145/3586030](https://doi.org/10.1145/3586030)
  - ↳ ADE: 모든 작업이 정의→검증→리뷰 풀코스일 필요는 없다. "탐색" 성격의 대화는 단계 없이, "가속"(무엇을 만들지 명확) 작업만 작업 프로세스로 감싸는 선택지.
- **[동료 심사]** 24명 사용자 연구에서 Copilot은 작업 완료 시간·성공률을 유의하게 개선하지 못했지만 참가자는 선호했다. 생성 코드를 이해·편집·디버그하기 어려운 점이 문제였다 — [Vaithilingam, Zhang & Glassman, CHI EA 2022, DOI 10.1145/3491101.3519665](https://doi.org/10.1145/3491101.3519665)
- **[동료 심사]** 개발자 410명 설문: 키 입력 절감·빠른 완료·문법 기억 때문에 사용하며, 쓰지 않는 주된 이유는 생성 코드가 기능/비기능 요구를 충족하지 못함과 원하는 출력을 얻도록 도구를 제어하기 어려움 — [Liang, Yang & Myers, ICSE 2024, DOI 10.1145/3597503.3608128](https://doi.org/10.1145/3597503.3608128)
  - ↳ ADE: "제어하기 어려움"이 핵심 불만이므로 완료 기준(요구 명시) 단계 자체는 정당하다. 문제는 그 단계를 쓰는 비용 — Claude 초안 + 인라인 편집이면 비용이 낮다.
- **[동료 심사]** Copilot 사용 행동을 12개 상태(CUPS)로 모델링했고, 제안을 검증하는 상태가 상당한 시간을 차지했다 — [Mozannar et al., CHI 2024, DOI 10.1145/3613904.3641936](https://doi.org/10.1145/3613904.3641936) (정확한 비율은 이번 세션에서 재확인하지 못함)

**에이전트 감독 실증(2025–2026)**
- **[프리프린트, Microsoft]** 매주 에이전트를 쓰는 숙련 개발자 17명 인터뷰(2025년 7~8월). 감독 작업은 4종류: a priori control(사전 설정·지침), co-planning(계획 공동 작성·작업 쪼개기), real-time monitoring(로그·추론 감시 — **거의 하지 않음**), post hoc review(diff·테스트·재요청 — 가장 많이 언급) — [Dhanorkar, Passi & Vorvoreanu, arXiv 2606.05391](https://arxiv.org/html/2606.05391v1)
  - 리뷰 휴리스틱 4개: ① 계획을 에이전트 작업의 충실한 대리로 본다("계획만 보고 마음에 안 들면 말한다") ② 테스트 통과 = 정답 ③ 요약·근거·시그니처를 훑어 문제 신호를 잡는다 ④ 낯선 영역에서는 에이전트를 믿는다(automation bias). 두 에이전트의 합의를 신뢰 신호로 쓰는 참가자도 있었다 — 같은 출처
  - 과제: 실시간 감시 시 에이전트의 설명이 실제 행동과 다를 수 있음, 긴 세션에서 맥락 표류, 반복 후 전체 재리뷰 부담, 직접 쓰지 않은 코드와의 인지적 거리 — 같은 출처
  - 설계 시사점: diff 도구에 의도·추론·제안된 테스트를 붙이기, 사전 제약·기본값을 일찍 드러내기 — 같은 출처
  - ↳ ADE: (a) 실시간 감시는 사람이 거의 안 하므로 진행 상태를 크게 보여줄 필요 없다 → 한 줄 상태면 충분. (b) "계획을 대리로 본다"는 휴리스틱이 실재하므로 **완료 기준 승인 = 사람의 핵심 투자 지점**으로 설계하는 ADE 방향이 맞다. (c) "테스트 통과 = 정답" 휴리스틱 대비: 검증 증거가 Claude가 쓴 테스트뿐이면 그 사실을 명시("Claude가 작성한 테스트"). (d) 재리뷰 부담 → 새 diff만 재리뷰(배경 분석 B와 일치).
- **[프리프린트, KAIST]** 숙련 개발자 19명의 작업 흐름도 관찰 + Reddit 담론 분석으로 Sheridan의 supervisory control을 코딩 에이전트용 7단계 프레임워크로 재구성. 감독 부담은 여러 단계에 걸쳐 있으며, 개발자는 ① 계획에 노력을 집중하고 ② 감독 작업 일부를 다른 에이전트에 위임하며 ③ 반복되는 지침을 재사용 자산(규칙·스킬)으로 바꿔 대응한다 — [Park et al., arXiv 2609.24234](https://arxiv.org/abs/2609.24234v1) (7단계 이름은 본문 미확인)
  - ↳ ADE: 세 대응 전략이 ADE의 정의(계획 집중), 독립 AI 리뷰(감독 위임), 규칙 승격(재사용 자산)과 1:1로 대응한다. 즉 **흐름 자체는 실증과 맞고, 문제는 표현 방식**일 가능성이 높다.
- **[프리프린트, 포지션 논문]** 에이전트가 좋아질수록 병목은 의사소통·감독·신뢰로 옮겨 간다. 사용자는 수작업으로 지루하게 검증하고, 단위 테스트 같은 대리 지표는 실전에서 확장이 안 된다. SWE-bench Verified 분석에서 모든 모델의 비대 패치 비율이 15% 이상(원인: 장황한 구현 약 60%, scope creep 50~65%, 과잉 방어 코드 20~30%). AI가 코드와 테스트를 모두 쓰면 사용자는 테스트가 의도를 담는지 확인해야 해 부담이 이동할 뿐이다. 자율성이 하나의 전역 설정으로 취급되어 사용자는 실행 후 "수락/거부"만 하게 된다. 에이전트가 과제에 맞는 검증 산출물(데이터 파이프라인이면 요약 파일, 웹페이지면 시각 미리보기)을 **먼저 제시**해야 한다 — [Wang et al., arXiv 2608.12355](https://arxiv.org/html/2608.12355v1)
  - 같은 논문이 인용: Stack Overflow 2025 설문에서 84%가 AI 도구 사용, 절반 가까이가 출력 불신 — 같은 출처(2차 인용)
  - ↳ ADE: "목적과 무관한 변경(scope creep)"은 리뷰 단계의 기본 점검 항목으로 둘 근거. 검증 단계는 사람이 증거를 찾는 게 아니라 **Claude가 기준별 증거를 먼저 가져오는** 구조여야 한다.
- **[프리프린트]** 장기 연구 참가자들이 검증 작업으로의 이동을 보고했고, 검증과 신뢰 관리를 지속적인 엔지니어링 작업으로 묘사 — [arXiv 2605.23135](https://arxiv.org/html/2605.23135v1) (검색 요약으로만 확인)

**계획 가시성·공동 계획**
- **[프리프린트/기술 보고서, Microsoft]** Magentic-UI: 실행 전 계획 편집기 또는 텍스트 피드백으로 계획 수정(co-planning), 실행 중 사람·에이전트 공동 작업(co-tasking), 되돌릴 수 없는 행동 전에만 허락을 구하는 action guard. 12명 질적 연구에서 사용자는 co-planning을 선호 정렬에, co-tasking을 오류 복구에, action guard를 중요한 결정(결제·이메일 발송)에 가치 있다고 평가. 저위험 행동(장바구니 담기)에는 guard가 불필요하다는 의견도 있었다 — [Mozannar et al., arXiv 2507.22358](https://arxiv.org/abs/2507.22358); [Microsoft Research blog](https://www.microsoft.com/research/blog/magentic-ui-an-experimental-human-centered-web-agent/)
  - ↳ ADE: 승인은 "되돌릴 수 없는 것"(병합, 원격 push)에만. 계획(완료 기준)은 실행 전 편집 가능해야 하며, 사용자들은 계획을 **중간에도** 고칠 수 있기를 원했다 → 기준은 구현 중에도 수정 가능하게.

**Copilot Workspace (spec → plan → implement → PR)**
- **[벤더]** Copilot Workspace는 spec(현재 상태와 원하는 상태) → plan(바꿀 파일과 각 파일에서 할 일) → 구현 흐름이며, 모든 단계가 "완전히 편집 가능"하고 단계마다 조종(steer)하도록 설계 — [GitHub Blog, 5 tips for Copilot Workspace](https://github.blog/ai-and-ml/github-copilot/5-tips-and-tricks-when-using-github-copilot-workspace/); 기원과 사용자 연구 언급은 [Copilot Workspace user manual, origins](https://github.com/githubnext/copilot-workspace-user-manual/blob/main/origins.md)
  - 실사용 후기: 생성된 계획에서 빠진 버튼 동작을 구현 전에 계획 편집으로 고쳤다 — [Coveros (2차)](https://www.coveros.com/inside-look-github-copilot-workspace/)
  - ↳ ADE: spec의 "현재 상태 / 원하는 상태" 두 칸 형식은 완료 기준을 단순하게 보이는 좋은 패턴. 기호 대신 평문 두 줄.

### Inferences
- 실증 연구 3편(Microsoft 17명, KAIST 19명, 포지션 논문)이 모두 "**계획에 집중, 검증은 증거로, 반복 지침은 자산화**"로 수렴한다. ADE 흐름(정의→검증→리뷰→규칙 승격)은 연구와 맞다. 복잡도 불만은 **단계 수보다 각 단계의 표현(기호, 서랍, 용어)**에서 온다고 보는 것이 타당하다.
- 사람은 실시간 감시를 거의 하지 않는다 → 진행 표시는 최소화하고, 사람의 시간은 "기준 승인"과 "증거·지적 판정"에 쓰게 한다.

### Gaps
- Copilot Workspace의 공식 사용자 연구 결과 보고서는 찾지 못했다. 서비스 종료 여부·시점도 이번 세션에서 1차 출처로 확인하지 못했다.
- AI 생성 **PR** 리뷰 행동을 통제 실험으로 측정한 동료 심사 연구는 찾지 못했다.
- [Software Delegation Contracts, arXiv 2606.17099](https://arxiv.org/pdf/2606.17099)는 리뷰 가능성 측정을 다루지만, 저자들이 연구 전체를 AI 연구 보조가 수행했다고 밝혀 제외.

---

## 4. 산업 패턴: Anthropic, OpenAI Codex, GitHub, Cursor, Devin, Jules, Microsoft HAX — 기본으로 무엇을 숨기고 무엇을 보여주나

### Takeaway
주요 제품은 공통으로 **기본 화면에는 결과(요약·diff·PR)와 증거 링크만** 보여주고, 상세 로그·추론은 클릭 한 번 뒤에 둔다. 사람의 승인은 **계획(선택적)과 병합(필수)**에 집중되고, 중간 행동 승인은 샌드박스·분류기·허용 목록으로 줄이는 추세다.

### Cited Findings
- **[벤더] OpenAI Codex**: 작업 결과에 터미널 로그·테스트 출력 인용(citation)을 붙여 각 단계를 추적 가능하게 하고, 불확실하거나 테스트가 실패하면 이를 명시해 사용자가 다음 행동을 정하게 한다 — [OpenAI, Introducing Codex](https://openai.com/index/introducing-codex/) (검색에서는 번역판 확인, 영어 원문 문구는 미확인)
  - ↳ ADE: "기준 ↔ 관찰 증거" 연결의 직접 선례. 기준 옆에 증거 링크(로그 줄, 스크린샷)를 붙이고, 실패·불확실은 평문으로 먼저 말한다.
- **[벤더] GitHub Copilot coding agent**: 결과를 draft PR로 내며 사람이 리뷰·병합한다. 세션 로그(추론·도구 사용)는 PR 타임라인의 "View session"으로 열고, 로그 화면에서 세션을 중지할 수 있다 — [GitHub Docs, Using the Copilot coding agent logs](https://docs.github.com/en/enterprise-cloud@latest/copilot/using-github-copilot/coding-agent/using-the-copilot-coding-agent-logs)
  - ↳ ADE: 로그는 기본 숨김, 결과물(PR)에서 한 번에 열람 + 중지 버튼. ADE의 단계 서랍도 "기본 접힘, 결과에서 링크로 열기"가 같은 패턴.
- **[벤더/2차] Google Jules**: 코드 수정 전 계획을 제시해 승인받는다. 한 실사용 리뷰에 따르면 5분 내 응답이 없으면 스스로 진행하며, API에서는 민감 저장소에 계획 승인을 필수로 켤 수 있다 — [Jules docs: Reviewing code changes](https://jules.google/docs/code/); [Zack Proser 리뷰 (2차)](https://zackproser.com/blog/google-jules-review)
  - ↳ ADE: 계획(기준) 승인을 "기본 필수"가 아니라 **위험도에 따라 필수/선택**으로 두는 선례. 저위험 작업은 기준 초안을 보여주고 이의가 없으면 진행.
- **[벤더] Anthropic Claude Code**: 기본은 행동별 수동 승인이지만, 승인율 93%와 approval fatigue를 근거로 auto mode(분류기)·샌드박스로 프롬프트를 줄였다. 다만 auto mode는 "고위험 인프라의 신중한 사람 리뷰를 대체하지 않는다"고 명시 — [Anthropic Engineering, auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode)
- **[벤더] Anthropic 실사용 데이터**: 복잡한 작업에서 Claude가 스스로 멈춰 묻는 빈도가 사람이 끼어드는 빈도보다 높다. Claude가 멈추는 이유 상위: 접근 방식 선택 제시(35%), 진단 정보 수집(21%), 모호한 요청 명확화(13%). 사람이 끼어드는 이유 상위: 맥락 누락·수정(32%), 느림·멈춤·과잉(17%) — [Anthropic, Measuring AI agent autonomy](https://www.anthropic.com/research/measuring-agent-autonomy)
  - ↳ ADE: 사람에게 오는 질문의 1/3이 "접근 방식 선택"이다. ADE의 기존 질문 UI(QuestionExchange)를 **유일한 중간 개입 지점**으로 삼고, 단계 막대에 별도 알림을 만들지 않는 것이 단순하다.
- **[벤더] Anthropic Claude Code 팀 내부 리뷰**: 위험도별 승인 0/1/2명, 에이전트 승인은 사람 승인으로 세지 않음, 합의된 AI 지적만 게시 — [Osmani et al., How the Claude Code team does code review](https://claude.dev/blog/solving-code-review-at-anthropic/) (배경 분석 B)
- **[동료 심사/툴킷] Microsoft HAX Toolkit**: 18개 지침, 디자인 패턴 라이브러리, HAX Workbook(팀이 지침별 우선순위를 정하는 도구), 실패 시나리오를 미리 점검하는 Playbook 제공 — [Microsoft HAX Toolkit](https://www.microsoft.com/en-us/haxtoolkit/)
  - ↳ ADE: Workbook 방식처럼 18개 중 **우선 지침 5~6개만 고르고 나머지는 의도적으로 생략**하는 것이 툴킷의 권장 사용법과도 맞다.

### Inferences
- 기본 표시 vs 숨김을 요약하면:

| 기본 표시 | 기본 숨김(클릭 한 번) |
|---|---|
| 결과 요약, diff/PR, 실패·불확실 고지, 증거 링크 | 전체 로그, 추론 과정, 도구 호출 목록 |
| 사람이 결정할 질문(접근 방식 선택 등) | 중간 행동 승인(샌드박스·분류기로 대체) |
| 병합 버튼과 차단 사유 | 단계별 내부 상태 |

- Cursor·Devin에 대한 1차 UX 자료는 이번 세션에서 확보하지 못했다(아래 Gaps). 그러나 Codex·GitHub·Jules·Anthropic 4곳이 같은 패턴을 보이므로 위 표는 업계 기본값으로 볼 수 있다.
- ADE의 "작업 헤더 + 단계 막대 + 다음 행동 + 서랍"은 업계 제품보다 **기본 표시 요소가 많다**. 업계 패턴에 맞추면 기본 화면은 "지금 상태 한 줄 + 다음 행동 하나"로 줄고, 단계 막대는 서랍 안으로 갈 수 있다.

### Gaps
- Cursor(background agents), Devin(plan review, Devin Review)의 공식 UX 문서는 이번 검색에서 찾지 못했다.
- Codex 영어 원문의 citation 관련 정확한 문구는 미확인(번역판만 검색됨).
- Jules의 "5분 후 자동 진행"은 2차 리뷰 출처뿐이다.

---

## 5. 출처·귀속(provenance) 표시: 기호 범례가 효과적인가, 평문 라벨이 나은가

### Takeaway
근거는 평문 라벨 쪽이 분명하다. 보편적으로 인식되는 아이콘은 집·인쇄·검색 정도뿐이고, 새로운 기호는 학습·기억되지 않으면 기능 자체가 쓰이지 않는다. ADE의 ■▲◆●◌처럼 **추상 기호에 범례를 붙이는 방식은 사용자가 매뉴얼을 필요로 하는 직접 원인**일 가능성이 높다. "누가 정했는가"는 "Claude 제안", "내가 승인", "리뷰어 지적" 같은 짧은 텍스트가 낫다.

### Cited Findings
- **[전문가 가이드, NN/g]** 보편적으로 인식되는 아이콘은 극소수(집, 인쇄, 돋보기)뿐이다. 아이콘에는 항상 보이는 텍스트 라벨이 필요하며, hover 시에만 보이는 라벨은 상호작용 비용을 늘린다. 적절한 아이콘을 떠올리는 데 5초 이상 걸리면 그 아이콘은 의미 전달에 실패할 가능성이 높다. 의미가 불분명한 비표준 아이콘(기록용 시계 아이콘)은 테스트 참가자 누구도 클릭하지 않았다 — [NN/g, Icon Usability](https://www.nngroup.com/articles/icon-usability/)
  - ↳ ADE: ■▲◆●◌는 기하 도형이라 의미와의 연결 고리가 없다(시계보다도 약함). 5초 규칙에 비춰 "누가 결정했는가", "검증 증거 있음" 같은 개념은 아이콘으로 표현하기 어려운 개념이다.
- **[동료 심사]** 최종 사용자 응용 프로그램에서 텍스트 라벨만 / 아이콘만 / 둘 다 조건을 비교한 실험에서, 초기 학습 시 라벨이 있는 조건이 아이콘만 있는 조건보다 성능이 좋았고, 아이콘의 이점은 익숙해진 뒤에만 나타났다 — [Wiedenbeck, Behaviour & Information Technology 1999, DOI 10.1080/014492999119129](https://doi.org/10.1080/014492999119129) (세부 수치는 원문 미확인, 2차 요약 기준: [uxdesign.cc](https://uxdesign.cc/uipocalypse-who-speaks-iconese-10f2971a1793))
  - ↳ ADE: 개인용 앱이라도 사용 빈도가 낮은 기호(병합 후 감시, 규칙 승격)는 익숙해질 기회가 적어 라벨이 필요하다.
- **[2차]** ISO 기반 연구에서 아이콘은 인식률 약 60% 이상이어야 "식별 가능"으로 본다는 기준이 인용됨 — [svgowl (2차)](https://svgowl.com/blog/how-to-choose-icons-that-actually-improve-ux) (원 연구 미확인)
- **[동료 심사]** Amershi G11(왜 그렇게 했는지 설명)과 G16(사용자 행동의 결과를 알림)은 귀속 정보를 "설명"으로 다룬다 — [Amershi et al., CHI 2019](https://doi.org/10.1145/3290605.3300233)
- **[프리프린트]** 개발자는 에이전트가 낸 요약·근거를 "훑어보는" 휴리스틱을 쓴다(위 3절) — [Dhanorkar et al., arXiv 2606.05391](https://arxiv.org/html/2606.05391v1)
  - ↳ ADE: 훑어보기에는 문장형 라벨이 기호보다 빠르다. 예: "기준 3개 중 2개 증거 확인됨 · 1개 증거 없음(병합 차단)".
- **[벤더]** Codex는 귀속을 기호가 아니라 **인용 링크**(어떤 로그·파일에서 왔는지)로 표시한다 — [OpenAI, Introducing Codex](https://openai.com/index/introducing-codex/); GitHub는 커밋에서 세션 로그로 연결한다 — [GitHub Docs](https://docs.github.com/en/enterprise-cloud@latest/copilot/using-github-copilot/coding-agent/using-the-copilot-coding-agent-logs)
  - ↳ ADE: "누가 결정했나"는 기호 대신 **주체 이름 + 시점 + 원문 링크**("Claude 제안 → 내가 승인, 14:02")로. 색은 상태(통과/차단)에만 보조로 쓴다.

### Inferences
- 기호 체계를 유지하고 싶다면 최소 조건은: (1) 항상 보이는 텍스트 라벨과 함께 쓰기, (2) 기호 수를 줄이기(5개는 범례 없이 기억하기 어렵다), (3) 의미가 있는 기호(✓, ✕, 자물쇠 등 관습적 기호)로 교체. 가장 단순한 선택은 **기호를 제거하고 평문 라벨만 쓰는 것**이다.
- 사용자가 "매뉴얼 없이는 못 쓰겠다"고 한 증상은 NN/g의 "모호한 아이콘 = 버려진 기능"과 정확히 일치한다.

### Gaps
- AI 에이전트 UI에서 **귀속(provenance) 표시 방식**(기호 vs 텍스트 vs 링크)을 직접 비교한 실증 연구는 찾지 못했다. 위 결론은 일반 아이콘 사용성 연구와 산업 사례에서 추론한 것이다.
- Wiedenbeck 1999의 정확한 실험 수치는 원문을 열어 확인하지 못했다.
