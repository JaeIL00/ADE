# Apple HIG·WWDC 기준: 여러 단계 작업 흐름을 설명서 없이 이해되게 만들기

> 조사일 2026-11-11. HIG 본문은 developer.apple.com의 HIG JSON 데이터(웹 페이지와 같은 원문)에서 직접 읽었습니다. WWDC 인용은 각 세션 페이지의 transcript에서 가져왔습니다.
> 각 항목의 "Inferences"는 Claude ADE(작업 머리 + 5단계 표시줄 + 위험 배지 + 다음 행동 버튼, 단계 서랍, 대화 탭, ■▲◆●◌ 기호, 위험도 0–3, 심각도 pill)에 어떻게 적용될지 쓴 것입니다.

---

## Q1. HIG의 핵심 원칙: clarity/deference/depth → 2026 Design principles, simplicity, progressive disclosure, disclosure controls, sheet·popover·panel, toolbar, "primary action 하나"

### Takeaway
2026년 6월 HIG가 "Design principles" 페이지를 다시 넣었습니다(Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft, Delight). 예전 iOS 7 시절 테마(clarity·deference·depth)는 이제 쓰지 않습니다. 현재 기준은 "simplicity는 minimalism이 아니다", "가장 중요한 것이 가장 눈에 띄게(hierarchy)", "강조 버튼은 view당 1~2개, toolbar의 primary action은 1개, trailing 쪽", "고급 기능은 disclosure로 접어 둔다", "disclosure button은 view당 1개"입니다.

### Cited Findings
**원칙 체계 (2026 개정)**
- HIG "Design principles" 페이지의 change log: "June 8, 2026 — Reintroduced design principles." 8개 범주는 Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft, Delight입니다. 짝이 되는 영상은 WWDC26 "Principles of great design"(session 250)입니다 — [HIG Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- Simplicity 항목: "Include just what's necessary. Simplicity isn't minimalism. Aim for a focused, useful experience that keeps the important things close by and lets the others fall away." 이어서 "Establish hierarchy… Prioritize recognizable controls and a consistent structure that helps people understand where they are and what comes next." — [HIG Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)
- Agency 항목: "Stay out of the way… get them directly to the task", "When a guided flow is necessary, make it easy to skip or escape", "Help people recover from mistakes… Build forgiveness into your design" — [HIG Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)
- Familiarity 항목: "Use concepts that people know", "Keep visuals and interactions consistent", "Provide clear feedback… Show when controls are available, indicate when content changes" — [HIG Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)
- Flexibility 항목: "Preserve a person's context… Keep content and controls in consistent, predictable positions" — [HIG Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)
- clarity·deference·depth는 iOS 7 HIG의 세 테마였습니다. 현재 HIG의 Design principles 페이지에는 이 세 단어가 없습니다(직접 확인). Liquid Glass 시기의 서술은 hierarchy·harmony·consistency 쪽으로 옮겨 갔다는 2차 해설도 있습니다 — [Creative Bloq (iOS 7)](https://www.creativebloq.com/apple/designers-need-know-ios7-6133221), [Create with Swift (2차 해설)](https://www.createwithswift.com/liquid-glass-redefining-design-through-hierarchy-harmony-and-consistency/). 삭제 시점을 Apple이 공식으로 밝힌 자료는 찾지 못했습니다(Gaps 참고).
- Liquid Glass(2025): "Liquid Glass forms a distinct functional layer for controls and navigation elements… that floats above the content layer, establishing a clear visual hierarchy between functional elements and content." "Don't use Liquid Glass in the content layer." "Use Liquid Glass effects sparingly… Limit these effects to the most important functional elements" — [HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials)

**Progressive disclosure / disclosure controls**
- "Use a disclosure control to hide details until they're relevant. Place controls that people are most likely to use at the top of the disclosure hierarchy so they're always visible, with more advanced functionality hidden by default." — [HIG Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls)
- "Provide a descriptive label when using a disclosure triangle… like 'Advanced Options.'" / "Use no more than one disclosure button in a single view. Multiple disclosure buttons add complexity and can be confusing." / "Place a disclosure button near the content that it shows and hides." — [HIG Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls)
- WWDC17 "Essential Design Principles": "Progressive disclosure gradually eases people from the simple to the more complex." "it is okay to make the most useful 20 percent of functions easier to find by hiding the other 80 percent." 단, 같은 기법이 "can bury information or functionality" — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)

**Sheet / popover / panel / modality**
- Sheet: "useful for requesting specific information… or presenting a simple task that they can complete before returning to the parent view." "In macOS… a sheet is always modal." "For complex or prolonged user flows, consider alternatives to sheets… In a macOS experience, you might want to open a new window or let people enter full-screen mode." "Display only one sheet at a time." — [HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)
- Sheet의 Done 버튼은 "always pair it with a Cancel button… or a Back button… Relying solely on the Done button implies that completing the task is the only way to exit" — [HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)
- 메인 작업에 영향을 주는 보조 정보는 nonmodal로: "use a nonmodal view when you want to present supplementary items that affect the main task… consider using… a panel in macOS" — [HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)
- Modality: "Present content modally only when there's a clear benefit." "Aim to keep modal tasks simple, short, and streamlined." "avoid creating a modal experience that feels like an app within your app." "Make it easy to identify a modal view's task… provide a title that names the modal view's task." — [HIG Modality](https://developer.apple.com/design/human-interface-guidelines/modality)
- Popover: "expose a small amount of information or functionality… limit… to a few related tasks." "Show one popover at a time… Never show a cascade." "Avoid using a popover to show a warning. People can miss a popover or accidentally close it." — [HIG Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)
- Panel: "give people quick access to important controls or information related to the content they're working with… that affect the selected item in the active document" — [HIG Panels](https://developer.apple.com/design/human-interface-guidelines/panels)
- Inspector는 독립 HIG 페이지가 없습니다(JSON 없음 확인). Split views 페이지에서 Keynote가 "the slide navigator, the presenter notes, and the inspector pane"을 split view pane으로 둔다고 예로 듭니다 — [HIG Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- Window bottom bar: "Avoid putting critical information or actions in a bottom bar, because people often relocate a window in a way that hides its bottom edge." — [HIG Windows](https://developer.apple.com/design/human-interface-guidelines/windows)

**Toolbar와 primary action**
- "Use the .prominent style for key actions such as Done or Submit. This separates and tints the action so there's a clear focal point. Only specify one primary action, and put it on the trailing side of the toolbar." — [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- "Trailing edge… includes a primary action like Done when one exists. Items on the trailing edge remain visible at all window sizes." / "Group navigation controls and critical actions like Done, Close, or Save in dedicated, familiar, and visually distinct sections." — [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- "Choose items deliberately to avoid overcrowding." "Make sure the meaning of each control is clear. Don't make people guess or experiment to figure out what a toolbar item does." — [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- 창 제목: "Provide a useful title for each window… keep the title under 15 characters" / "Don't title windows with your app name." — [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- Buttons: "use a button that has a prominent visual style for the most likely action in a view… Keep the number of prominent buttons to one or two per view. Presenting too many prominent buttons increases cognitive load." "Use style — not size — to visually distinguish the preferred choice." — [HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- "Assign the primary role to the button people are most likely to choose… responds to the Return key." "Don't assign the primary role to a button that performs a destructive action… people sometimes choose a primary button without reading it first." — [HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- 진행 중 버튼: "Configure a button to display an activity indicator… the label 'Checkout' could change to 'Checking out…'" / macOS push button: "Append a trailing ellipsis to the title when a push button opens another window, view, or app." — [HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- WWDC26: "When your hierarchy is strong, the most important item on the screen is always the most obvious one." "In a simple interface, every element earns its place." "Sometimes, simple means adding context and information, so people can make informed decisions." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)

### Inferences (ADE 적용)
- **작업 머리 = toolbar 규칙을 그대로 적용.** 다음 행동 버튼은 view 전체에서 유일한 prominent(accent) 버튼으로 두고, 머리의 trailing 끝에 고정합니다. 단계 서랍, 리뷰 판정, 대화 탭 안에 다른 accent 버튼이 동시에 있으면 "1~2개" 규칙을 어깁니다. 다른 버튼은 모두 plain/bordered로 둡니다.
- **"[병합]"처럼 되돌리기 어려운 행동**은 머리의 primary 버튼에 두되 바로 실행하지 않습니다. 이름에 "…"를 붙이고(`병합…`) sheet를 열어 확인받습니다. Buttons의 ellipsis 규칙과 destructive 금지 규칙에 맞습니다.
- **단계 서랍 = disclosure control.** 서랍은 "지금 단계에서 사람이 할 일"만 위에 보이게 하고 나머지는 접습니다. 접힘 상태 라벨은 "Advanced Options"처럼 무엇이 숨었는지 말해야 합니다(예: "증거 2/4 보기"). 서랍 말고 다른 펼침 버튼을 같은 열에 두지 않습니다(disclosure button은 view당 1개).
- **병합 = sheet가 맞음.** 짧고 한 번에 끝나는 결정 + Cancel 짝이 있으므로 HIG의 sheet 용례와 정확히 맞습니다. 반대로 리뷰 판정처럼 길고 여러 단계인 일은 sheet보다 본문(또는 별도 창)이 맞습니다.
- **경고를 popover에 넣지 않음.** 차단 사유(예: "증거가 현재 HEAD에 묶이지 않음")는 popover가 아니라 버튼 옆 고정 문구나 alert/sheet로 보여 줍니다.
- **"simple ≠ minimal".** 사용자의 "단순하게"는 요소를 줄이라는 뜻보다 "가장 중요한 것 하나가 가장 잘 보이게"(hierarchy)라는 뜻으로 해석하는 편이 HIG와 맞습니다. 위험 배지, 기호 범례, 단계 pill이 모두 같은 무게로 보이면 hierarchy가 약해집니다.

### Gaps
- clarity·deference·depth를 HIG에서 언제 뺐는지 Apple 공식 기록은 찾지 못했습니다. 2022년 통합 HIG 개편 때로 추정하지만 출처가 없습니다.
- 현재 HIG에는 "Inspectors" 독립 페이지가 없습니다. inspector 전용 지침은 split views·panels에 흩어져 있습니다.

---

## Q2. Apple은 여러 단계 진행과 상태를 범례·설명서 없이 어떻게 전달하나 (Xcode, Xcode Cloud, App Store Connect, progress indicator, feedback)

### Takeaway
Apple의 상태 표시는 (1) **평이한 문장으로 된 상태 이름**("Waiting for Review", "In Review", "Pending Developer Release"), (2) **색 3단계 = 누구 차례인지**(빨강 = 당신이 할 일, 노랑 = 진행 중, 초록 = 끝), (3) **상태를 대상 가까이에 수동적으로**(passive) 두고 중요한 것만 끼어들기, (4) **진행 설명은 구체적인 동사로**("Processing…" 대신 하는 일을 말함), (5) **클릭하면 원인으로 이동**(Xcode의 오류 표시 → Issue navigator)으로 이뤄집니다. 범례가 필요한 추상 기호는 쓰지 않습니다.

### Cited Findings
- App Store Connect 상태: "A red status indicator… means that you need to perform an action before the app distributes. A yellow status indicator… means that a process, controlled either by you or Apple, is still happening. A green status indicator… means that the app is Ready for Distribution." 상태 이름은 모두 문장형입니다(Prepare for Submission, Ready for Review, Waiting for Review, In Review, Rejected, Pending Developer Release 등). 각 상태 설명에 "지금 할 수 있는 일"을 같이 적습니다(예: Waiting for Review 중 "you can: Edit certain app information… Remove the build from review") — [App Store Connect Help: App and submission statuses](https://developer.apple.com/help/app-store-connect/reference/app-and-submission-statuses/)
- Xcode toolbar의 activity view는 "shows the progress of any executing tasks", "displays status messages"를 맡습니다. 경고·오류 표시는 문제가 있을 때만 나타나고("Appears when there are errors that will prevent the project from building"), "Clicking on the errors indicator opens the Issue navigator." — [Xcode Help: About the toolbar](https://help.apple.com/xcode/mac/current/en.lproj/dev3d5b7ecc3.html)
- Xcode Cloud workflow는 Start conditions → Environment → Actions(Build, Test, Analyze, Archive) → Post-actions로 나뉜 고정된 순서의 구성입니다. "Auto-cancel Builds"가 기본이라 새 변경이 오면 이전 빌드를 자동 취소합니다. 근거는 "the fifth change supersedes the others"입니다 — [Xcode Cloud workflow reference](https://developer.apple.com/documentation/xcode/xcode-cloud-workflow-reference)
- Feedback: "match the significance of the information to the way it's delivered… display status information in a passive way so that people can view it when they need it. In contrast, a warning about possible data loss needs to interrupt people." — [HIG Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback)
- "Consider integrating status feedback into your interface. When status feedback is available near the items it describes, people get important information without having to take action or leave their current context." (예: Mail toolbar의 최근 업데이트·읽지 않은 수) — [HIG Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback)
- "confirm that a significant action or task has completed… reserve this type of confirmation for activities that are sufficiently important." "Show people when a command can't be carried out and help them understand why." — [HIG Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback)
- Progress indicators: "When possible, use a determinate progress indicator." "Keep progress indicators moving… If a process stalls… provide feedback that helps people understand the problem and what they can do about it." "display a description… Avoid vague terms like loading or authenticating." "Display a progress indicator in a consistent location." "When it's feasible, let people halt processing… include a Cancel button." — [HIG Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators)
- macOS: "Prefer an activity indicator (spinner) to communicate the status of a background operation… next to a specific control, such as a button." "Avoid labeling a spinning progress indicator." — [HIG Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators)
- 여러 단계 흐름의 말: "Give clear guidance and use consistent language throughout processes with multiple steps… Begin with language like 'Get Started'… use the button label to hint at the next step, or use terms like 'Continue' or 'Next,' but be consistent… Make it clear when a flow is complete by using language like 'Done.'" — [HIG Writing](https://developer.apple.com/design/human-interface-guidelines/writing)
- 빈 화면: "Provide clear next steps on any blank screens… guide people on actions they can take, and give them a button or link to do so." — [HIG Writing](https://developer.apple.com/design/human-interface-guidelines/writing)
- Calibration(여러 단계 사람 참여의 한 예): "give them an explicit goal and show their progress toward it" (Face ID의 눈금이 진행에 따라 바뀜) — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- WWDC17 wayfinding: "where am I? Where can I go? What will I find when I get there? What's nearby? And how do I get out?" "Every screen in your app should answer all of these questions." Feedback는 "What can I do? What just happened? What is currently happening? And what will happen in the future?"에 답합니다 — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)

### Inferences (ADE 적용)
- **"누구 차례인가"를 색 3단계로.** App Store Connect의 빨강(당신이 할 일)/노랑(진행 중, 기다리면 됨)/초록(끝)을 단계 표시줄에 그대로 옮기면 범례 없이 읽힙니다. 예: `정의 ✓ › 구현 ⟳(Claude 작업 중) › 검증 ● 내 차례` 처럼 "내 차례" 단계만 강조합니다. 색만으로 구분하지 말고 글자를 함께 둡니다(Q3).
- **단계 이름을 상태 문장으로.** "검증 3/4"보다 "증거 1개 빠짐", "리뷰 진행 중", "판정 기다림(3건)", "병합 가능" 같은 App Store Connect식 문장형 상태가 설명서 없이 읽힙니다. 숫자 분수는 보조로만 씁니다.
- **상태 문장 아래에 "지금 할 수 있는 일"을 같이 적기.** App Store Connect가 상태마다 가능한 행동을 적는 것처럼, 서랍 첫 줄은 "지금 상태 + 당신이 할 일 한 줄"로 고정합니다.
- **오류·차단은 클릭하면 원인으로 이동.** Xcode의 오류 표시 → Issue navigator처럼, "증거 빠짐"을 누르면 해당 기준 행으로, "중요 지적 2"를 누르면 해당 지적으로 이동하게 합니다.
- **진행 문구는 구체적으로.** "검증 중…"보다 "`npm run typecheck` 실행 중", "security-review 스킬로 auth 경로 검토 중"처럼 씁니다. 자동 리뷰 진행(23-F-04)은 determinate가 가능하면(스킬 3개 중 1개 끝) 그렇게 보여 주고, 취소 버튼을 둡니다.
- **수정 루프의 "회차"·흐려진 증거는 Xcode Cloud의 auto-cancel 개념과 같음.** "새 변경이 이전 결과를 대체한다"는 사실을 문장으로 보여 주면("코드가 바뀌어 이전 증거 2개가 다시 확인 필요") 회차 숫자를 외울 필요가 없습니다.
- **wayfinding 체크.** 작업 머리 한 줄이 "어디(목표·단계) / 무엇이 진행 중 / 다음은 무엇 / 나가는 법"에 모두 답하는지를 화면마다 확인하는 체크리스트로 쓸 수 있습니다.

### Gaps
- Xcode Cloud의 Report navigator UI(빌드 상태 아이콘, 액션별 진행)를 설명하는 현재 공식 문서 페이지는 찾지 못했습니다(시도한 경로가 404). Xcode 26의 activity view 변경 여부도 확인하지 못했습니다.
- Final Cut Pro, Logic Pro의 백그라운드 작업 창(Background Tasks)을 다룬 공식 설명은 이번 조사에서 확인하지 않았습니다.
- macOS 설치 프로그램(Installer)의 단계 사이드바(소개 → 대상 → 설치 유형 → 설치 → 요약)에 대한 HIG 공식 설명은 찾지 못했습니다. 관찰로만 알려진 패턴입니다.

---

## Q3. 아이콘·기호에 라벨이 필요한가, SF Symbols 사용, 자체 기호 체계를 피해야 하나

### Takeaway
Apple은 "익숙한 동작 = 익숙한 기호"만 기호 단독으로 쓰고, 익숙하지 않은 패턴에는 **글자를 붙이라고** 분명히 말합니다. 색만으로 의미를 전하지 말고, 같은 모양은 같은 뜻으로만 쓰고, 통계 jargon(퍼센트 등)보다 이해하기 쉬운 개념으로 바꾸라고 합니다. 자체 기호 어휘(■▲◆●◌처럼 모양마다 의미를 붙인 것)는 Apple 지침상 "범례를 외워야 하는 unfamiliar pattern"에 해당합니다.

### Cited Findings
- "Consider using text when a short label communicates more clearly than an icon… consider starting the label with a verb." "Try to associate familiar actions with familiar icons." — [HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- Toolbar: "Prefer simple, recognizable symbols for items instead of text, except for actions like edit that aren't well-represented by symbols." "Don't make people guess or experiment to figure out what a toolbar item does." — [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- Icons: "Create a recognizable, highly simplified design… icons work best when they use familiar visual metaphors that are directly related to the actions they initiate or content they represent." "Maintain visual consistency across all interface icons." "Provide alternative text labels for custom interface icons." 2025년 6월에 common actions용 SF Symbols 표("Standard icons")를 추가했습니다 — [HIG Icons](https://developer.apple.com/design/human-interface-guidelines/icons)
- Color: "Avoid relying solely on color to differentiate between objects, indicate interactivity, or communicate essential information… you can use text labels or glyph shapes to identify objects or states." — [HIG Color](https://developer.apple.com/design/human-interface-guidelines/color)
- SF Symbols multicolor는 본래 색으로 뜻을 강화합니다(예: trash.slash의 빨강 = data loss). "using system-provided colors ensures that symbols automatically adapt to accessibility accommodations" — [HIG SF Symbols](https://developer.apple.com/design/human-interface-guidelines/sf-symbols)
- WWDC21 "Discoverable design": 아이콘만으로는 모호하다("Is that a book? A favorite newspaper?"), "By adding labels, we clarify the meaning of each icon." "If you are building unique designs or interactions that people may not be familiar with, you should include words or on-screen elements that help people understand what to do." 익숙한 패턴(뒤로 가기 chevron)에는 추가 단서가 필요 없다고 합니다 — [WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)
- 같은 세션: 하트 아이콘이 "add to favorites"로 오해됐고, 결국 "Suggest toast like this", "Stop Suggesting Avocado Toast"처럼 결과를 말하는 문구로 바꿨습니다 — [WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)
- WWDC26: "things that look the same should behave the same." "For common actions, there's no need to reinvent the wheel." "The trick to metaphors, is making sure they aren't too literal or abstract." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- WWDC17: "it is best to be consistent with the symbol that they are most familiar with." — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)
- ML: "In general, avoid technical or statistical jargon… using percentages, statistics, and other technical jargon doesn't help people assess the results." "translate confidence values into concepts that people already understand" — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- Writing: "Create a list of common terms, and reference that list to keep your language consistent." "avoiding jargon" — [HIG Writing](https://developer.apple.com/design/human-interface-guidelines/writing)

### Inferences (ADE 적용)
- **■▲◆●◌는 Apple 기준으로 "unfamiliar pattern"이라 글자가 필요합니다.** 모양 5개에 판정 출처를 매기는 체계는 사용자가 범례를 외워야 합니다. HIG/WWDC 방향은 기호를 없애거나, 기호 옆에 짧은 글자를 항상 붙이는 것입니다(`■ 실행 결과`, `▲ 규칙`, `◆ AI 판단`, `● 내가 판단`, `◌ CI`). 더 단순하게는 출처를 문장 속에 녹여 "typecheck 통과(실행 결과)", "AI가 보기에 위험"처럼 씁니다.
- **같은 기호를 두 뜻으로 쓰지 않기.** 현재 설계에서 ▲/◆가 "스킬 선택 이유"와 "지적의 판정 출처" 두 뜻을 가집니다. "things that look the same should behave the same"에 어긋납니다. 한쪽은 글자로 바꾸는 편이 안전합니다.
- **위험도 0–3 숫자 = 통계 jargon에 가까움.** ML 지침의 "concepts people already understand"에 따라, 숫자보다 결과 중심 문구가 낫습니다(예: "인증 코드 변경 → 보안 리뷰 필수", "문서만 변경 → 바로 병합 가능"). 숫자는 tooltip 보조로 내립니다. App Store Connect식 색 3단계와 겹치지 않게, 위험은 색보다 글자로 표시합니다.
- **SF Symbols 대체.** Electron 앱이라 SF Symbols를 바로 쓸 수 없더라도, 원칙은 "익숙한 은유"입니다. 체크(통과), 경고 삼각형(주의), 사람 실루엣(사람 판단), 반짝이(AI) 같은 널리 알려진 은유가 추상 도형(■◆)보다 학습 비용이 낮습니다. (SF Symbols는 Apple 플랫폼 밖 사용에 라이선스 제한이 있다는 점은 확인 필요 — Gaps)
- **심각도 pill을 글자로 쓰는 현재 결정("중요/보통/사소, 색으로만 구분하지 않음")은 HIG Color 지침과 맞습니다.**

### Gaps
- SF Symbols를 Electron/웹 앱에서 쓸 수 있는지(라이선스) 이번 조사에서 확인하지 않았습니다. HIG SF Symbols 페이지는 "terms and conditions"를 확인하라고만 합니다.
- "자체 기호 어휘를 만들지 말라"는 문장을 Apple이 그대로 쓴 곳은 없습니다. 위 결론은 icons/buttons/WWDC21의 "unfamiliar → words" 지침에서 추론한 것입니다.

---

## Q4. 튜토리얼 없는 온보딩과 발견성 (Onboarding, Discoverable design)

### Takeaway
Apple은 "experience로 이해되는 앱이 이상적, 필요하면 onboarding은 빠르고 재미있고 optional"이라고 합니다. 일괄 튜토리얼 대신 **맥락 안의 tip(TipKit), 해당 UI 근처의 설명, 해보면서 배우기**를 권합니다. 발견성의 기준은 "손대기 전에 무엇을 할 수 있는지 보이는가"입니다.

### Cited Findings
- "Ideally, people can understand your app or game simply by experiencing it, but if onboarding is necessary, design a flow that's fast, fun, and optional." — [HIG Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)
- "Teach through interactivity… people can safely test an action, discover a feature." — [HIG Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)
- "Consider providing a collection of context-specific tips instead of a single onboarding flow… When you have instructional content that refers to a specific area of the interface, display these instructions near that area." (TipKit) — [HIG Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)
- "If it makes sense to offer a separate tutorial, consider making it optional… don't present it again… make sure it's easy for people to find… in a help… area." "Postpone nonessential setup flows… Provide reasonable default settings." — [HIG Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)
- WWDC21: "People should be able to look at a screen and, before they touch anything, know what they can do, and how." "You need an interface that stands on its own, without heavy-handed tutorials." 지침은 "when the info is relevant, instead of early on in the onboarding"에 줍니다 — [WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)
- WWDC21: "The essential parts of your app should be immediately visible… It's okay for the non-essential parts to require some navigation." "The most minimal user interfaces might not be usable or simple because people won't know what to do." "when the hamburger menu is closed, people don't know what's inside." — [WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)
- WWDC21: 사진 촬영 예시에서 shutter는 대상이 보일 때까지 비활성이고, 윤곽선이 구도를 알려 줍니다(조건이 맞을 때만 행동 가능 + 그 이유를 화면에서 보여 줌) — [WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)
- WWDC26: "Instead of guiding someone down a pre-determined path, let them dive right into your experience." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- Gen AI: "Set clear expectations about what your AI-powered feature can and can't do… For open-ended features like a search bar or generation prompt, consider offering curated suggestions." "offer diverse, predefined example inputs that hint at what's possible." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)

### Inferences (ADE 적용)
- **설명서를 화면에 녹이기.** 단계 서랍의 첫 줄을 "이 단계에서 일어나는 일 + 당신이 할 일" 한 문장으로 두면, 처음 쓰는 사람에게는 TipKit 역할을 하고 익숙한 사람에게는 상태줄 역할을 합니다.
- **기본값으로 단계를 줄이기.** "Postpone nonessential setup / reasonable defaults"는 위험도 0–1 작업에서 정의 단계를 자동으로 건너뛰는 현재 결정과 맞습니다. 더 나아가, 위험이 낮으면 단계 표시줄 자체를 "구현 → 병합" 두 칸으로 줄여 보여 주는 방법도 생각할 수 있습니다(추론).
- **비활성 다음 행동은 이유와 함께.** WWDC21 shutter 예처럼 "[PR 만들기] — 증거 1개 더 필요"로 보이면 사용자가 무엇을 해야 하는지 압니다. 현재 설계(비활성일 때 이유를 버튼 옆 글로)와 맞습니다.
- **첫 요청 입력창에 예시 제안.** 정의 단계 첫 화면에 "로그인 폼에 오류 메시지 추가" 같은 예시 요청 칩을 두는 것이 Gen AI의 curated suggestions 지침과 맞습니다.
- **햄버거/접힌 서랍 안의 필수 정보 주의.** 서랍이 접힌 상태(구현 단계)에서도 "다음에 사람이 해야 할 일이 생겼는지"는 접힌 줄에 보여야 합니다. 숨긴 곳에만 있으면 WWDC21의 hamburger 문제와 같아집니다.

### Gaps
- macOS 데스크톱 pro 앱(Xcode, Final Cut)의 첫 실행 경험을 다룬 Apple 공식 자료는 찾지 못했습니다.

---

## Q5. WWDC 디자인 세션의 단순성·AI 관련 구체 지침

### Takeaway
WWDC17 "Essential Design Principles"는 wayfinding, feedback, visibility, proximity, mapping, progressive disclosure, consistency를 정리했습니다. WWDC21 "Discoverable design"은 "튜토리얼 없이 서 있는 UI"를 다뤘습니다. WWDC26 "Principles of great design"은 2026 HIG 원칙을 설명하며 AI 기능의 오류 대비를 직접 다룹니다. 세 세션 모두 "가장 중요한 것을 가장 잘 보이게, 나머지는 한 걸음 뒤로"로 모입니다.

### Cited Findings
- WWDC17 Visibility: "Densely packed interfaces can be overwhelming and they can slow decision-making, especially for people who are new to your app." — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)
- WWDC17 Proximity: "The closer a control is to that object, the more we assume there to be a connection between the two." — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)
- WWDC17 Mental model: "Trying to get people to change their mental model of how your app works is risky." — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)
- WWDC17 Feedback: "Every action taken in your app should provide some form of confirmation feedback." — [WWDC17 802](https://developer.apple.com/videos/play/wwdc2017/802/)
- WWDC26 Simplicity: "When we say simple, we don't mean minimal." "Simple designs are frictionless and intuitive." "You'll know you've arrived at simplicity when you have exactly enough!" "Choosing what to build, is often a matter of deciding what not to include." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- WWDC26 Agency: "An interface should never stand in the way of what someone is trying to do." "Use interruptions carefully, and only when someone is about to make a big mistake." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- WWDC26 Responsibility(AI): "When you build intelligent features, you have to anticipate that a model might generate something unexpected or inaccurate." "Think realistically about what could go wrong, and add safeguards." "Consider removing features entirely, if the risks to people's safety outweigh the value." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- WWDC26 Flexibility(Mac): "On Mac, they expect deep workflows, and precise pointer controls." 사람들이 쓰지 않는 컨트롤을 숨기거나 재배치하게 하라고 합니다 — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- WWDC26 trade-off: "You might even find that leaning into one principle, feels like you're compromising on another." — [WWDC26 250](https://developer.apple.com/videos/play/wwdc2026/250/)
- HIG Generative AI 페이지가 연결한 2026 세션에 "Create UI prototypes using agents in Xcode"(WWDC26 227)가 있습니다. Xcode 안의 agent 경험과 관련될 수 있지만 내용은 이번에 확인하지 않았습니다 — [HIG Generative AI (Resources)](https://developer.apple.com/design/human-interface-guidelines/generative-ai), [WWDC26 227](https://developer.apple.com/videos/play/wwdc2026/227/)

### Inferences (ADE 적용)
- **"exactly enough" 기준으로 작업 머리 다이어트.** 목표 + 단계 + 위험 + 다음 행동 + (서랍 요약) + 탭이 대화 위에 세 겹으로 쌓이면 WWDC17의 "densely packed"에 해당합니다. 머리와 서랍 요약을 한 줄로 합치고(상태 문장 + 다음 행동), 위험은 상태 문장에 녹이는 방향이 "exactly enough"에 가깝습니다(추론).
- **Proximity.** 판정 버튼(고치기/기각/나중)은 지적 행 바로 옆에, 증거 실행 버튼은 기준 행 옆에 둡니다. 화면 위쪽 머리에 몰지 않습니다.
- **Mental model 유지.** 사용자는 이미 "PR → 리뷰 → 병합"이라는 GitHub 멘탈 모델을 갖고 있습니다. 단계 이름과 순서를 그 모델에 맞추면(예: "PR 만들기", "리뷰 받기", "병합") 새로 배울 것이 줄어듭니다.
- **Mac의 deep workflow + 숨기기.** 숙련 사용자를 위해 서랍·기호·위험 상세를 숨기거나 펼치는 설정은 HIG/WWDC26의 Flexibility와 맞습니다. 다만 기본값은 단순한 쪽이어야 합니다.

### Gaps
- WWDC24/25의 Apple Intelligence 디자인 세션(예: "Design for intelligence" 계열)의 transcript는 이번 조사에서 확인하지 못했습니다. 이 제목의 세션이 실제로 있는지도 확인하지 않았습니다.
- WWDC26 227(Xcode agents) 내용은 확인하지 않았습니다. ADE와 가장 가까운 Apple 사례일 수 있어 후속 조사 가치가 있습니다.

---

## Q6. HIG "Generative AI"·"Machine learning": AI 결과 표시, confidence, attribution, 사용자 control, 실수 처리

### Takeaway
HIG Generative AI(2025-06 신설, 2026-06 개정)와 Machine learning 페이지의 핵심은 다음과 같습니다. **사람이 결정권을 가진다**(dismiss/revert/retry). **AI가 했다는 것을 밝힌다.** **되돌리기 어려운 행동 전에는 확인받는다.** **진행 중에는 구체적으로 무엇을 하는지 말한다.** **confidence는 숫자 대신 이유(attribution)로 보여 준다.** **confidence가 낮으면 표시 방식을 바꿔 사람에게 확인을 받는다.** **고치는 방법은 AI가 쓴 바로 그 컨트롤로 보여 준다.**

### Cited Findings
- 변경 이력: Generative AI 페이지는 "June 9, 2025 — New page", "June 8, 2026 — Added guidance for letting people refine results and providing feedback during content generation, and updated guidance for choosing a model type." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Keep people in control… ensure they remain in charge of decision making… Give them the ability to dismiss new content they don't want, and revert or retry… Clearly identify when and where you use AI." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Consider consequences and get permission before performing irreversible or potentially problematic tasks… Avoid automating destructive actions… Generally, ask for confirmation before performing a significant action on someone's behalf." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- (2026 추가) "Make it easy for people to refine or revert generated results, and acknowledge when their corrections take effect… surfacing controls like Edit, Undo, Retry, or Adjust near generated content… provide a clear signal that their action had an effect." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- (2026 추가) "Consider giving specific, reassuring feedback during generation… instead of 'Processing…', say 'Finding substitutions for ingredients'… If something goes wrong, describe what happened in plain language and offer a clear next step." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Factor processing time into your design… design a loading experience or generate in the background while a person uses another part of the app." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Raise awareness about and minimize the chance of hallucinations… clearly communicate that AI-generated content may contain errors." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Set clear expectations about what your AI-powered feature can and can't do… If your feature has known limitations, let people know up front." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Consider offering alternate versions of results… Offering people a choice can give them a greater sense of control." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- "Let people share feedback on outputs… Always make providing feedback voluntary… placing a feedback affordance in a clear location that doesn't interrupt the experience… thumbs-up and thumbs-down." — [HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- ML Confidence: "Know what your confidence values mean before you decide how to present them… presenting low-quality results in a prominent way is likely to erode trust." "translate confidence values into concepts that people already understand… instead of '97% match'… 'Because you listen to pop music.'" "Consider changing how you present results based on different confidence thresholds… when confidence is lower, the feature asks people to confirm." — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- ML Attribution: "Consider using attributions to help people distinguish among results." "Avoid being too specific or too general." — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- ML Corrections: "Give people familiar, easy ways to make corrections… showing the steps your app takes as it performs the automated task. For example, Photos highlights the controls it uses to auto-crop a photograph so that people can use the same controls to refine or undo the results." "Let people correct their corrections." "balance the benefits of a feature with the effort required to make a correction… they're likely to stop using the feature if it seems easier to perform the task themselves." — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- ML Mistakes: "Make it easy for people to correct frequent or predictable mistakes." "Be especially careful to avoid mistakes in proactive features… people often have less patience with its mistakes." — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- ML Multiple options: "In general, avoid providing too many options… Make options easy to distinguish and choose." — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- ML Limitations: "Explain how limitations can cause unsatisfactory results… Memoji tells people that it doesn't work well in the dark." — [HIG Machine learning](https://developer.apple.com/design/human-interface-guidelines/machine-learning)
- WWDC21: 피드백 컨트롤 라벨은 결과를 말해야 합니다("Suggest Less Avocado Toast"). 추천 이유를 공개합니다("Because you added avocado toast") — [WWDC21 10126](https://developer.apple.com/videos/play/wwdc2021/10126/)

### Inferences (ADE 적용)
- **"AI가 판단했다"는 표시는 필요하지만, 모양 기호(◆)보다 문구 attribution이 HIG에 맞습니다.** 예: "AI 리뷰: 토큰을 localStorage에 저장함 — auth 경로 규칙 때문에 검토함". "Clearly identify when and where you use AI"와 "Because you…" 패턴을 함께 씁니다.
- **confidence 임계값에 따라 보여 주는 방식을 바꾸기.** 실행 결과로 확인된 증거(관찰)는 조용히 ✓로 두고, AI 판단만 있는 항목은 "확인 필요"로 사람 확인을 요청합니다(Photos 얼굴 인식 패턴). 이렇게 하면 판정 출처 범례가 따로 필요 없고, 출처가 "사람이 확인할 필요가 있는가"로 바로 드러납니다.
- **되돌리기 어려운 행동 = 사람 확인.** 병합, 되돌리기 PR, 규칙 승격은 AI가 제안만 하고 사람이 sheet에서 확인합니다. 현재 설계와 맞습니다.
- **수정이 반영됐다는 신호.** 지적을 "고치기"로 보내 구현으로 돌아갈 때, 다음 회차에서 해당 지적 옆에 "2회차에서 고침 — 증거: test 통과"처럼 결과를 다시 연결해 보여 주면 "acknowledge when their corrections take effect"를 만족합니다.
- **진행 문구.** 자동 리뷰나 증거 수집 중에는 "Processing…" 대신 하는 일을 구체적으로 씁니다. 실패하면 평이한 말로 원인과 다음 행동 하나를 줍니다.
- **판정 선택지 수 줄이기.** 고치기/기각+사유/나중 3개는 ML의 "avoid too many options"와 맞는 수준입니다. 각 버튼 라벨이 결과를 말하게 합니다(예: "Claude에게 고치게 하기", "무시(사유 입력)", "나중에 보기").
- **수정 비용 > 직접 하는 비용이면 버려짐.** 리뷰 판정·증거 연결 같은 사람 작업이 "직접 diff 보고 병합"보다 번거로우면 사용자는 흐름을 건너뜁니다. 그래서 위험이 낮은 작업은 단계를 자동으로 통과시키는 것이 중요합니다(추론).

### Gaps
- Apple Intelligence 기능(Writing Tools, notification summaries)의 실제 UI에서 AI 표시 방식(아이콘, 문구)을 정리한 Apple 공식 문서는 이번에 확인하지 않았습니다.
- HIG에는 "AI agent가 여러 단계 작업을 자율 수행"하는 경우를 직접 다룬 지침이 없습니다. "Consider consequences… irreversible" 항목이 가장 가깝습니다.
