# HCI/UX 단순성·무매뉴얼 학습성·인지 부하·발견 가능성 연구 노트

> 범위: "매뉴얼 없이는 못 쓰는 UI"가 생기는 이유와 근거 있는 해결 기법. 각 항목 끝 **→ ADE**는 Claude ADE(작업 머리·5단계 표시줄·위험 배지·다음 행동 버튼·단계 서랍·대화 탭·기호 ■▲◆●◌·위험도 0~3·심각도 pill·회차 "2회차"/"↺1")에 대한 적용 메모.
> 표기: **[검증]** = 이번 조사에서 검색/원문으로 확인, **[서지만]** = 서지·DOI는 널리 인용되나 이번 조사에서 원문 수치를 재확인하지 못함, **[오래됨/논쟁]** = 오래되었거나 반론이 있는 결과.

---

## 1. Progressive disclosure · staged disclosure · paradox of the active user — 학습성 근거

### Takeaway
사용자는 매뉴얼을 읽지 않고 바로 일을 하려 하며(production bias) 기존 지식으로 새 UI를 해석한다(assimilation bias). 따라서 첫 화면에는 핵심만 두고 나머지는 요청 시 보여 주는 progressive disclosure가 학습성·오류율을 개선하지만, **분할이 맞고 진입 경로가 분명할 때만** 효과가 있으며 **2단계를 넘는 disclosure는 대체로 실패**한다.

### Cited Findings
- **Paradox of the active user** (Carroll & Rosson, 1987, *Interfacing Thought*, MIT Press): IBM User Interface Institute 관찰 연구에서 도출. 두 가지 편향 — (1) *production bias*: 사용자는 일을 끝내려는 동기 때문에 학습·문서 읽기를 거부, (2) *assimilation bias*: 새 상황을 이미 아는 것으로 해석(도움도 되고 오도도 함). 장기적으로는 학습에 투자하는 편이 이득인데도 하지 않는다는 것이 "역설". [서지만: 원문 미확인, 2차 요약] — [Carroll & Rosson 요약(Middlesex)](https://cwa.mdx.ac.uk/bis4407/lec12Examples/carroll.html); [NN/g Alertbox 요약](https://www.nngroup.com/alertbox/activeuserparadox.html); [IBM 보고서 PDF](https://dominoweb.draco.res.ibm.com/reports/rc25221.pdf) **[오래됨: 1987, 그러나 HCI에서 정설로 인용]**
- **Progressive disclosure 정의·효과** (Nielsen, NN/g, 2006-12-03): 고급·드물게 쓰는 기능을 secondary screen으로 미룬다. 5개 usability 구성요소 중 3개(learnability, efficiency, error rate)를 개선. "처음 화면에 보인다는 사실 자체가 중요하다는 신호"가 됨. 제한된 초기 화면이 mental model을 제한한다는 우려는 연구로 뒷받침되지 않는다고 기술. [검증] — [NN/g Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/)
- **성공 조건 2가지** (같은 글): (1) 올바른 분할 — 자주 쓰는 것을 앞에, 1차 화면에 혼란스러운 기능 금지, (2) 다음 단계로 가는 경로가 뚜렷하고 라벨이 그 뒤에 무엇이 있는지 정확한 기대를 줄 것. [검증] — [NN/g](https://www.nngroup.com/articles/progressive-disclosure/)
- **>2 레벨 금지** (같은 글): disclosure 레벨이 2개를 넘으면 사용자가 레벨 사이에서 길을 잃어 대개 usability가 나쁨. 3단계 이상이 필요하면 먼저 단순화, 불가하면 card sorting으로 묶고 테스트. [검증] — [NN/g](https://www.nngroup.com/articles/progressive-disclosure/)
- **Staged vs progressive** (같은 글): progressive = 핵심 먼저, 대부분 사용자는 2차 레벨을 열지 않음, 위계적 탐색, 주 이점은 learnability. Staged = 선형 단계 순서, 대부분 모든 단계를 거침, 주 이점은 simplicity. **단계 간 상호의존이 적을 때만** 작동하고 사용자가 단계를 오가야 하면 실패. Wizard가 staged disclosure의 전형. [검증] — [NN/g](https://www.nngroup.com/articles/progressive-disclosure/)
- 이 NN/g 글은 정량 데이터가 거의 없음(46개 웹 앱 연구 언급 정도). [검증] — [NN/g](https://www.nngroup.com/articles/progressive-disclosure/)
- **Reduced-functionality / layered interface 실증** (Findlater & McGrenere, INTERACT 2007, LNCS, doi:10.1007/978-3-540-74796-3_59): 축소 기능 레이어는 초기 *findability*를 개선하지만 전체 기능에 대한 *awareness*는 떨어지는 trade-off. [검증: 요지만] — [Springer DOI](https://link.springer.com/doi/10.1007/978-3-540-74796-3_59); [저자 PDF](https://faculty.washington.edu/leahkf/pubs/Interact2007-findlater.pdf)
- **Layered interface 후속** (Leung, Findlater, McGrenere 외, ACM TACCESS 2010): 고령 사용자 모바일에서 축소 기능 레이어가 기본 과업 숙달과 30분 후 유지에서 전체 기능 대조군보다 우수. [검증: 요지만] — [ACM DOI 10.1145/1838562.1838563](https://doi.org/10.1145%2F1838562.1838563); [UBC PDF](https://www.cs.ubc.ca/labs/edapt/papers/leung2010.pdf)

### Inferences
- **→ ADE**: 현재 상단에는 작업 머리(목표·5단계·위험 배지·다음 행동) + 단계 서랍(기준·증거·지적) + 대화 탭이 **동시에** 존재하고, 서랍 안에 다시 기호·심각도·회차가 있다. 즉 사실상 3개 이상의 disclosure 레벨이 상시 노출되어 NN/g의 ">2 레벨" 경고에 걸릴 가능성이 높다. 1차 레벨 = "목표 + 지금 무엇을 하면 되는지(다음 행동 1개)", 2차 레벨 = 서랍 하나로 줄이는 것이 근거에 맞는다.
- **→ ADE**: 6단계 흐름은 대부분 사용자가 모든 단계를 지나므로 staged disclosure 성격이지만, 리뷰↔구현 회차 루프가 있어 "단계를 오가야 하는" 조건에 해당한다 → 엄격한 wizard보다는 **비모달 단계 표시 + 현재 단계 내용만 보여 주기**가 적합(§5 참고).
- **→ ADE**: production bias 때문에 사용자는 기호 범례나 설명을 읽지 않는다. 기호 체계를 이해해야 다음 행동을 알 수 있다면 실패한다. 다음 행동은 기호 없이 **문장/동사 버튼**만으로 이해 가능해야 한다.
- **→ ADE**: Findlater의 trade-off처럼 숨기면 awareness가 떨어지므로, 숨긴 것(위험도 근거, 증거 상세)은 "왜 막혔는지" 순간에만 맥락적으로 드러내는 편이 낫다(예: 다음 행동 비활성 사유 문구 — 이미 설계에 있음).

### Gaps
- Spillers의 progressive disclosure 관련 글은 이번 조사에서 확인하지 못함.
- Progressive disclosure의 효과 크기(학습 시간 % 단축 등)를 정량으로 보고한 peer-reviewed 메타분석은 찾지 못함. NN/g 근거는 주로 관찰·경험 기반.
- Carroll & Rosson 원문 전문은 확인하지 못함(2차 요약 기반).

---

## 2. Cognitive load · working memory · Hick-Hyman · recognition over recall · 아이콘/기호 학습성

### Takeaway
작업 기억은 약 4 chunk로 제한되고, 선택지가 늘수록 결정 시간은 로그적으로 증가하며, 라벨 없는 아이콘은 초기 사용에서 텍스트보다 성능이 나쁘다. 따라서 **새 기호 체계를 외우게 하는 설계(recall)는 매뉴얼 의존을 만든다**; 텍스트 라벨(recognition)과 적은 동시 요소가 해법이다. 단, 전문가에게는 과도한 안내가 오히려 부담(expertise reversal).

### Cited Findings
- **Cowan (2001)**, *Behavioral and Brain Sciences* 24(1):87–114, doi:10.1017/S0140525X01003922: Miller(1956)의 "7±2"는 대략적·수사적 추정이었고, 중심 용량 한계는 **평균 약 4 chunk**. [검증] — [PubMed](https://pubmed.ncbi.nlm.nih.gov/11515286/); [저자 PDF](https://memory.psych.missouri.edu/assets/doc/articles/2001/cowan-bbs-2001.pdf)
  - 반론/한정: 같은 호 코멘터리(Roelfsema & Lamme)는 심리물리 데이터의 "4"가 생리적 메커니즘의 명확한 한계로 대응되지는 않는다고 지적. [검증] — [UvA DARE](https://dare.uva.nl/id/fb79c323-4990-4f15-9eba-3fe768c7cb90)
- **Miller (1956)** "The magical number seven, plus or minus two", *Psychological Review* 63(2), doi:10.1037/h0043158. [서지만] **[오래됨: Cowan이 대체 추정 제시]** — [DOI](https://doi.org/10.1037/h0043158)
- **Cognitive Load Theory** (Sweller, 1988, *Cognitive Science* 12(2):257–285, doi:10.1207/s15516709cog1202_4): 문제 해결 중 외재적(extraneous) 부하가 학습을 방해. [서지만] — [DOI](https://doi.org/10.1207/s15516709cog1202_4)
- **Expertise reversal effect** (Kalyuga, Ayres, Chandler & Sweller, 2003, *Educational Psychologist* 38(1):23–31): 초보자에게 유효한 안내가 숙련자에게는 중복(redundant)이 되어 오히려 인지 과부하를 일으킴 → 설계는 숙련도에 따라 조정해야 함. [검증: 요지] — [UOW repository](https://ro.uow.edu.au/edupapers/136); [UNSW](https://unsworks.unsw.edu.au/entities/publication/2222917b-75b2-411f-b259-8a79dff5a22f/full)
- **Hick-Hyman law**: Hick (1952) *QJEP* 4(1), doi:10.1080/17470215208416600; Hyman (1953) *J. Exp. Psych.* 45(3), doi:10.1037/h0056940. 선택 반응 시간 ∝ log₂(선택지 수+1). [서지만] — [Wikipedia: Hick's law (개요)](https://en.wikipedia.org/wiki/Hick%27s_law)
- **UI 메뉴에서의 Hick 형태**: Landauer & Nachbar (CHI '85, pp.73–78) 메뉴 선택 시간이 breadth의 로그로 증가; 깊이보다 넓이가 유리. [2차 기술 기반, 원문 미확인] — [hcibook.com 해설](https://hcibook.com/e3/online/menu-breadth); [researchr 서지](https://researchr.org/publication/LandauerN85)
  - 한정: Hick 법칙은 **익숙하고 순서가 예측 가능한 선택지**에 해당. 낯선 항목을 하나씩 훑어야 하면 선형 탐색이 됨(hcibook 해설 맥락). **[과잉 일반화 주의]**
- **Recognition over recall** (Nielsen heuristic #6): recognition은 recall보다 기억 인출 단서가 많아 쉬움; 메뉴(인식) vs 명령어(회상) 예시; 인식 위주 UI는 인지 노력을 줄임. [검증] — [NN/g Recognition and Recall](https://www.nngroup.com/articles/recognition-and-recall/); [NN/g 10 Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)
  - 주의: NN/g "Recall Beats Recognition" 글은 만우절 장난(hoax)이므로 인용 금지. — [NN/g hoax](https://www.nngroup.com/articles/recall-beats-recognition/)
- **Wiedenbeck (1999)**, "The use of icons and labels in an end user application program: An empirical study of learning and retention", *Behaviour & Information Technology* 18(2):68–82: 텍스트 라벨 / 아이콘 / 아이콘+라벨 버튼 비교. 2차 요약에 따르면 컴퓨터 경험 적은 학부생 60명, **초기 사용에서 라벨이 아이콘보다 우수, 아이콘+라벨 ≈ 라벨 > 아이콘 단독**, 주관적으로는 아이콘+라벨을 가장 쉽다고 평가. [서지 검증, 수치는 2차 요약] — [Scilit 서지](https://scilit.com/publications/69a8ee4f1d6cf726a650945daf8a929a); [UBC reading group 요약 PDF](https://cs.ubc.ca/wiki/core/pub/Imager/InteractionDesignReadingGroupCHI2008PaperSubmissionPage/IconUsability_Aug28IDRG.pdf) **[오래됨: 1999 데스크톱 이메일 앱]**
- **NN/g Icon Usability** (Harley, 2014-07-27): 거의 보편적으로 인식되는 아이콘은 home·print·search 정도뿐 → 표준 아이콘이라도 텍스트 라벨 동반, **라벨은 항상 보여야 함**(hover 공개는 상호작용 비용↑, 터치 불가). 의미 불명 아이콘(시계=내역) 사례: 테스트 참가자 **아무도 클릭하지 않음** — "Obscure icon = wasted feature". 개념에 맞는 아이콘을 5초 안에 못 떠올리면 그 아이콘은 의미를 전달하지 못할 가능성 높음. 인식성은 "이 아이콘 뜻이 뭔가?"로, 기억성은 약 2주 후 재테스트로 검증. [검증] — [NN/g Icon Usability](https://www.nngroup.com/articles/icon-usability/)
- 실무 데이터(비학술): UserTesting 블로그는 라벨 있을 때 아이콘 동작 예측 정확도 88%, 없을 때 60%라고 보고. [비동료심사, 방법 불명 — 참고용] — [UserTesting](https://www.usertesting.com/blog/user-friendly-ui-icons/)

### Inferences
- **→ ADE**: ■▲◆●◌ 5종 기호(관찰/규칙/AI/사람/CI)는 **보편 아이콘이 아닌 임의 기호**다. Wiedenbeck·NN/g 근거상 라벨 없는 임의 기호는 초기 사용에서 가장 나쁜 조건이다. 기호를 유지하더라도 항상 텍스트 라벨과 함께("■ 관찰", "◆ AI 판단") 쓰거나, 1차 화면에서는 기호를 빼고 서랍 안 상세에서만 쓰는 것이 근거에 맞다. 리뷰 계획의 ▲/◆는 "선택 이유", 지적 행의 ◆는 "AI 판단"처럼 **같은 기호가 문맥별로 다른 뜻**을 갖는 것은 assimilation bias와 recall 부담을 동시에 키운다.
- **→ ADE**: 동시에 해석해야 하는 독립 신호 수를 세면 — 단계(5) + 현재 단계 상태 + 위험도(0~3) + 회차 + 증거 진척(■■○○) + 심각도 pill + 출처 기호 — Cowan의 ~4 chunk를 넘는다. 1차 화면에서는 **목표 · 현재 단계 · 다음 행동(+막힌 이유)** 정도로 4 이하로 유지하고 나머지는 2차로.
- **→ ADE**: "2회차", "↺1"처럼 같은 개념(회차)에 두 표기가 있으면 recall 부담 증가 → 하나의 텍스트 표기로 통일 권장.
- **→ ADE**: 위험도 "0~3" 숫자는 의미가 학습되어야 하는 코드(recall). "위험 높음 · auth 파일 변경"처럼 레벨 + 이유를 문장으로 보이면 recognition으로 전환됨.
- **→ ADE**: 개발자(전문가) 1인용 앱이므로 expertise reversal도 고려 — 숙련 후에는 상세 안내가 방해. 기본은 간결, 숙련자는 서랍을 접어 두는 현재 설계 방향은 근거와 맞음. 다만 "숙련 후 숨기기"가 아닌 "처음부터 범례를 외워야 쓰는" 설계는 둘 다에 불리.

### Gaps
- 임의 기하 기호(■▲◆) 자체의 학습 곡선을 다룬 HCI 실험은 찾지 못함(대부분 그림 아이콘 연구).
- Wiedenbeck 원문의 정확한 측정치(시간·오류 수)는 원문 미확인.
- Hick-Hyman을 실제 툴바/버튼 수에 적용한 최신 실증은 이번 조사에서 확인하지 못함; Landauer & Nachbar 수치도 원문 미확인.

---

## 3. Norman: discoverability · signifiers · feedback · conceptual model · gulfs · Minimal Manual

### Takeaway
"매뉴얼 없이 못 쓰는" 상태는 Norman 용어로 **discoverability 실패**: 무엇을 할 수 있는지(signifier), 지금 어떤 상태인지(feedback), 시스템이 어떻게 동작하는지(conceptual model)가 화면에서 읽히지 않아 gulf of execution/evaluation이 넓은 것. Carroll의 Minimal Manual은 "실제 과업으로 바로 시작, 읽을거리 최소화, 오류 복구 지원"이 학습을 빠르게 함을 보였다.

### Cited Findings
- **Gulfs of execution / evaluation** (Hutchins, Hollan & Norman, 1985, "Direct manipulation interfaces", *Human–Computer Interaction* 1(4):311–338, doi:10.1207/s15327051hci0104_2): 의도→행동 사이(execution)와 시스템 상태→해석 사이(evaluation)의 간극; 직접 조작 인터페이스는 두 간극을 줄인다. [서지만] — [DOI](https://doi.org/10.1207/s15327051hci0104_2) **[오래됨: 1985, 개념 틀로서 정설]**
- **Discoverability, signifiers, feedback, conceptual model, mapping, constraints** (Norman, *The Design of Everyday Things*, Revised & Expanded, Basic Books, 2013): 좋은 디자인의 두 핵심 특성은 discoverability와 understanding; signifier는 행동 가능 지점을 *알려 주는* 지각 가능한 신호(affordance와 구분). [서지만] — [Basic Books / Hachette](https://www.hachettebookgroup.com/titles/don-norman/the-design-of-everyday-things/9780465050659/); signifier 개념: Norman, "Signifiers, not affordances", *interactions* 15(6), 2008, doi:10.1145/1409040.1409044 [서지만] — [ACM DOI](https://doi.org/10.1145/1409040.1409044)
- **Minimal Manual** (Carroll, Smith-Kerker, Ford & Mazur-Rimetz, 1987, *Human–Computer Interaction* 3(2):123–153): 두 실험에서 상용 self-instruction 매뉴얼보다 더 효율적인 학습 진척. [검증: 요지] — [Penn State Pure](https://pure.psu.edu/en/publications/the-minimal-manual/); [PDF](https://davis68.github.io/2016-12-12-ttt-uiuc/files/papers/carroll-minimal-manual-1987.pdf)
  - 정량: van der Meij의 후속 논문은 Carroll et al.(1987)이 **학습 시간 40% 단축, 기술 유지 58% 향상**을 보였다고 인용. [2차 인용, 원문에서 직접 확인 못 함] — [Univ. Twente](https://research.utwente.nl/en/publications/f811580e-953a-4312-a1ee-9916b3f98e05)
  - 재현: Lazonder & van der Meij (1993) 원 연구와 유사하게 minimalist 사용자가 더 빠르고 잘 학습. [2차] — [Twente PDF](https://meilu.jpshuntong.com/url-68747470733a2f2f7269732e757477656e74652e6e6c/ws/files/6853553/Meij93assessment.pdf)
  - **[논쟁]** 비판: minimal manual이 대조군 매뉴얼을 "기반"으로 만들어졌고, 설계자가 과업도 설정해 유리했을 수 있다는 지적. — [Univ. Twente](https://research.utwente.nl/en/publications/f811580e-953a-4312-a1ee-9916b3f98e05)
  - Minimalism 원칙 요약(실제 과업 중심, 읽기 최소화, 오류 인식·복구 지원, 자기 주도 탐색). [2차] — [InstructionalDesign.org](https://www.instructionaldesign.org/theories/minimalism/)

### Inferences
- **→ ADE**: 사용자의 불만은 gulf of evaluation(“지금 무슨 상태인가: 2회차? 위험 3? ■■○○?”)과 gulf of execution(“무엇을 눌러야 하나?”) 둘 다로 읽힌다. "다음 행동 버튼 하나 + 막힌 이유 문구"는 execution gulf를 줄이는 좋은 signifier이므로 핵심으로 남기고, evaluation 쪽은 기호 대신 **한 문장 상태 요약**("리뷰 지적 2개에 판정이 필요합니다")으로 바꾸는 것이 Norman 원칙에 부합.
- **→ ADE**: Conceptual model 측면 — "작업 > 단계 > 대화" 구조가 화면에서 명시적으로 보이지 않으면 사용자는 기존 채팅 앱 모델(assimilation)로 해석한다. 리뷰 탭이 읽기 전용인 이유, [고침]을 누르면 구현으로 돌아가는 이유 등 모델의 핵심 규칙은 **그 순간의 피드백 문구**로 가르쳐야 한다(매뉴얼 대신).
- **→ ADE**: Minimal Manual 원칙을 UI에 옮기면 — 첫 작업에서 사용자는 "요청 입력 → Claude 기준 초안 승인"이라는 실제 과업을 바로 하고, 다른 단계 개념은 그 단계에 도달했을 때 처음 등장해야 한다(staged introduction).

### Gaps
- Minimal Manual 40%/58% 수치는 원문 PDF에서 직접 확인하지 못함(2차 인용).
- Norman 저서 내용은 서지 기반으로 기술했고 이번 조사에서 원문 인용 확인은 하지 않음.

---

## 4. Information scent · 단일 primary action · choice overload · defaults

### Takeaway
사용자는 링크/버튼 라벨의 "scent"로 경로를 고르며, 첫 클릭이 맞으면 성공률이 크게 높다(크기는 논쟁). Choice overload는 보편적 효과가 아니라 **선택지가 복잡하고 선호가 불확실하며 노력을 줄이고 싶을 때** 나타난다. 기본값(defaults)은 행동을 강하게 좌우한다.

### Cited Findings
- **Information foraging / scent** (Pirolli & Card, 1999, "Information foraging", *Psychological Review* 106(4):643–675, doi:10.1037/0033-295X.106.4.643): 사용자는 단서(scent)의 강도로 경로의 가치를 추정. [서지만] — [DOI](https://doi.org/10.1037/0033-295X.106.4.643)
- **First-click** (Bailey & Wolfson, 2009, "FirstClick Usability Testing"): 12개 연구 분석에서 첫 클릭이 올바른 경로면 과업 성공 **87%**, 아니면 **46%**. [2차 다수 인용] — [MeasuringU 재검토](https://measuringu.com/?p=193); [Lyssna 가이드](https://lyssna.com/guides/first-click-testing)
  - **[논쟁]** MeasuringU 재분석은 Bailey의 약 2:1 비율보다 훨씬 작은 이점만 관찰(데이터셋에 따라 상이). — [MeasuringU](https://measuringu.com/?p=193)
- **Choice overload 원 연구** (Iyengar & Lepper, 2000, *JPSP* 79(6):995–1006, doi:10.1037/0022-3514.79.6.995; 잼 24종 vs 6종). [서지만] **[논쟁: 재현성]** — [DOI](https://doi.org/10.1037/0022-3514.79.6.995)
- **메타분석 1** (Scheibehenne, Greifeneder & Todd, 2010, *Journal of Consumer Research* 37(3):409–425): 50개 실험 63개 조건(N=5,036) 통합 시 **평균 효과 ≈ 0**, 연구 간 분산 큼; 신뢰할 만한 충분조건 발견 못 함. [검증] — [RePEc](https://ideas.repec.org/a/oup/jconrs/v37y2010i3p409-425.html); [Basel PDF](https://edoc.unibas.ch/20586)
- **메타분석 2** (Chernev, Böckenholt & Goodman, 2015, *Journal of Consumer Psychology* 25(2):333–358): 99개 관측(N=7,202). 조절변수 **4개 — choice set complexity, decision task difficulty, preference uncertainty, decision goal(노력 최소화 목표)** — 를 고려하면 assortment size의 choice overload 효과가 유의. [검증: 초록] — [Kellogg 초록](https://www.kellogg.northwestern.edu/faculty/research/detail/2015/when-product-assortment-leads-to-choice-overload-a-conceptual)
- **Defaults** (Johnson & Goldstein, 2003, "Do Defaults Save Lives?", *Science* 302(5649):1338–1339, doi:10.1126/science.1091721): 온라인 실험에서 동의율 opt-out 기본값 **82%**, 중립(기본값 없음) **79%**, opt-in 기본값 **42%**. 유럽 opt-out 국가가 opt-in 국가보다 동의율 높음. [검증] — [AMA JDSC PDF](https://joe-prod.ama-assn.org/sites/joedb/files/2018-07/jdsc1-0509.pdf); [Decision Lab](https://thedecisionlab.com/insights/health/can-defaults-save-lives-the-power-of-default-options-on-life-saving-decisions)
  - **[논쟁]** 그래프는 "동의"이지 실제 기증이 아니며 실제 차이는 더 작다는 비판; 2020 리뷰는 presumed consent가 동의·기증·이식을 늘리되 다른 지원 장치와 함께일 때 효과적이라 결론. — [Marginal Revolution](https://marginalrevolution.com/marginalrevolution/2018/08/presumed-consent-wales-falls-short.html); [Behavioral Science & Policy 리뷰](https://behavioralpolicy.org/wp-content/uploads/2020/01/Does-changing-defaults-save-lives_-Effectd-of-presumed-consent-organ-donation-policies.pdf)
- 단일 primary CTA의 전환율 효과를 다룬 peer-reviewed 연구는 이번 조사에서 확인하지 못함(Gaps 참고). 가장 가까운 근거는 Hick-Hyman(§2)과 Chernev의 조절변수(복잡도·불확실성).

### Inferences
- **→ ADE**: "다음 행동 버튼 하나"는 first-click 근거와 Chernev 조절변수(사용자가 단계 의미를 모를 때 = preference uncertainty 높음) 모두에 부합한다. 다만 이 버튼의 **라벨이 scent를 가져야** 한다 — "다음"이 아닌 "기준 승인하고 시작", "PR 만들기", "지적 2개 판정하기"처럼 결과를 말하는 동사구.
- **→ ADE**: 선택지 자체(스킬 선택·판정 3지선다·위험도)는 Claude가 기본값을 미리 채우는 현재 방향(기준 초안, 규칙 우선 스킬 선택)이 defaults 근거와 맞다. 사용자는 기본값을 받아들이는 경향이 강하므로, **기본값이 안전한 쪽**(예: 위험 높으면 리뷰 생략 불가)이어야 한다.
- **→ ADE**: 판정 UI의 "고치기/기각+사유/나중" 3개 선택은 개수로는 문제없지만, 지적마다 반복되면 decision task difficulty가 누적 → 지적별 기본 제안값(예: 중요=고치기 미리 선택)으로 결정 수를 줄일 수 있음.

### Gaps
- "화면당 primary action 1개"의 효과를 정량 검증한 학술 연구는 찾지 못함 — 실무 가이드(디자인 시스템) 수준의 근거만 존재.
- Bailey & Wolfson 2009 원문(학회/게재처)은 직접 확인하지 못함; 2차 인용만.
- Iyengar & Lepper 원 수치(구매율)는 이번 조사에서 재확인하지 않음.

---

## 5. Wizard vs 비모달 step indicator — 언제 돕고 언제 해치나

### Takeaway
Wizard(staged disclosure)는 **초보자·드물게 하는 과업·단계 간 의존이 적은 선형 과업**에 적합하고, 자주 반복하는 과업·전문가·단계를 오가야 하는 과업에는 부적합하다. 숙련자에게는 단계별 안내가 expertise reversal을 일으킬 수 있다.

### Cited Findings
- NN/g: wizard = 이후 단계가 이전 입력에 의존할 수 있는 단계별 프로세스; **초보자나 드문 과정(설정·setup)**에 권장. [검증: 일부 발췌] — [NN/g Wizards](https://www.nngroup.com/articles/wizards/)
- NN/g Progressive Disclosure: staged disclosure(wizard)는 단계 간 상호의존이 적을 때만 작동하고, 사용자가 단계를 계속 오가야 하면 실패. [검증] — [NN/g](https://www.nngroup.com/articles/progressive-disclosure/)
- Microsoft Windows UX Guidelines: wizard는 경험이 필요한 복잡·드문 과업용, 튜토리얼 용도로 쓰지 말 것; wizard 남용은 지나치게 복잡한 UI의 신호일 수 있음. [실무 가이드] — [Microsoft Learn: Wizards](https://learn.microsoft.com/en-ie/Windows/Win32/uxguide/win-wizards)
- 디자인 시스템 가이드(Visa, Semrush): 4단계 이상 긴 폼에 multi-step 권장, 교육용·매우 큰 과업에는 비권장. [실무 가이드] — [Visa Design](https://design.visa.com/patterns/wizard/usage/); [Semrush Intergalactic](https://developer.semrush.com/intergalactic/components/wizard/wizard)
- Expertise reversal(§2): 초보자용 안내가 숙련자에겐 중복 부담. [검증: 요지] — [UOW](https://ro.uow.edu.au/edupapers/136)

### Inferences
- **→ ADE**: ADE의 작업 흐름은 (a) **매일 반복**되고, (b) 사용자 1인이 곧 숙련자가 되며, (c) 리뷰→구현 루프로 **단계를 왕복**한다 — 세 조건 모두 모달 wizard에 불리. 따라서 현재의 **비모달 단계 표시줄(현재 위치 표시) + 다음 행동 1개**가 근거상 맞는 형식이다. 단계 이동을 강제(잠금)하기보다 "어디에 있고 다음이 무엇인가"만 보여 주는 breadcrumb형 표시가 적합.
- **→ ADE**: 단, 6단계(정의→병합 뒤)를 처음부터 모두 라벨로 노출하는 것은 초보 시점에서 미래 단계의 의미까지 해석하게 만든다. 첫 사용에서는 "지금 단계 이름 + 남은 단계 수" 정도로 줄이고, 해당 단계에 도달할 때 이름을 드러내는 방식이 staged disclosure 원칙과 합치.
- **→ ADE**: 위험도 0~1에서 정의 단계를 건너뛰는 규칙은 "자주 하는 단순 작업에 wizard를 강제하지 말라"는 가이드와 일치하는 좋은 결정.

### Gaps
- Wizard vs 비모달 표시를 동일 과업에서 직접 비교한 peer-reviewed 실험(완료 시간·오류)은 이번 조사에서 찾지 못함. 근거는 NN/g·플랫폼 가이드라인과 expertise reversal의 간접 추론.
- NN/g Wizards 글 전문(정량 데이터 유무)은 확인하지 못함.

---

## 6. 단순성 검증 지표 — SUS · first-click · time-to-first-success · 5-second test · cognitive walkthrough

### Takeaway
"매뉴얼 없이 쓸 수 있나"는 **cognitive walkthrough**(설계 단계, 학습성 전용 검사)와 **first-click/과업 기반 테스트**(무사전설명 사용자)로 직접 검증하고, SUS로 전반적 만족을 벤치마크(평균 68)하는 조합이 표준적이다.

### Cited Findings
- **Cognitive walkthrough** (Wharton, Rieman, Lewis & Polson, 1994, "The cognitive walkthrough method: A practitioner's guide", in Nielsen & Mack (eds.), *Usability Inspection Methods*, Wiley): **탐색에 의한 학습(learning by exploration)**의 용이성을 평가하는 검사법. 각 행동 단계마다 4개 질문 — (1) 사용자가 올바른 효과를 달성하려 할까? (2) 올바른 행동이 가능하다는 것을 알아챌까? (3) 그 행동을 원하는 효과와 연결할까? (4) 올바른 행동 후 진척을 보게 될까? [서지만: 질문 문구는 널리 인용되는 버전, 원문 미확인] — [NN/g: Cognitive Walkthroughs](https://www.nngroup.com/articles/cognitive-walkthroughs/) **[오래됨: 1994, 그러나 현재도 표준 기법]**
- **SUS** (Brooke, 1996, "SUS: A 'quick and dirty' usability scale", in *Usability Evaluation in Industry*, Taylor & Francis): 10문항 5점 척도. [서지만] — [MeasuringU SUS](https://measuringu.com/?p=495)
  - 벤치마크: 평균 **68 = 50th percentile**, 75 ≈ 73rd percentile; SUS 점수는 백분율이 아님. [검증] — [MeasuringU](https://measuringu.com/?p=495)
  - Bangor, Kortum & Miller (2009, *Journal of Usability Studies* 4(3)): 약 1,000개 SUS 설문에 7점 형용사 척도 추가, SUS와 r=0.822 상관. 형용사 구간(“Good”, “Excellent” 등)의 정확한 경계는 출처마다 다르게 인용되므로 원문 확인 필요. [검증 + 경계 논쟁] — [JUS PDF](https://uxpajournal.org/wp-content/uploads/sites/7/pdf/JUS_Bangor_May2009.pdf); [Bentley UX Center](https://www.bentley.edu/centers/user-experience-center/what-every-client-should-know-about-sus-scores)
  - Bangor, Kortum & Miller (2008, *IJHCI* 24(6):574–594, doi:10.1080/10447310802205776) SUS 실증 평가. [서지만] — [DOI](https://doi.org/10.1080/10447310802205776)
- **First-click testing**: 87% vs 46% (Bailey & Wolfson) — 논쟁 있음(§4). [2차] — [MeasuringU](https://measuringu.com/?p=193)
- **아이콘/기호 테스트**: 인식성은 "이 기호가 무엇을 뜻하나?"로, 기억성은 약 2주 후 재질문. [검증] — [NN/g Icon Usability](https://www.nngroup.com/articles/icon-usability/); 아이콘 테스트 기준(findability 등) — [NN/g Icon Testing](https://www.nngroup.com/articles/icon-testing/)

### Inferences
- **→ ADE (권장 검증 절차, 근거 조합)**:
  1. **Cognitive walkthrough** — 목업 23-F-01~08 각 상태에서 Wharton 4문항을 적용. 특히 Q2(행동이 보이나)·Q4(진척이 보이나)에서 기호·회차 표기가 걸릴 가능성이 높음.
  2. **First-click test** — 설명 없이 23-F 상태 화면을 보여 주고 "리뷰 지적을 처리하려면 어디를 누르나?" 등 상태별 1문항. 첫 클릭이 다음 행동 버튼에 오는 비율을 지표화.
  3. **기호 인식 테스트** — ■▲◆●◌ 각각 "무슨 뜻인가?" 질문, 2주 후 재질문(NN/g 방식). 정답률이 낮으면 라벨화/제거의 근거.
  4. **SUS** — 재설계 전후 비교, 68을 기준선으로. 1인 앱이라 표본이 작아 경향 확인용으로만.
- **→ ADE**: 1인 사용자(본인) 대상이면 본인은 이미 모델을 알고 있어 walkthrough·first-click이 편향된다 → 앱을 모르는 동료 개발자 3~5명으로 진행하는 것이 바람직.

### Gaps
- **Time-to-first-success**(첫 성공까지 시간)를 표준화한 학술 지표·벤치마크는 찾지 못함 — 실무(product analytics의 time-to-value)에서 쓰이는 개념으로 보임.
- **5-second test**(Perfetti/UIE 기원으로 알려짐)의 학술 근거·원 출처는 이번 조사에서 확인하지 못함. NN/g의 "아이콘 5초 규칙"은 다른 개념(디자이너가 아이콘을 떠올리는 시간)이므로 혼동 주의.
- Wharton et al. 1994 원문과 4문항 정확 문구는 직접 확인하지 못함(NN/g 등 2차 기반).
