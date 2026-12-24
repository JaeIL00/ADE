# 누구 차례인지 한 문장으로 말하게 하라

Claude ADE의 작업 흐름(정의 → 구현 → 검증 → 리뷰 → 병합 → 병합 뒤 감시)은 그대로 둬도 됩니다. 실증 연구와 업계 제품이 이 흐름을 지지합니다. 매뉴얼이 필요해진 원인은 흐름이 아니라 표현입니다. 대화 열 위의 틀에 기억해야 하는 신호가 7~8종 동시에 놓입니다. 단계 칸마다 붙은 부상태, 위험 숫자 0~3, 회차를 가리키는 두 표기("2회차", "↺1"), 증거 점(■■○◆), 출처 기호 5종(■▲◆●◌), 심각도, 커밋 해시가 그것입니다. 여기에 결정이 아닌 전환 버튼([검증으로], [Claude에게 실행 요청], [판정하기], [구현으로 보내기])이 결정 버튼과 같은 자리에 섞입니다. 이 보고서의 권고는 세 갈래입니다. 첫째, 모든 상태를 **"누구 차례인가 + 지금 할 일" 한 문장**으로 번역하고, 그 문장을 단계 서랍의 손잡이로 삼습니다. 그러면 작업 머리의 위험 배지·부상태와 서랍 요약 줄이 한 줄로 합쳐집니다. 둘째, 범례가 필요한 코드(기호, 위험 숫자, 회차 기호, 해시)를 **평문 라벨**로 바꿉니다. 셋째, **결정이 아닌 전환은 자동화**합니다. 그러면 사람이 손대는 곳은 기준 승인, 지적 판정, PR 만들기, 병합으로 줄어듭니다. 또 단계 개념은 Claude가 대화 속에서 전환 순간에 한 줄로 설명하게 해, **대화 자체가 설명서 역할**을 하게 합니다. 사용자가 확정한 8개 결정은 모두 유지합니다. 단순해졌는지는 인지 워크스루, 첫 클릭 테스트, 단어 인식 테스트, 그리고 "1차 줄 신호 4개 이하·강조 버튼 1개·펼침 2단계 이하" 같은 구조 검사로 확인합니다.

## 흐름은 연구와 맞고, 매뉴얼을 부르는 것은 표현이다

먼저 지켜야 할 것부터 짚습니다. 숙련 개발자 19명을 관찰한 KAIST 연구에서 개발자들은 감독 부담에 세 가지로 대응했습니다. **계획에 노력을 모으고, 감독 일부를 다른 에이전트에 넘기고, 반복되는 지침을 규칙·스킬 같은 재사용 자산으로 바꿨습니다** ([Park et al., arXiv 2609.24234](https://arxiv.org/abs/2609.24234v1)). 이 셋은 ADE의 정의 단계, 독립 AI 리뷰, 규칙 승격과 하나씩 맞물립니다. Microsoft의 17명 인터뷰도 같은 결과를 냈습니다. 개발자는 실시간 감시를 거의 하지 않았고, 계획을 결과의 대리로 보고 사후 리뷰에 힘을 쏟았습니다 ([Dhanorkar et al., arXiv 2606.05391](https://arxiv.org/html/2606.05391v1)). Google Jules도 "AI가 만든 계획을 사람이 승인 → 실행 → PR 게시"라는 같은 뼈대를 씁니다 ([Jules Docs](https://jules.google/docs/review-plan/)). 그러니 **단계를 줄이는 것이 답이 아닙니다. 각 단계가 화면에 나타나는 방식을 줄여야 합니다.**

목업 23-F를 그대로 읽으면 문제가 구체적으로 보입니다. 23-F-06(수정 루프)의 작업 머리 한 줄에는 "정의 · 구현 2회차 · 검증 다시 · 리뷰 ↺1 · 병합 · 위험 3 · [검증으로] Claude 작업 중"이 함께 있습니다. 23-F-02의 서랍 요약은 "■ ■ ○ ◆ 증거 2/3 · 리뷰 1 · 변경 3개 · +42 −8"입니다. 작업 기억은 평균 **약 4 chunk**밖에 담지 못합니다 ([Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/)). 그런데 첫 줄에서 해석해야 하는 독립 신호가 이미 그보다 많습니다. NN/g는 **펼침(disclosure) 레벨이 2를 넘으면 사용자가 레벨 사이에서 길을 잃는다**고 정리합니다 ([NN/g Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/)). ADE는 머리, 서랍 요약, 서랍 본문, 대화 탭이 상시 쌓이고 서랍 안에 다시 기호와 pill이 있어서 이 경계를 넘습니다. 사용자는 설명서를 읽지 않고 바로 일하려 하며(production bias), 새 화면을 이미 아는 모델로 해석합니다(assimilation bias) ([Carroll & Rosson 요약, NN/g](https://www.nngroup.com/alertbox/activeuserparadox.html)). 따라서 범례를 외워야 다음 행동을 알 수 있는 설계는 그 자체로 실패 조건입니다.

기호 문제는 특히 심각합니다. 23-F 안에서 **◆ 하나가 세 가지 뜻으로 쓰입니다.** 구현 단계 서랍에서는 "리뷰에서 판정할 기준"(23-F-02), 리뷰 계획에서는 "모델이 제안한 스킬"(23-F-04), 지적 행에서는 "AI가 판단함"(23-F-05)입니다. ▲도 "지울 수 없는 규칙 기준"과 "규칙이 고른 스킬" 두 뜻이고, ○는 "아직 없음"과 "감시 중"을 오갑니다. WWDC26은 **"똑같아 보이는 것은 똑같이 동작해야 한다"**고 말합니다 ([WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)). NN/g 아이콘 연구에서는 의미가 불분명한 비표준 아이콘을 **테스트 참가자 아무도 누르지 않았고**, 거의 모두가 알아보는 아이콘은 집·인쇄·검색 정도뿐이었습니다 ([NN/g Icon Usability](https://www.nngroup.com/articles/icon-usability/)). 라벨·아이콘·둘 다를 비교한 실험에서도 **처음 쓸 때는 라벨이 있는 조건이 아이콘만 있는 조건보다 나았습니다** ([Wiedenbeck 1999](https://doi.org/10.1080/014492999119129)). ■▲◆는 시계 아이콘보다도 의미와의 연결 고리가 약한 기하 도형입니다. 이 점은 분명히 해 둡니다. 에이전트 UI에서 출처 표시 방식(기호 대 글자)을 직접 비교한 실증 연구는 찾지 못했습니다. 위 결론은 일반 아이콘 사용성 연구와 업계 사례를 근거로 한 추론입니다.

마지막 원인은 사람이 누르는 버튼의 성격이 섞여 있다는 점입니다. 23-F 흐름에서 사람이 누르는 곳을 세면, 위험 3 작업 하나를 병합까지 끝내는 데 **약 13번**을 누릅니다. 그중 [검증으로](2회), [Claude에게 실행 요청], [판정하기], [구현으로 보내기]는 판단이 아니라 다음 칸으로 넘기는 클릭입니다. Claude Code 사용자는 수동 권한 요청의 **93%를 승인**했고, Anthropic은 이를 주의력이 떨어지는 "approval fatigue"로 봅니다 ([Anthropic, Claude Code auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode)). Anthropic은 또 모든 행동에 승인을 의무화하면 **"안전 이득 없이 마찰만"** 생긴다고 권고합니다 ([Anthropic, Measuring agent autonomy](https://www.anthropic.com/research/measuring-agent-autonomy)). 전환 클릭이 많을수록 정말 중요한 판정 클릭의 무게도 함께 가벼워집니다.

## 빼고, 합치고, 말로 바꿀 스무 가지

아래 권고는 모두 사용자 결정 안에서 움직입니다. 단계 자체, 정의 단계와 Claude 초안 기준, ADE 안의 병합 버튼, 자동 AI 리뷰와 다중 스킬 자동 선택, 문서 전용 통과, 위험도 등급, scripts 경고, 층 1 대화 그리드는 건드리지 않습니다. 바꾸는 것은 그것들이 **화면에 나타나는 방식**뿐입니다.

### 빼기: 지금 의미 없는 것은 그리지 않는다

| 지금 설계 | 권고 | 근거 |
|---|---|---|
| ■▲◆●◌ 출처 기호 체계와 범례 | 1차 화면에서 없애고, 서랍 상세에서도 글자로 씀("실행 결과", "규칙", "AI 판단", "내 판단", "CI") | 라벨 없는 임의 기호는 초기 사용에서 가장 나쁜 조건 ([Wiedenbeck](https://doi.org/10.1080/014492999119129)); 낯선 패턴에는 단어를 붙이라 ([WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)); Primer는 상태 5개에도 항상 텍스트 라벨을 붙임 ([Primer State label](https://primer.style/components/state-label)) |
| 단계 칸 안의 부상태("1회차", "2/3", "자동 리뷰", "내 차례", "↺1") | 단계 칸에는 이름만 두고 지금 단계만 굵게. 부상태는 상태 문장(아래 "합치기")으로 옮김 | Stepper는 현재 단계 하나만 색·굵기로 강조하고 이름은 짧게, "stepper 안의 stepper" 금지 ([Material M1 Steppers](https://m1.material.io/components/steppers.html)) |
| 전환 버튼 [검증으로], [Claude에게 실행 요청], [판정하기] | 자동 진행. Claude가 "다 됐다"고 하면 ADE가 기준 확인을 시작하고, 빠진 증거 실행도 한 번 자동 요청하고, 리뷰가 끝나면 서랍이 판정 화면으로 바뀜 | 업계 공통 문법은 "조건 충족 → 자동 진행, 사람은 예외만" ([GitLab auto-merge](https://docs.gitlab.com/user/project/merge_requests/widgets/), [Graphite](https://graphite.com/docs/best-practices-for-reviewing-stacks), [Vercel](https://vercel.com/docs/deployment-checks)); 정보 수집·분석 단계는 높게 자동화 ([Parasuraman et al. 2000](https://doi.org/10.1109/3468.844354)) |
| Claude 차례일 때 비활성 다음 행동 버튼("[검증으로] Claude 작업 중") | 버튼 자리에 상태 글만 둠. 멈추기는 입력창의 중단 버튼으로 | GitLab은 실패한 배포 정보를 숨기고, Graphite는 지금 의미 없는 토글을 비활성 처리 ([GitLab](https://docs.gitlab.com/user/project/merge_requests/widgets/), [Graphite](https://graphite.dev/docs/merge-when-ready)); 상태 정보는 수동적으로 보여 줌 ([HIG Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback)) |
| 기준·지적 행마다 붙은 커밋 해시(a4f2c8d) | 병합 시트에서만 "지금 코드와 일치" 한 줄로. 해시는 hover로 | 설명은 신뢰와 결정에 영향을 주는 것만 ([PAIR Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)) |
| 병합 뒤 7일 동안 서랍 자동 펼침 | 접어 둠. 문제(main에서 기준 실패, Revert 감지)나 규칙 승격 제안이 생길 때만 "내 차례"로 올림 | 사람은 오래 감시하는 일에 약함 ([Bainbridge 1983](https://doi.org/10.1016/0005-1098(83)90046-8)); Jules는 "완료" 또는 "입력 필요"일 때만 알림 ([Jules Docs](https://jules.google/docs/)) |
| 대화가 하나뿐일 때도 보이는 대화 탭 줄 | 리뷰 대화가 생겨 대화가 둘 이상일 때만 탭 줄을 보임 | "단순한 인터페이스에서는 모든 요소가 자리를 얻어야 한다" ([WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)) |

### 합치기: 같은 질문에 답하는 것은 한 자리로

| 지금 설계 | 권고 | 근거 |
|---|---|---|
| 작업 머리(목표·단계·위험 배지·버튼) + 서랍 요약 줄(점·분수·변경 수) | 머리에는 **목표 · 단계 이름 · 다음 행동 버튼**만 둠. 서랍 손잡이는 **상태 문장** 하나가 되고, 위험·회차·증거 수가 모두 여기로 들어감 | GitHub는 merge box를 "준비됐나 + 다음 행동" 한 줄 요약으로 압축해 맨 위로 올리고, 세부는 그 요약을 눌러 들어가게 했음 ([GitHub Overview page](https://github.blog/changelog/2026-12-05-new-pull-request-overview-page-in-public-preview/), [merge status 2026-03](https://github.blog/changelog/2026-03-05-quick-access-to-merge-status-in-pull-requests-in-public-preview/)); 펼침 라벨은 무엇이 숨었는지 말해야 함 ([HIG Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls)) |
| 출처 5종(관찰/규칙/AI/사람/CI) | 판단에 필요한 **3 범주**로: "실행해서 확인됨" / "AI 판단 — 내가 판정" / "아직 확인 안 됨". 규칙·CI는 "확인 방법" 글로 내림 | confidence 형식은 categorical이 단순한 후보 ([PAIR](https://pair.withgoogle.com/chapter/explainability-trust/)); 확신이 낮으면 보여 주는 방식을 바꿔 사람에게 확인을 받으라 ([HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)); 검증 비용을 낮출 때만 과의존이 줄었음 ([Vasconcelos et al. 2023](https://doi.org/10.1145/3579605)) |
| 리뷰 진행 중 서랍의 스킬 3행(▲/◆ 선택 이유 포함) | 한 줄 진행 표시: "리뷰 3개 중 1개 끝 · 보안, 코드, 성능". [스킬 바꾸기]는 글자 링크로 남김 | 가능하면 진행률을 수치로 보여 주고, 하는 일을 구체적으로 적으라 ([HIG Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators)); 여러 과정은 전체 진행 하나로 ([Material ProgressIndicator](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)) |
| "2회차"와 "↺1" 두 표기 | 하나로 통일. 두 번째부터만 "다시 확인 중 (2번째)"로 표시 | 회상(recall)보다 재인(recognition) ([NN/g Recognition and Recall](https://www.nngroup.com/articles/recognition-and-recall/)) |
| 판정 3지선다를 지적마다 처음부터 고르기 | 기본값을 미리 채움(중요·보통 = 고치기, 사소 = 나중). 사람은 바꿀 것만 바꿈 | 기본값이 선택을 크게 좌우함: opt-out 82% 대 opt-in 42% ([Johnson & Goldstein 2003](https://joe-prod.ama-assn.org/sites/joedb/files/2018-07/jdsc1-0509.pdf)); 확실한 것은 기본값으로, 불확실한 것만 묻기 ([Horvitz 1999](https://doi.org/10.1145/302979.303030)) |
| 판정 완료 후 [구현으로 보내기] / 고칠 것 없을 때 병합 경로 | 마지막 판정이 끝나면 머리 버튼이 결과를 말함: "고칠 것 2개 Claude에게 보내기" 또는 "병합…" | Devin은 "Approval required" 대신 기다리는 구체 승인 이름을 표시 ([Devin Release Notes](https://docs.devin.ai/release-notes/overview)); 첫 클릭이 맞으면 과업 성공률이 크게 오른다는 보고(크기는 논쟁 중) ([MeasuringU](https://measuringu.com/?p=193)) |

### 말로 바꾸기: 외워야 하는 코드를 읽으면 되는 문장으로

| 지금 설계 | 권고 문구 예 | 근거 |
|---|---|---|
| "위험 3" 배지 | "보안 영향 큼 · 인증 코드 변경 → 보안 리뷰 필수". 낮은 위험은 머리에 표시하지 않고 서랍 상세에만 둠. 숫자 등급은 데이터와 툴팁에 유지 | 통계 jargon 대신 사람들이 아는 개념으로 ([HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)); 기술이 아니라 영향을 설명 ([PAIR Mental Models](https://pair.withgoogle.com/chapter/mental-models/)); GitLab은 낮은 정책을 차단 없이 알림만(warn mode) ([GitLab](https://docs.gitlab.com/user/project/merge_requests/widgets/)) |
| 증거 "흐려짐" | "코드가 바뀌어 기준을 다시 확인하는 중" — 다시 실행은 자동 | 필수 check가 skip되면 "pending"으로 보여 영원히 기다리게 되는 GitHub 혼란 사례 ([GitHub Docs](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)); 진행이 멈추면 무엇이 문제고 무엇을 할 수 있는지 말하라 ([HIG Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators)) |
| 단계별 제각각의 상태 표현 | 고정 어휘 5개: **내 차례 / Claude 작업 중 / 자동 확인 중 / 막힘 / 끝**. 모든 단계는 이 중 하나와 "할 일 한 줄"로 표현 | App Store Connect는 빨강(당신이 할 일)·노랑(진행 중)·초록(끝)과 문장형 상태 이름을 씀 ([App Store Connect Help](https://developer.apple.com/help/app-store-connect/reference/app-and-submission-statuses/)); Devin은 Working/Ready/Blocked/Inactive 4그룹 ([Devin](https://docs.devin.ai/release-notes/overview)) |
| 버튼 라벨 "검증으로", "판정하기" | 결과를 말하는 동사구: "이 기준으로 시작", "PR 만들기", "고칠 것 2개 Claude에게 보내기", "병합…" | 여러 단계 흐름에서는 버튼 라벨로 다음 단계를 알려 주라 ([HIG Writing](https://developer.apple.com/design/human-interface-guidelines/writing)); 하트 아이콘 대신 결과를 말하는 문구로 바꾼 사례 ([WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)) |
| 단계 개념은 화면 구조로만 전달 | 전환 순간 Claude가 대화에 한 줄로 안내: "PR #42를 만들었고, 다른 Claude가 리뷰합니다. 기록은 '리뷰' 탭에 있어요" | 사람은 짧고 명시적인 정보가 필요한 바로 그 순간에 나타날 때 잘 배움 ([PAIR Mental Models](https://pair.withgoogle.com/chapter/mental-models/)); 설명은 그 UI 근처에 맥락으로 ([HIG Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)); 실제 과업으로 바로 시작하는 Minimal Manual이 더 빨리 배우게 함 ([Carroll et al. 1987](https://pure.psu.edu/en/publications/the-minimal-manual/)) |
| "리뷰 대화는 읽기 전용입니다" | "이 대화는 리뷰어 Claude의 기록입니다. 코드를 쓴 Claude와 다른 Claude가 봅니다. 고칠 일은 위에서 판정해 보내세요" | 왜 그렇게 하는지 설명하라(G11), 사용자 행동의 결과를 알려라(G16) ([Amershi et al. 2019](https://doi.org/10.1145/3290605.3300233)) |
| 문서 전용 통과, scripts 경고 | "문서만 바뀜 · 증거 없이 병합할 수 있어요" / "package.json의 test 명령이 바뀌었어요. 이 테스트 결과를 믿기 전에 바뀐 줄을 보세요 [보기]". 병합 시트 맨 위, popover 금지 | 경고를 popover에 넣지 말라 ([HIG Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)); 실패·막힘을 목록 맨 위로 ([GitHub merge box](https://github.blog/changelog/2024-12-03-improved-pull-request-merge-experience-now-in-public-preview)) |

지금 설계에서 이미 말로 잘 되어 있어 **그대로 둘 것**도 있습니다. "Claude는 모두 통과라고 했지만 기준 3의 실행 기록이 없습니다"라는 대조 문구가 대표적입니다. AI 설명은 AI가 틀렸을 때도 수용률을 높입니다 ([Bansal et al. 2021](https://doi.org/10.1145/3411764.3445717)). 그래서 Claude의 주장과 관찰 기록이 다를 때 그 차이를 평문으로 드러내는 장치는 신뢰 보정의 핵심입니다. Codex가 결과에 터미널 로그와 테스트 출력을 인용으로 붙이는 방식과도 같습니다 ([OpenAI, Introducing Codex](https://openai.com/index/introducing-codex/)). 비활성 버튼 옆에 이유를 쓰는 규칙도 맞습니다. 다만 **사람이 직접 풀 수 있는 막힘**("diff를 열어 보면 병합할 수 있어요", "판정 2개 남음")에만 쓰고, Claude가 일하는 중인 상태에는 쓰지 않습니다.

## 사람의 손은 결정에만 닿고, 전환은 저절로 흐른다

단순화의 중심축은 하나입니다. 사람이 화면을 볼 때 실제로 묻는 질문은 "지금 몇 단계인가"가 아닙니다. **"지금 내 차례인가, 그렇다면 무엇을 하나"**입니다. Jules는 알림 조건을 "완료"와 "입력 필요" 둘로만 둡니다 ([Jules Docs](https://jules.google/docs/)). Devin은 사이드바를 작업 중·준비됨·막힘으로 묶습니다 ([Devin](https://docs.devin.ai/release-notes/overview)). 단계(어디)와 차례(누구)를 분리하면 단계 표시줄은 위치만 알려 주면 되고, 나머지 모든 정보는 차례 문장 하나로 모입니다. `deriveFlow`가 이미 순수 함수로 상태를 계산하므로, 반환값에 `{차례, 문장, 다음 행동}`을 더하는 정도면 구현할 수 있습니다.

신뢰 연구도 같은 방향입니다. 목표는 신뢰를 높이는 것이 아니라 **실제 능력에 맞추는 것**입니다 ([Lee & See 2004](https://doi.org/10.1518/hfes.46.1.50_30392)). 사람은 검증 비용이 높으면 합리적으로 과의존하고, 설명이 검증 비용을 낮출 때만 과의존이 줄었습니다 ([Vasconcelos et al. 2023](https://doi.org/10.1145/3579605)). 그러니 레버는 승인 클릭을 더하는 것이 아닙니다. **기준 문장 옆에 증거를 바로 붙이는 것**입니다. 강제로 생각하게 만드는 장치(cognitive forcing)는 과의존을 줄였지만 사용자가 가장 싫어한 설계였습니다 ([Buçinca et al. 2021](https://doi.org/10.1145/3449287)). 그러므로 "위험 파일 diff를 직접 열어야 병합 가능" 같은 강제 확인은 **고위험 변경에만** 남기고, 낮은 위험에서는 쓰지 않는 것이 근거에 맞습니다. 되돌리기 어렵거나 바깥으로 나가는 행동(병합, PR 게시)에만 사람의 허락을 받는 Magentic-UI의 action guard도 같은 선을 긋습니다 ([Mozannar et al., arXiv 2507.22358](https://arxiv.org/abs/2507.22358)).

이 원칙을 적용한 흐름 초안은 아래와 같습니다. 예시 작업은 목업과 같은 "로그인 폼"(인증 경로, 높은 위험)입니다.

| # | 상태 문장 (서랍 손잡이) | 머리 버튼 (유일한 강조 버튼) | 서랍 | Claude가 대화에서 하는 말 | 자동으로 일어나는 일 |
|---|---|---|---|---|---|
| 1 | **내 차례** · 완료 기준 4개를 확인하고 시작하세요 | 이 기준으로 시작 | 펼침: 기준 문장 4줄, 잠긴 2줄에 "보안 규칙으로 추가됨" | "인증 코드를 바꿀 예정이라 보안 기준 2개가 붙었어요. 고칠 곳은 말로 해도 됩니다." | 기준 초안, 위험 판단 |
| 2 | **Claude 작업 중** · 기준 4개 중 2개 확인됨 | 없음 | 접힘 | 도구 카드에 "기준 1 확인됨"(글자) | 명령 결과를 기준에 연결 |
| 3 | **자동 확인 중** · 기준 3 실행 중 (playwright) | 없음 | 접힘 | "기준 3은 실행 기록이 없어 지금 실행합니다." | 구현 완료 선언 → 빠진 증거 1회 자동 요청 |
| 3′ | **막힘** · 기준 3 실패: 대시보드로 이동하지 않음 | Claude에게 고치게 하기 | 실패한 기준만 펼침 | 실패 원인 요약 | — |
| 4 | **내 차례** · 기준 3개 실행 확인, 1개는 리뷰에서 봅니다 | PR 만들기 | 접힘 | — | — |
| 5 | **자동 확인 중** · 리뷰 3개 중 1개 끝 (보안·코드·성능) | 없음 | 한 줄 진행 | "PR #42를 만들었고 다른 Claude가 리뷰합니다. 기록은 '리뷰' 탭에 있어요." | PR 본문에 기준·증거, 스킬 자동 선택, 리뷰 탭 생성 |
| 6 | **내 차례** · 리뷰 지적 3개 판정 (중요 1) | 판정 중에는 비활성 + "판정 2개 남음" → 끝나면 "고칠 것 2개 Claude에게 보내기" | 펼침: 지적을 중요한 것부터, 판정 기본값 미리 선택 | — | — |
| 7 | **Claude 작업 중** · 지적 2개 고치는 중 (2번째) | 없음 | 접힘 | 지적 칩이 붙은 요청과 수정 진행 | 수정 후 기준 다시 실행, 바뀐 부분만 다시 리뷰 |
| 8 | **내 차례** · auth.mts 변경을 직접 열어 보면 병합할 수 있어요 | 병합… | 시트: 막힌 항목 맨 위, 통과는 "4개 통과" 한 줄 | — | 증거·판정이 지금 코드와 맞는지 확인 |
| 9 | **끝** · 병합됨. 문제가 생기면 알려 드려요 | 없음 | 접힘 | — | main에서 기준 다시 실행, CI·Revert 감시 |
| 9′ | **내 차례** · 같은 지적이 두 번째예요 — 규칙으로 막을 수 있어요 | 규칙 PR 만들기… | 그 제안만 펼침 | 근거 PR(#38, #42) | 새 규칙이 과거 실수 커밋에서 실패하는지 확인 |

목업 흐름 기준으로 세면 사람의 클릭은 **약 13번에서 약 9번**으로 줄어듭니다. 결정이 아닌 전환 클릭은 5번에서 0번이 됩니다. 남는 클릭은 기준 승인, PR 만들기, 지적 판정, 수정 보내기, 위험 파일 열기, 병합이고, 모두 사람이 책임지는 판단입니다. [PR 만들기]는 자동화하지 않고 클릭으로 남기기를 권합니다. PR은 저장소 바깥에 보이는 산출물이고 자동 리뷰의 사용 한도를 쓰기 시작하는 지점입니다. 개발자에게 익숙한 GitHub 모델에서도 자연스러운 이정표입니다. 사용자는 이미 "PR → 리뷰 → 병합"이라는 모델을 갖고 있고, 그 모델을 바꾸게 하는 일은 위험합니다 ([WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)). 자동 진행에는 조건이 하나 붙습니다. 자동 진행은 **반드시 끌 수 있어야 하고, 끄면 실제로 멈춰야 합니다.** Cursor에서는 PR 자동 생성 설정을 꺼도 동작하지 않는다는 불만이 나왔습니다 ([Cursor Forum](https://forum.cursor.com/t/cloud-agents-autocreatepr-false-not-working/145694)).

짧은 경로도 같은 문장 체계로 표현됩니다. 위험이 낮은 작업은 기준 초안을 보여 주되 **"이 기준으로 시작합니다 · 고치기"**로 바로 진행하는 Jules식 기본값을 고려할 만합니다. Jules는 응답이 없으면 계획을 자동 승인하며 "지켜볼 필요가 없다"고 말합니다 ([Jules Docs](https://jules.google/docs/review-plan/)). 이는 "위험 0~1은 건너뛰기 가능"이라는 현재 결정을 기본값 쪽으로 한 걸음 옮기는 것이므로 사용자 확인이 필요합니다. 문서만 바꾼 브랜치는 3·4번 행이 **"문서만 바뀜 · 증거 없이 PR을 만들 수 있어요"** 한 문장으로 대체됩니다. 이렇게 하면 결정 사항인 "증거 없이 통과"가 예외 규칙이 아니라 읽으면 이해되는 상태가 됩니다.

## 화면 틀은 두 줄과 조건부 탭으로 줄어든다

가운데 열 위쪽 틀의 전후는 다음과 같습니다. 대화가 가장 넓고 작업 정보가 대화 열 위쪽 틀에 있다는 결정은 그대로입니다. 바뀌는 것은 틀이 **상시 세 겹에서 두 줄로** 얇아지고, 각 줄이 대답하는 질문이 하나로 정해진다는 점입니다.

```
지금 (23-F-06)
┌ 로그인 폼 컴포넌트 구현 │ 정의 › 구현 2회차 › 검증 다시 › 리뷰 ↺1 › 병합 │ 위험 3 │ [검증으로] Claude 작업 중 ┐
│ 고칠 지적 2개 나중 1개 · 코드가 바뀌어 증거를 다시 실행해야 합니다              ⌄ │
│ [구현 대화] [리뷰 대화 · 읽기 전용]                                                │
│ 대화 …                                                                             │

권고
┌ 로그인 폼 컴포넌트 구현 │ 정의 · 구현 · 검증 · 리뷰 · 병합 (지금 단계만 굵게) │ (Claude 차례면 버튼 없음) ┐
│ Claude 작업 중 · 리뷰 지적 2개 고치는 중 (2번째)                                ⌄ │   ← 상태 문장 = 서랍 손잡이
│ [구현] [리뷰]   ← 대화가 둘 이상일 때만                                            │
│ 대화 …                                                                             │
```

첫 줄은 "어떤 작업이고 어디쯤인가", 둘째 줄은 "누구 차례이고 무엇을 하나"에 답합니다. WWDC17은 모든 화면이 "어디에 있나, 어디로 갈 수 있나, 지금 무슨 일이 일어나고 있나"에 답해야 한다고 말합니다 ([WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)). 두 줄이면 이 질문들에 답할 수 있습니다. 화면 전체에서 **강조(accent) 버튼은 머리 오른쪽 끝의 다음 행동 하나**뿐입니다. 서랍 안의 판정 버튼, [스킬 바꾸기], [diff 열기]는 모두 평범한 버튼이나 글자 링크로 둡니다. HIG는 toolbar의 primary action을 하나만, 오른쪽 끝에 두라고 하고 ([HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)), 강조 버튼은 view당 1~2개로 제한합니다 ([HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)). 판정 버튼은 머리가 아니라 각 지적 행 바로 옆에 둡니다. 컨트롤이 대상에 가까울수록 둘 사이의 관계를 짐작하기 쉽기 때문입니다 ([WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)). 병합은 지금처럼 sheet로 둡니다. sheet는 짧고 한 번에 끝나는 결정에 맞는 형식이고, 반드시 취소와 짝을 이뤄야 합니다 ([HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)).

층 1 대화 그리드의 칸 머리에는 5단계 표시줄 대신 **목표와 같은 상태 문장**을 둡니다. "내 차례"인 칸만 색과 글자로 강조합니다. 색만으로 의미를 전하지 말라는 HIG 원칙에 따라 색과 "내 차례"라는 글자를 항상 함께 씁니다 ([HIG Color](https://developer.apple.com/design/human-interface-guidelines/color)). 그리드는 여러 작업을 동시에 훑는 화면입니다. 이런 화면에서는 단순하고 익숙한 화면이 매우 짧은 노출에서도 더 좋게 판단된다는 결과가 특히 중요합니다 ([Tuch et al., Google Research 2012](https://research.google/pubs/the-role-of-visual-complexity-and-prototypicality-regarding-first-impression-of-websites-working-towards-understanding-aesthetic-judgments/)). 다만 이 연구는 사용성이 아니라 미적 첫인상을 측정했습니다.

사용자 결정이 각각 어떻게 보존되는지 정리합니다.

| 사용자 결정 | 권고안에서의 모습 |
|---|---|
| 대화가 중심, 작업은 대화 열 위쪽 틀 (옆 패널·입력창 위 띠 금지) | 틀은 그대로이고 높이만 줄어 대화가 더 넓어짐 |
| 정의 단계와 Claude 초안 기준 | 1번 상태. 출처 라벨은 "보안 규칙으로 추가됨"만 남김 |
| ADE 안 PR 병합 버튼 | 머리의 "병합…" → sheet, 에이전트 병합 금지 유지 |
| PR 생성 시 자동 AI 리뷰·다중 스킬 자동 선택 | 5번 상태. 스킬 목록 대신 진행 한 줄, [스킬 바꾸기] 유지 |
| 문서만 바꾼 브랜치는 증거 없이 통과 | 상태 문장 "문서만 바뀜 · 증거 없이 …" |
| 위험도 등급 존재 | 데이터·규칙·툴팁에 그대로. 화면에는 영향 문장으로 |
| package.json scripts 변경 경고 | 병합 시트 맨 위의 평문 경고 + [보기] |
| 층 1 실시간 대화 그리드 | 유지. 칸 머리만 상태 문장으로 |

반대 의견도 짚어 둡니다. 첫째, 숨기면 전체 기능에 대한 인식(awareness)이 떨어집니다. 기능을 줄인 레이어는 처음에 찾기는 쉽게 하지만 나머지 기능을 덜 알게 만듭니다 ([Findlater & McGrenere 2007](https://link.springer.com/doi/10.1007/978-3-540-74796-3_59)). 단계 칸 이름을 머리에 남기고 Claude가 전환마다 한 줄로 설명하게 하는 것이 이 비용을 줄이는 장치입니다. 둘째, ADE의 사용자는 곧 숙련자가 됩니다. 초보에게 유효한 안내는 숙련자에게 중복 부담이 됩니다 ([Kalyuga et al. 2003](https://ro.uow.edu.au/edupapers/136)). 그래서 Claude의 전환 안내 문장은 같은 작업 유형을 몇 번 반복한 뒤에는 생략하는 것이 맞습니다. 숙련자는 사전 승인에서 "보다가 끊기"로 옮겨 갑니다. 경험이 쌓일수록 완전 자동 승인 비율이 약 20%에서 40% 이상으로 오르는 동시에 개입도 늘었습니다 ([Anthropic, Measuring agent autonomy](https://www.anthropic.com/research/measuring-agent-autonomy)). 셋째, "화면당 강조 버튼 하나"의 효과를 정량으로 검증한 학술 연구는 찾지 못했습니다. 이 원칙의 근거는 디자인 시스템 지침과 선택 과부하 연구의 조절변수(복잡도·선호 불확실성)에 머뭅니다 ([Chernev et al. 2015](https://www.kellogg.northwestern.edu/faculty/research/detail/2015/when-product-assortment-leads-to-choice-overload-a-conceptual)).

## 단순함은 다섯 가지 시험으로 잰다

"매뉴얼 없이 이해되는가"는 감으로 판단하지 않고 측정할 수 있습니다. 권하는 조합은 설계 단계의 검사 두 가지, 사람 대상 테스트 두 가지, 사용 중 지표 한 가지입니다.

첫째는 **구조 검사**입니다. 목업을 만들 때마다 기계적으로 확인할 수 있는 규칙 다섯 개입니다. 1차 줄에서 해석해야 하는 독립 신호가 4개 이하인지 ([Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/)). 화면 전체에 강조 버튼이 1개인지 ([HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)). 펼침 레벨이 2 이하인지 ([NN/g](https://www.nngroup.com/articles/progressive-disclosure/)). 글자 없는 기호가 하나도 없는지 ([HIG Color](https://developer.apple.com/design/human-interface-guidelines/color)). 같은 기호·단어가 두 뜻으로 쓰이지 않는지 ([WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/))입니다. 현재 23-F는 다섯 중 최소 세 개(신호 수, 펼침 레벨, 기호 중의성)에서 걸립니다. 권고안은 다섯 개 모두를 통과하도록 설계했습니다.

둘째는 **인지 워크스루**입니다. 위 흐름 초안의 11개 상태마다 네 질문을 던집니다. 사용자가 올바른 효과를 원할까? 올바른 행동이 가능하다는 것을 알아챌까? 그 행동을 원하는 효과와 연결할까? 행동 뒤에 진척을 볼까? ([NN/g Cognitive Walkthroughs](https://www.nngroup.com/articles/cognitive-walkthroughs/)). 매뉴얼 의존은 주로 두 번째와 네 번째 질문에서 드러납니다. 그래서 "아니요"가 하나라도 나온 상태는 문장이나 버튼 라벨을 고칩니다.

셋째는 **첫 클릭 테스트와 5초 질문**입니다. ADE를 모르는 동료 개발자 3~5명에게 설명 없이 상태별 정지 화면을 보여 줍니다. 그리고 "지금 누구 차례인가요?", "다음에 무엇을 누르겠습니까?"를 묻습니다. 사용자 본인은 이미 모델을 알고 있어 결과가 편향되므로 반드시 외부인으로 해야 합니다. 첫 클릭 성공이 과업 성공을 87% 대 46%로 가른다는 보고가 널리 인용되지만, 재분석에서는 그보다 훨씬 작은 차이가 관찰되었습니다 ([MeasuringU](https://measuringu.com/?p=193)). 따라서 절대 기준보다는 지금 설계와 권고안을 비교하는 용도로 씁니다. 5초 테스트는 학술 근거를 확인하지 못한 실무 기법이므로 보조로만 씁니다.

넷째는 **단어 인식 테스트와 SUS**입니다. 현재 기호 ■▲◆●◌와 위험 "3", "↺1"을 하나씩 보여 주고 "무슨 뜻인가요?"를 묻습니다. 약 2주 뒤 같은 질문을 다시 해 기억되는지도 봅니다 ([NN/g Icon Usability](https://www.nngroup.com/articles/icon-usability/)). 권고안의 상태 문장으로 같은 테스트를 하면 개선 정도를 숫자로 비교할 수 있습니다. 재설계 전후로 SUS를 받되, 평균 68이 50번째 백분위라는 기준선만 참고합니다 ([MeasuringU SUS](https://measuringu.com/?p=495)). 표본이 작으므로 경향을 보는 데만 씁니다.

다섯째는 **사용 중 지표**입니다. 개인용 앱이라도 ADE 안에 남길 수 있는 신호가 있습니다. "내 차례"가 된 뒤 사람이 행동하기까지 걸린 시간, 서랍을 손으로 연 횟수, 기준 승인에 걸린 시간, 리뷰 지적 기각률을 기록합니다. 기준 승인이 몇 초 만에 끝나는 일이 반복되면 93% 승인 패턴처럼 형식적인 도장 찍기가 되었다는 신호입니다 ([Anthropic, auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode)). 지적 기각률이 높으면 오경보가 잦은 경보가 무시되듯 리뷰 전체가 무시되기 시작했다는 신호입니다 ([Parasuraman & Riley 1997](https://doi.org/10.1518/001872097778543886)). 두 신호 모두 화면을 더 단순하게 만드는 것이 아니라, 기준 초안이나 리뷰 스킬 구성을 고쳐야 한다는 뜻입니다. 이 임계값들은 연구에서 가져온 수치가 아니라 이 보고서가 제안하는 운영 기준입니다.

## 결론

이번 조사에서 얻은 결론은 "단순함 = 단계 줄이기"가 아니라는 것입니다. **단순함은 외울 것을 줄이는 것**입니다. ADE의 다섯 단계와 사람 관문은 실증 연구가 확인한 감독 방식과 맞습니다. 사용자가 매뉴얼을 찾게 된 원인은 그 구조를 기호, 숫자, 해시, 전환 버튼으로 한 번에 다 그리려 한 데 있습니다. 가장 효과가 큰 수단은 이미 화면 한가운데에 있습니다. 대화가 경험의 중심이라는 결정은 대화가 곧 설명서가 될 수 있다는 뜻이기도 합니다. 단계가 바뀌는 순간 Claude가 한 줄로 말하면, 범례도 튜토리얼도 필요 없는 맥락 안 안내가 됩니다. 작업 틀은 그 대화 위에서 "누구 차례인가" 한 문장만 책임지면 됩니다.

구현 비용도 작습니다. `deriveFlow`가 단계 대신 `{차례, 문장, 다음 행동}`을 내보내면 작업 머리, 서랍 손잡이, 층 1 칸 머리, 레일 hover가 모두 같은 문장을 씁니다. 그러면 "한 활동 = 한 표현" 원칙이 저절로 지켜집니다 ([Material ProgressIndicator](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)). 남은 결정은 사용자 몫으로 세 가지입니다. 낮은 위험 작업에서 기준 승인을 Jules처럼 자동으로 넘길지, 구현 완료 뒤 빠진 증거 실행을 자동으로 요청할지, 그리고 아직 미결인 v1 Q-1~Q-7(특히 고위험 파일 diff 열람을 병합 차단 조건으로 둘지)입니다. 세 가지 모두 위 첫 클릭 테스트로 두 안을 비교해 고르는 편이 감으로 고르는 것보다 낫습니다.
