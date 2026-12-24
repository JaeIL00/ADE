# Google 디자인·UX 리서치 가이드: AI agent 워크플로를 설명서 없이 이해되게 만들기

> 적용 대상: Claude ADE 작업 화면(task header: 목표 + 5단계 stage bar + risk badge + next-action 버튼 / stage drawer / chat 탭 / 판정 주체 기호 ■▲◆●◌ / risk 0–3 / severity pill).
> 조사 메모: m3.material.io와 pair.withgoogle.com/guidebook/patterns 는 JS 렌더링이라 본문을 직접 가져오지 못했다. Material 3는 Google이 관리하는 공식 구현체 문서(material-components-android, material-web GitHub)로 대신 확인했다. PAIR는 chapter 페이지(정적)를 직접 읽었다.

## Q1. Material 3: stepper vs progress indicator, 단계 수, 현재 단계·다음 행동, badge/chip/icon 의미

### Takeaway
Material 3에는 공식 stepper 컴포넌트·가이드가 확인되지 않는다(M1/M2에만 있음). M1 stepper 가이드는 "한 화면에 stepper 하나, 짧은 흐름엔 쓰지 말 것, 단계 이름은 짧게"이고, progress indicator 가이드는 "여러 과정이 이어지면 단계별이 아니라 전체 진행을 보여라"이다. 버튼은 강조 수준(filled > tonal > outlined > text)으로 위계를 만들며, filled는 "흐름을 완료하는 중요한 최종 행동"용이다.

### Cited Findings
**Stepper (M1 아카이브, Google 공식)**
- Stepper는 흐름을 "논리적이고 번호 매긴 여러 단계로 나누어" 진행을 보여 주며, "앞 필드가 다음 필드를 결정할 때" 쓰라고 한다 — [Material Design (M1) Steppers](https://m1.material.io/components/steppers.html)
- 금지: 짧은 폼에 쓰지 말 것, "stepper 안에 stepper를 넣거나 한 페이지에 stepper를 여러 개 두지 말 것" — [M1 Steppers](https://m1.material.io/components/steppers.html)
- Horizontal stepper는 "한 단계 내용이 앞 단계에 의존할 때" 적합하고 긴 단계 이름은 피하라 — [M1 Steppers](https://m1.material.io/components/steppers.html)
- Linear(순서대로 완료해야 다음으로) vs Non-linear(아무 단계에서나 진입) 구분. Editable / Non-editable / Optional 단계 유형이 있음 — [M1 Steppers](https://m1.material.io/components/steppers.html)
- 현재 단계 표시: active 원은 primary color + 진한 라벨(87% black, Medium), inactive는 흐린 라벨(38% black). 즉 "현재 단계 하나만 색·굵기로 강조하고 나머지는 흐리게" — [M1 Steppers](https://m1.material.io/components/steppers.html)
- 모바일 진행 표시: 단계가 많지 않으면 dots, "단계가 많거나 단계가 끼어들 수 있으면" progress bar — [M1 Steppers](https://m1.material.io/components/steppers.html)
- 단계 사이 지연이 길 때만 단계 저장 후 일시적 메시지 사용 — [M1 Steppers](https://m1.material.io/components/steppers.html)
- M3 stepper 존재 여부: MUI 문서는 stepper가 더 이상 Material Design 가이드라인에 문서화되지 않는다고 밝힘. 2023년 r/MaterialDesign에서도 "M3 사이트에서 stepper를 찾을 수 없다"는 질문이 있었음(공식 답변 미확인) — [MUI Stepper docs](https://v7.mui.com/material-ui/react-stepper.md); [r/MaterialDesign 2023](https://axebps-redlib.hf.space/r/MaterialDesign/comments/17kx0gh/stepper_component_material_3)
- 단계 수: Google 문서에서 숫자 상한은 찾지 못함. 참고로 Morningstar 디자인 시스템(비Google)은 자체 stepper를 3–7단계로 제한 — [Morningstar Design System](https://designsystem.morningstar.com/whats-new/blog/new-year-new-stepper)

**Progress indicator (M3, Google 공식 구현 문서)**
- Progress indicator는 "불확정 대기 시간을 표현하거나 과정의 길이를 표시"하고, "앱 상태를 전달하고 가능한 행동을 알린다" — [material-components-android ProgressIndicator.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)
- Determinate는 진행·대기 시간을 알 때, Indeterminate는 모를 때. Indeterminate→determinate 전환 가능 — [ProgressIndicator.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)
- "한 종류의 활동은 앱 전체에서 한 가지 유형으로만 표현하라" — [ProgressIndicator.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)
- 여러 과정이 이어질 때 "각 활동의 진행이 아니라 전체 진행을 표시하라" — [ProgressIndicator.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)
- 접근성: screen reader용 content description 설정 권장 — [ProgressIndicator.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)

**버튼 위계 (M3, material-web 공식 문서)**
- Filled: FAB 다음으로 시각적 영향이 가장 크며 "흐름을 완료하는 중요한 최종 행동"(Save, Confirm 등)에 사용 — [material-web button.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/button.md)
- Filled tonal: filled와 outlined의 중간. 온보딩의 "Next"처럼 outline보다 약간 더 강조가 필요한 행동 — [button.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/button.md)
- Outlined: "중요하지만 앱의 주 행동은 아닌" 행동. Text: "가장 낮은 우선순위, 특히 여러 옵션을 제시할 때" — [button.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/button.md)
- Elevated: 그림자 남용("shadow creep") 방지를 위해 꼭 필요할 때만 — [button.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/button.md)
- 아이콘은 선택 사항이며 버튼 행동을 전달·주목을 돕는 보조 수단(라벨을 대체하지 않음) — [button.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/button.md)
- "화면당 filled 하나" 같은 명시 규칙은 이 문서에 없음 — [button.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/button.md)

**Chip (M3, material-web 공식 문서)**
- 네 유형: Assist(사용자가 assistant에게 부탁한 것처럼 동작하는 smart/자동 행동, 맥락에 따라 등장), Filter(콘텐츠 좁히기 태그), Input(사용자가 입력한 개별 정보), Suggestion(의도를 좁히는 동적 생성 옵션) — [material-web chip.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/chip.md)
- "목적과 작성 주체(author)에 따라 chip 유형을 고르라", "chip은 항상 set으로 나타나야 한다" — [chip.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/chip.md)
- 보이는 텍스트가 너무 짧아 불명확하면 aria-label로 풀어 쓴다(예: "Mon" → "Monday") — [chip.md](https://raw.githubusercontent.com/material-components/material-web/main/docs/components/chip.md)

**Badge (2차 출처만 확보)**
- Dot badge는 "있음"만 알리고 숫자가 없음, numeric badge는 개수를 보여 주며 "99+"로 상한. badge 자체는 장식이고 의미는 부모 요소의 라벨에 넣어야 하며, 색만으로 상태를 전달하지 말 것(WCAG 1.4.1) — [Badge benchmark spec (3rd party, M3 인용)](https://cdn.jsdelivr.net/npm/@hegemonart/get-design-done@1.60.4/reference/components/badge.md)

### Inferences
- **5단계 stage bar**: M1 기준으로 stepper는 한 화면에 하나, 단계 이름은 짧게, 현재 단계만 색·굵기로 강조. ADE의 define→implement→verify→review→merge(+after-merge)는 "앞 단계가 다음을 결정하는" linear 흐름이라 stepper 용도에 맞음. 다만 stage drawer 안에 단계별 하위 진행(criteria 체크 등)을 또 stepper처럼 그리면 "stepper 안의 stepper" 금지에 걸림 → drawer 안은 체크리스트/텍스트로.
- **진행 표시**: ProgressIndicator 가이드의 "전체 진행을 보여라"에 따라 agent 작업 중에는 단계별 여러 spinner 대신 한 곳(task header)에 하나의 진행 표시. agent 작업 시간은 예측 불가 → indeterminate.
- **next-action 버튼**: filled = "흐름을 완료하는 최종 행동"이므로 화면에서 filled는 next-action 하나로 두고, 나머지(재검토, drawer 열기 등)는 outlined/text로 내림. 이렇게 하면 "지금 무엇을 누르면 되는지"가 위계로 전달됨.
- **■▲◆●◌ 판정 주체 기호, risk 0–3, severity pill**: M3 chip/badge 가이드 모두 "짧은 표시는 의미를 텍스트 라벨/aria-label로 보강"과 "색(모양)만으로 의미 전달 금지" 방향. 기호 단독은 legend 학습을 요구 → "AI 판정 / 내가 확인 / 테스트" 같은 텍스트 라벨 chip으로 대체하거나 기호 + 단어 병기. risk는 숫자(0–3) 대신 단어(낮음/보통/높음).
- Chip 유형 구분("목적과 작성 주체로 고르라")은 판정 주체 표시 문제와 직결: 누가 만든 정보인지(AI vs 사용자)를 chip 유형/라벨로 구분하는 것이 M3 방식에 가깝다.

### Gaps
- m3.material.io 본문(progress indicators, badges, icon buttons, navigation, accessibility, content design)은 JS 렌더링으로 직접 확인 못 함. Badge 세부는 2차 출처뿐.
- M3에 stepper 컴포넌트가 없다는 Google 공식 진술은 찾지 못함(부재만 관찰됨).
- "허용 가능한 최대 단계 수"에 대한 Google 수치 가이드는 찾지 못함.
- icon-only vs icon+label에 대한 M3 원문(navigation bar/rail 라벨 규칙 등)은 이번 조사에서 확보 못 함.

## Q2. PAIR Guidebook: mental model, 설명량, trust calibration, feedback·control, 온보딩

### Takeaway
PAIR는 "기술이 아니라 이득을 설명", "필요한 순간에 짧게(in context) 소개", "결정과 신뢰에 영향을 주는 부분만 설명(완전성이 아니라 이해)", "신뢰는 무조건이 아니라 보정(calibrate)", "AI가 실패하면 사용자에게 통제권을 넘기되 맥락과 다음 단계를 함께"를 권한다.

### Cited Findings
**Mental models**
- 기존 mental model 위에 쌓으면 편안해진다("Building on the familiarity of existing mental models…") — [PAIR: Mental Models](https://pair.withgoogle.com/chapter/mental-models/)
- 온보딩은 한 번에 다 하지 말고 단계적으로: 무엇을 할 수 있는지, 못 하는지, 어떻게 변할 수 있는지, 어떻게 개선하는지. 첫 경험은 짧게 해서 바로 시작하게 — [PAIR: Mental Models](https://pair.withgoogle.com/chapter/mental-models/)
- 기술 말고 이득을 설명. AI를 언급하더라도 "경험의 어떤 부분을 구체적으로 낫게 하는지"에 초점, 깊은 기술 설명은 tooltip/progressive disclosure 뒤로 — [PAIR: Mental Models](https://pair.withgoogle.com/chapter/mental-models/)
- AI 기능은 긴 목록이 아니라 관련 있을 때 소개: "사람들은 짧고 명시적인 정보가 필요한 바로 그 순간에 나타날 때 더 잘 배운다." 실패 시 막다른 길이 되지 않도록 non-AI fallback과 짝지을 것 — [PAIR: Mental Models](https://pair.withgoogle.com/chapter/mental-models/)
- 사람 같은 표현은 비현실적 기대를 만든다. 알고리즘적 성격과 한계를 명시하고, 의인화 수준을 실제 능력에 맞출 것 — [PAIR: Mental Models](https://pair.withgoogle.com/chapter/mental-models/)

**Explainability + Trust**
- "사용자가 AI를 모든 상황에서 암묵적으로 신뢰해서는 안 되며, 신뢰를 올바르게 보정(calibrate)해야 한다." 언제 시스템에 의존하고 언제 자기 판단을 쓸지 알게 할 것 — [PAIR: Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)
- 설명 범위: "신뢰와 의사결정에 영향을 주는 측면만." 대부분의 상호작용엔 partial explanation이 최선 — [PAIR: Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)
- Partial explanation은 시스템 작동의 핵심 요소 하나를 밝히며, 궁금한 사용자를 위해 progressive disclosure와 결합 가능 — [PAIR: Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)
- Confidence display는 신뢰 정도 판단을 돕지만, 숫자 %는 확률 이해를 전제하므로 맥락을 붙이고 categorical / N-best / numeric 형식을 실제 사용자로 테스트할 것 — [PAIR: Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)
- 데이터 출처는 설명의 일부: 무엇을 썼는지, 어디서 왔는지, 무엇이 빠졌는지 — [PAIR: Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)
- 완전성보다 이해를 위해 설명. 완전한 설명은 법·책임 요구가 있을 때 — [PAIR: Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)

**Feedback + Control**
- "자동화와 사용자 통제 사이에는 본질적인 균형이 있다." 제품이 항상 옳지 않으므로 수동 통제가 필요 — [PAIR: Feedback + Control](https://pair.withgoogle.com/chapter/feedback-controls/)
- 사용자가 통제를 유지하려는 경우: 작업을 즐길 때, 결과에 개인적 책임을 느낄 때, 고위험(건강·안전·감정·재정)일 때, 전달하기 어려운 개인 선호가 있을 때. 통제를 넘기려는 경우: (일시적으로라도) 할 수 없을 때, 작업이 불쾌하거나 위험할 때 — [PAIR: Feedback + Control](https://pair.withgoogle.com/chapter/feedback-controls/)
- 피드백 수신을 알리는 것만으로도 신뢰를 쌓으며, "다음에 무슨 일이 일어나는지"까지 설명하면 더 좋다. 어떻게 도움이 되는지 말하지 않는 감사 인사는 피할 것 — [PAIR: Feedback + Control](https://pair.withgoogle.com/chapter/feedback-controls/)
- 처음 AI를 도입할 때 시험해 보거나 끌 수 있게 하라. 이전 선택을 지우거나 바꾸고, 기본값으로 reset할 수 있어야 함 — [PAIR: Feedback + Control](https://pair.withgoogle.com/chapter/feedback-controls/)
- Explicit feedback 응답 옵션은 명확하고 서로 겹치지 않게 — [PAIR: Feedback + Control](https://pair.withgoogle.com/chapter/feedback-controls/)

**Errors + Graceful Failure**
- 무엇이 에러인지는 사용자의 기대와 깊이 연결됨. Context error = 시스템은 의도대로 동작했지만 사용자의 필요를 잘못 가정 — [PAIR: Errors + Graceful Failure](https://pair.withgoogle.com/chapter/errors-failing/)
- 에러에 대응할 행동 경로를 만들라. 저신뢰 결과는 대안과 함께 설명 — [PAIR: Errors + Graceful Failure](https://pair.withgoogle.com/chapter/errors-failing/)
- "AI가 실패하면 가장 쉬운 길은 사용자가 넘겨받게 하는 것." 넘길 때 상황과 다음 단계에 대한 충분한 맥락을 줄 것 — [PAIR: Errors + Graceful Failure](https://pair.withgoogle.com/chapter/errors-failing/)
- 실패는 "안전하고, 지루하고, 제품의 자연스러운 일부"가 되게. 에러 메시지는 "기계가 아니라 사람처럼", 겸손하게 한계를 말하고 계속 진행하도록 초대 — [PAIR: Errors + Graceful Failure](https://pair.withgoogle.com/chapter/errors-failing/)

### Inferences
- **설명서가 필요한 원인 = 앞에 다 펼쳐 놓은 구조**: PAIR의 "in context, 짧게, 필요한 순간에"를 따르면 stage drawer·판정 기호·risk 등급을 처음부터 다 보이게 하지 말고, 해당 단계에 도달했을 때 한 문장으로 소개(예: verify 단계 진입 시 "Claude가 기준을 하나씩 확인합니다. 내가 직접 볼 항목은 표시해 둘게요").
- **이득 중심 문구**: "risk 2" 대신 "이 변경은 설정 파일을 건드려서 직접 확인을 권해요"처럼 사용자 결정에 미치는 영향만 말함(partial explanation). 근거(evidence)·review findings 전체는 drawer 안 progressive disclosure로.
- **Trust calibration = 판정 주체 표시의 본래 목적**: ■▲◆●◌가 하려던 일은 "어디까지 AI 말을 믿을지"를 알려 주는 것. PAIR는 confidence 표현 형식을 categorical/N-best/numeric 중 사용자 테스트로 고르라고 하므로, 기호 5종 대신 categorical 2–3종(예: "확인됨(테스트)", "AI 판단", "내 확인 필요")이 더 단순한 후보.
- **자동화 vs 통제**: 사용자가 통제를 원하는 조건(결과에 책임, 고위험)에 merge가 해당 → merge는 사람이 누르는 단일 버튼 유지. 반대로 verify의 반복 체크처럼 "지루한" 단계는 자동화하고 결과만 보고.
- **실패 시**: verify 실패나 agent 막힘은 "사용자에게 넘기기 + 맥락 + 다음 행동 하나"로. next-action 버튼이 이 역할을 맡기에 적합.
- **피드백 확인**: review 결과에 사용자가 반응하면 "반영해서 다시 구현 단계로 돌아갑니다"처럼 다음에 일어날 일을 말할 것.

### Gaps
- PAIR의 agent(행동 대행 AI) 전용 업데이트가 있다는 3rd-party 언급은 있으나 공식 페이지에서 확인 못 함 — [designprinciplesftw 요약](https://www.designprinciplesftw.com/collections/principles-for-ai-design-by-pair)
- PAIR pattern 목록 페이지(guidebook/patterns)는 JS 렌더링으로 직접 확인 못 함. 위 내용은 chapter 페이지 기준.

## Q3. Google 연구: 기호/legend의 인지 부하, 단순성, 기본값·자동화 vs 통제

### Takeaway
Google 연구에서 "기호 legend의 인지 부하"를 직접 다룬 문헌은 찾지 못했다. 대신 Google/YouTube UX Research(Tuch et al., 2012)는 사용자가 매우 짧은 시간 안에 "시각적 복잡도 낮고(simple) 익숙한(prototypical)" 화면을 가장 매력적으로 판단함을 보였다. 측정 측면에서는 HEART 프레임워크(Rodden et al., CHI 2010)가 있다.

### Cited Findings
- 시각적 복잡도(VC)와 원형성(PT, 익숙함)은 17ms 노출에서도 미적 판단에 영향을 주며, 짧은 노출에서는 복잡도 효과가 더 큼. 낮은 VC + 높은 PT 사이트가 가장 매력적으로 평가됨 — [Google Research: Tuch et al. 2012](https://research.google/pubs/the-role-of-visual-complexity-and-prototypicality-regarding-first-impression-of-websites-working-towards-understanding-aesthetic-judgments/)
- Google 블로그 요약: 사용자는 단순하고(simple) 익숙한(familiar) 디자인을 강하게 선호 — [Google Research Blog 2012](https://research.google/blog/users-love-simple-and-familiar-designs-why-websites-need-to-make-a-great-first-impression/)
- 주의: 이 연구는 "미적 인상"을 측정했고 사용성·신뢰를 직접 측정한 것은 아님 — [Tuch et al. 2012](https://research.google/pubs/the-role-of-visual-complexity-and-prototypicality-regarding-first-impression-of-websites-working-towards-understanding-aesthetic-judgments/)
- HEART: 웹 앱용 사용자 중심 지표 프레임워크와 "제품 목표를 지표로 매핑하는 과정"(Rodden, Hutchinson, Fu, CHI 2010) — [Google Research: Measuring the User Experience on a Large Scale](https://research.google/pubs/measuring-the-user-experience-on-a-large-scale-user-centered-metrics-for-web-applications/)
- 자동화 vs 통제에 대한 Google 쪽 근거는 PAIR의 "통제를 원하는/넘기는 조건"과 "자동화와 통제의 본질적 균형"(Q2 참조) — [PAIR: Feedback + Control](https://pair.withgoogle.com/chapter/feedback-controls/)
- Material progress indicator 가이드의 "한 종류 활동은 한 가지 표현으로"는 시각 어휘를 줄이라는 일관성 원칙 — [ProgressIndicator.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/ProgressIndicator.md)

### Inferences
- **Prototypicality = 익숙한 패턴 재사용**: 사용자는 개발자이므로 GitHub PR 화면(checks 통과/실패, review approved/changes requested, Merge 버튼)이 가장 "원형적"인 mental model. ADE 고유 기호 5종 + risk 0–3 + severity pill은 새 시각 어휘 3세트를 동시에 학습시키므로 VC를 높이고 PT를 낮춘다. GitHub식 단어·아이콘(✓ 통과 / ✗ 실패 / ● 대기)으로 수렴하는 것이 연구 방향과 일치.
- **"한 활동 = 한 표현"**: 상태(완료/진행/대기/실패)를 stage bar·drawer·chat 어디서든 같은 기호·같은 단어로.
- **HEART 적용(측정)**: 단순화 효과를 검증하려면 Task success(설명 없이 다음 행동을 맞게 고르는 비율, merge까지 도달 시간)와 Happiness(이해했다는 자기 보고)를 Goals-Signals-Metrics로 정의 가능. 개인 앱이므로 대규모 지표 대신 사용자 1인 관찰로 대체.

### Gaps
- Google 연구 중 아이콘/기호 legend, icon-only vs label의 인지 부하를 직접 측정한 논문은 찾지 못함.
- HEART 다섯 범주(Happiness, Engagement, Adoption, Retention, Task success)의 정의는 해당 abstract 페이지에 없어 원문 인용을 확보하지 못함(널리 알려진 내용이지만 이번 조사에서 1차 출처 확인 안 됨).
- Google "Simplicity" 관련 2023–2026 Google Design 기사나 Gemini/Android AI UX 가이드라인 원문은 이번 조사에서 확보 못 함.

## Q4. Google의 agent 전용 UX: Jules, Gemini Code Assist agent mode

### Takeaway
Jules는 "plan 생성 → 사용자가 plan 검토·승인(Approve plan) → 실시간 activity feed + mini diff → 완료 요약 → Publish branch / Publish PR"의 단순한 선형 흐름이며, 사용자는 언제든 chat으로 개입하고, 자리를 비우면 plan이 타이머로 자동 승인된다("there is no need to babysit"). Gemini Code Assist agent mode는 plan/tool 사용을 주석·편집·승인하게 하고, 원하면 auto-approve(YOLO)로 전환, Stop 버튼으로 중단한다.

### Cited Findings
**Jules (Google 공식 문서)**
- 시작: repo·branch 선택(기본 branch 미리 선택) → 프롬프트 작성 → "Give me a plan" 클릭 — [Jules Docs: Getting started](https://jules.google/docs/)
- "Jules는 task를 제출하면 plan을 생성하며", 코드 변경 전에 사용자가 검토·승인 — [Jules Docs](https://jules.google/docs/)
- 저장소 루트의 AGENTS.md를 자동으로 읽어 더 적절한 plan 생성 — [Jules Docs](https://jules.google/docs/)
- 알림: "task가 완료되거나 입력이 필요할 때" 알림 — [Jules Docs](https://jules.google/docs/)
- Plan 구성: 방향에 대한 자연어 설명, 단계별 분해(펼쳐서 읽기), 가정·셋업 단계. 수정이 필요하면 chat으로 피드백, 준비되면 "approve plan" 클릭 — [Jules Docs: Reviewing plans](https://jules.google/docs/review-plan/)
- 승인 전에 페이지를 떠나면 타이머로 자동 승인: "there is no need to babysit"(타이머 길이는 미기재) — [Jules Docs: Reviewing plans](https://jules.google/docs/review-plan/)
- Task 중 언제든 chat으로 단계 수정·누락 지적·요청 명확화·질문 답변 가능, 필요 시 plan 갱신 — [Jules Docs: Reviewing plans](https://jules.google/docs/review-plan/)
- 승인 후 실시간 "activity feed"가 완료된 각 단계, 한 일, 출력·에러, 피드백 요청을 기록. 변경은 feed 안 "mini diff"로, 오른쪽 패널에 수정·추가 파일만 보이는 확장 "diff editor" — [Jules Docs: Reviewing code](https://jules.google/docs/code/)
- 완료 시 요약: 변경 파일, 총 실행 시간, 추가/변경 라인 수, branch 이름, commit 메시지 — [Jules Docs: Reviewing code](https://jules.google/docs/code/)
- 게시: "Publish branch" 또는 "Publish PR" 버튼. PR 생성 후 리뷰 요청·merge 가능 — [Jules Docs: Reviewing code](https://jules.google/docs/code/)
- (3rd party) Jules는 plan 단계와 PR 단계 두 곳에 승인 게이트가 있는 plan→execute→review 흐름 — [MachineLearningMastery](https://machinelearningmastery.com/practical-agentic-coding-with-google-jules/)

**Gemini Code Assist agent mode (Google Cloud 공식 문서)**
- 사용자는 "실행 중 plan과 tool 사용에 주석을 달고, 편집하고, 승인"하여 agent를 통제 — [Gemini Code Assist: agent mode](https://docs.cloud.google.com/gemini/docs/codeassist/use-agentic-chat-pair-programmer)
- VS Code: agent가 응답하거나 "tool 사용 권한을 요청". IntelliJ: 진행 중 변경을 검토·승인 — [Gemini Code Assist: agent mode](https://docs.cloud.google.com/gemini/docs/codeassist/use-agentic-chat-pair-programmer)
- YOLO mode / Auto-approve changes: 켜면 행동 전에 권한을 묻지 않음. trusted workspace에서만 동작. agent가 파일시스템·터미널에 접근하므로 신중히 사용, IDE 밖 리소스 변경은 undo 옵션이 없음 — [Gemini Code Assist: agent mode](https://docs.cloud.google.com/gemini/docs/codeassist/use-agentic-chat-pair-programmer)
- 중단: "To stop the agent, click Stop" — [Gemini Code Assist: agent mode](https://docs.cloud.google.com/gemini/docs/codeassist/use-agentic-chat-pair-programmer)

### Inferences
- **Jules의 화면 어휘가 매우 적다**: 사용자가 마주치는 명시적 조작은 사실상 "Give me a plan" → "Approve plan" → "Publish branch/PR" 세 개와 chat 하나. 각 시점에 버튼이 하나뿐이라 단계 이름(stage bar)을 몰라도 진행 가능. ADE의 "next-action 버튼 하나"는 이 방향과 일치하므로 유지·강화하고, stage bar·risk·판정 기호는 보조 정보로 강등하는 것이 Jules 모델에 가깝다.
- **Plan = define 단계의 산출물**: Jules는 define을 "AI가 만든 plan을 사람이 펼쳐 보고 승인"으로 구현(사용자가 기준을 직접 쓰지 않음). ADE의 "정의 단계(Claude 초안)" 결정과 같은 패턴.
- **진행 = activity feed + mini diff, 끝 = 요약 카드**: 별도 drawer보다 대화 흐름 안에 단계 완료·diff·요약을 카드로 끼워 넣는 방식. ADE의 stage drawer 내용(evidence, findings)을 chat 안 카드로 옮기는 근거가 됨.
- **자동화 기본값 + 개입 수단**: Jules의 타이머 자동 승인, Gemini의 YOLO 옵션은 "기본은 사람이 승인, 원하면 자동" 또는 "방치해도 진행"을 허용. 두 제품 모두 되돌릴 수 없는 행동(외부 리소스, PR 병합)은 사람 몫이나 경고를 둔다. ADE에서도 merge만 사람 확인, 중간 단계(verify→review 전환)는 자동 진행이 합리적.
- **Stop은 항상 보이게**: Gemini는 단일 Stop 버튼으로 중단을 보장. PAIR "실패 시 통제권 반환"과 같은 축.
- **알림 조건이 두 가지뿐**: "완료" 또는 "입력 필요". ADE의 상태 표시도 사용자 관점에서 "기다리세요 / 당신 차례"의 2상태로 압축 가능.

### Gaps
- Jules activity feed의 상태 라벨 명칭, 실패 시 UI(jules.google/docs/errors/)는 이번 조사에서 읽지 못함.
- Gemini app "Agent Mode", Project Mariner 등 소비자용 Google agent의 UX 가이드(확인 요청, take-over 패턴) 공식 문서는 확보 못 함.
- Google이 agentic AI 전용 디자인 가이드라인(2024–2026)을 Material/PAIR 형태로 공개했는지 확인 못 함.
