/* =========================================================================
   공통 파셜 — 여러 목업이 공유하는 앱 영역을 <x-*> 태그로 삽입
   실제 구현 시 React 컴포넌트 경계와 1:1 대응
     <x-titlebar>   → TitleBar.tsx
     <x-activitybar>→ ActivityBar.tsx
     <x-explorer>   → ExplorerPanel.tsx
     <x-editor>     → EditorArea.tsx (탭 + Monaco)
     <x-terminal>   → BottomPanel.tsx (터미널 · 문제 · 작업 탭)
     <x-chat>       → ChatPanel.tsx (헤더 + 메시지 + 입력)
     <x-composer>   → Composer.tsx + ConfigBar.tsx
     <x-statusbar>  → StatusBar.tsx
   ========================================================================= */
(() => {
  const attr = (el, k, d) => el.getAttribute(k) ?? d;
  const ic = (name, cls = "") => `<i data-lucide="${name}" class="${cls}"></i>`;

  // ---------- 타이틀 바 ----------
  const titlebar = (el) => {
    const protectedBranch = el.hasAttribute("protected");
    const on = (k) => (attr(el, `hide-${k}`, null) === null ? "on" : "");
    return `
    <div class="titlebar" data-component="TitleBar" data-note="L1 · 44px (--bar-lg) · 구분선 없음. 패널 토글은 하나의 유리 캡슐 그룹 (7.5)">
      <div class="traffic"><i></i><i></i><i></i></div>
      <div class="tb-project" data-spec="프로젝트 전환 메뉴">${ic("folder", "i14")}${attr(el, "project", "my-app")}${ic("chevron-down", "i12")}</div>
      <div class="tb-branch ${protectedBranch ? "protected" : ""}" data-spec="브랜치 캡슐 (GT-01, GT-14)">${ic(protectedBranch ? "lock" : "git-branch", "i12")}${attr(el, "branch", "feat/login-form")}<span class="num">↑${attr(el, "ahead", "2")} ↓${attr(el, "behind", "0")}</span></div>
      <div class="tb-center"><div class="tb-search" data-spec="명령 팔레트 트리거">${ic("search", "i12")}파일, 명령, 대화 검색<span class="kbd">⌘K</span></div></div>
      <div class="tb-group" data-spec="패널 토글 캡슐 그룹" data-note="켜진 패널은 채워진 배경. 사이드 ⌘B · 하단 ⌃\` · 검토 ⌘J">
        <div class="icon-btn ${on("side")}" title="사이드 패널 ⌘B" aria-label="사이드 패널">${ic("panel-left")}</div>
        <div class="icon-btn ${on("bottom")}" title="하단 패널 ⌃\`" aria-label="하단 패널">${ic("panel-bottom")}</div>
        <div class="icon-btn ${on("review")}" title="검토 패널 ⌘J" aria-label="검토 패널">${ic("panel-right")}</div>
      </div>
    </div>`;
  };

  // ---------- 액티비티 바 ----------
  const activitybar = (el) => {
    const active = attr(el, "active", "explorer");
    const git = attr(el, "git", "4");
    const items = [
      ["explorer", "files", "탐색기 ⌘⇧E", ""],
      ["git", "git-branch", "Git ⌘⇧G", git && git !== "0" ? `<span class="count-badge">${git}</span>` : ""],
      ["sessions", "messages-square", "대화 목록 ⌘⇧H", ""],
      ["usage", "gauge", "사용량", ""],
    ];
    return `
      <nav class="activitybar" data-component="ActivityBar" data-note="44px · 아이콘 20px · 선택 시 accent 아이콘 + accent-subtle 배경 36×36 · 구분선 없음">
        ${items.map(([k, i, t, b]) => `<div class="ab-item ${k === active ? "active" : ""}" title="${t}" aria-label="${t}">${ic(i)}${b}</div>`).join("")}
        <div class="ab-spacer"></div>
        <div class="ab-item ${active === "settings" ? "active" : ""}" title="설정 ⌘," aria-label="설정">${ic("settings")}</div>
      </nav>`;
  };

  // ---------- 탐색기 트리 ----------
  const row = (d, name, o = {}) => `
    <div class="tree-row ${o.cls ?? ""}" style="--d:${d}" ${o.spec ? `data-spec="${o.spec}"` : ""}>
      ${o.dir ? ic("chevron-right", "chev") : `<span class="chev-space"></span>`}
      ${ic(o.icon ?? (o.dir ? (o.open ? "folder-open" : "folder") : "file"), `ico ${o.dir ? "folder" : ""}`)}
      <span class="name">${name}</span>
      ${o.touched ? `<span class="touched" title="이번 대화에서 Claude가 수정"></span>` : ""}
      ${o.badge ? `<span class="gbadge ${o.badge.toLowerCase()}">${o.badge}</span>` : ""}
    </div>`;

  const defaultTree = () => [
    row(0, "public", { dir: true }),
    row(0, "src", { dir: true, open: true, cls: "open" }),
    row(1, "api", { dir: true, open: true, cls: "open" }),
    row(2, "auth.mts", { icon: "file-code", cls: "a", badge: "A", touched: true }),
    row(1, "components", { dir: true, open: true, cls: "open" }),
    row(2, "Button.tsx", { icon: "file-code" }),
    row(2, "LoginForm.tsx", { icon: "file-code", cls: "m selected focused", badge: "M", touched: true, spec: "트리 행 / 선택 · 포커스" }),
    row(2, "Modal.tsx", { icon: "file-code" }),
    row(1, "hooks", { dir: true, open: true, cls: "open" }),
    row(2, "useAuth.mts", { icon: "file-code", cls: "u", badge: "U", touched: true }),
    row(1, "types", { dir: true }),
    row(1, "App.tsx", { icon: "file-code", cls: "m", badge: "M" }),
    row(1, "main.tsx", { icon: "file-code" }),
    row(0, "node_modules", { dir: true, cls: "ignored", spec: "트리 행 / 무시됨 (FM-02)" }),
    row(0, "dist", { dir: true, cls: "ignored" }),
    row(0, ".gitignore", { icon: "file" }),
    row(0, "package.json", { icon: "file-json" }),
    row(0, "README.md", { icon: "file-text" }),
    row(0, "tsconfig.json", { icon: "file-json" }),
  ].join("");

  const explorer = (el) => `
    <aside class="sidepanel" data-component="ExplorerPanel" data-note="L0 Window Glass (vibrancy: sidebar) · 기본 240px (180~480)">
      <div class="sp-header"><span class="t-section">탐색기</span>
        <div class="icon-btn" title="새 파일" aria-label="새 파일">${ic("file-plus", "i14")}</div>
        <div class="icon-btn" title="새 폴더" aria-label="새 폴더">${ic("folder-plus", "i14")}</div>
        <div class="icon-btn" title="모두 접기" aria-label="모두 접기">${ic("chevrons-down-up", "i14")}</div>
      </div>
      <div class="sp-section-head">${ic("chevron-down", "chev")}<span class="t-section">${attr(el, "project", "my-app")}</span></div>
      <div class="sp-scroll"><div class="tree focused" data-component="FileTree">${el.innerHTML.trim() || defaultTree()}</div></div>
    </aside>`;

  // ---------- 에디터 ----------
  const L = (n, src, cls = "") => `<div class="line ${cls}"><span class="ln">${n}</span><span class="src">${src}</span></div>`;
  const loginFormCode = () => [
    L(1, `<span class="k">import</span> { useState } <span class="k">from</span> <span class="s">"react"</span>;`),
    L(2, `<span class="k">import</span> { Button } <span class="k">from</span> <span class="s">"./Button"</span>;`),
    L(3, `<span class="k">import</span> { useAuth } <span class="k">from</span> <span class="s">"../hooks/useAuth.mjs"</span>;`),
    L(4, ``),
    L(5, `<span class="cm">// 로그인 폼 Props</span>`),
    L(6, `<span class="k">type</span> <span class="ty">LoginFormProps</span> = {`),
    L(7, `  onSuccess: (userId: <span class="ty">string</span>) => <span class="ty">void</span>;`),
    L(8, `};`),
    L(9, ``),
    L(10, `<span class="cm">// 아이디·비밀번호 로그인 폼</span>`),
    L(11, `<span class="k">export const</span> <span class="f">LoginForm</span>: <span class="ty">React.FC</span>&lt;<span class="ty">LoginFormProps</span>&gt; = ({ onSuccess }) => {`),
    L(12, `  <span class="k">const</span> [id, setId] = <span class="f">useState</span>&lt;<span class="ty">string</span>&gt;(<span class="s">""</span>);`, "cur g-mod g-claude"),
    L(13, `  <span class="k">const</span> [password, setPassword] = <span class="f">useState</span>&lt;<span class="ty">string</span>&gt;(<span class="s">""</span>);`, "g-mod g-claude"),
    L(14, `  <span class="k">const</span> { login, isLoading, error } = <span class="f">useAuth</span>();`, "g-add g-claude"),
    L(15, ``),
    L(16, `  <span class="cm">// 제출 시 로그인 후 콜백 호출</span>`),
    L(17, `  <span class="k">const</span> <span class="f">handleSubmit</span> = <span class="k">async</span> (e: <span class="ty">React.FormEvent</span>) => {`),
    L(18, `    e.<span class="f">preventDefault</span>();`),
    L(19, `    <span class="k">const</span> user = <span class="k">await</span> <span class="f">login</span>({ id, password });`),
    L(20, `    user && <span class="f">onSuccess</span>(user.id);`),
    L(21, `  };`),
    L(22, ``),
    L(23, `  <span class="k">return</span> (`),
    L(24, `    &lt;<span class="tg">form</span> className=<span class="s">"login-form"</span> onSubmit={handleSubmit}&gt;`),
    L(25, `      &lt;<span class="tg">input</span> value={id} onChange={(e) => <span class="f">setId</span>(e.target.value)} /&gt;`),
    L(26, `      &lt;<span class="tg">input</span> type=<span class="s">"password"</span> value={password} /&gt;`),
    L(27, `      {error && &lt;<span class="tg">p</span> role=<span class="s">"alert"</span>&gt;{error.message}&lt;/<span class="tg">p</span>&gt;}`, "g-add g-claude"),
    L(28, `      &lt;<span class="ty">Button</span> type=<span class="s">"submit"</span> loading={isLoading}&gt;로그인&lt;/<span class="ty">Button</span>&gt;`),
    L(29, `    &lt;/<span class="tg">form</span>&gt;`),
    L(30, `  );`),
    L(31, `};`),
  ].join("");

  const editorTabs = () => `
    <div class="tabs" data-component="EditorTabs" data-note="검토 패널 윗부분 · 32px (--bar-md) · 캡슐 탭 24px, 탭 사이 구분선 없음 · 탭 최소 96 / 최대 220px">
      <div class="tab" data-spec="탭 / 기본">${ic("file-code", "ico")}<span class="tab-name">App.tsx</span><span class="close">${ic("x", "i12")}</span></div>
      <div class="tab active" data-spec="탭 / 활성">${ic("file-code", "ico")}<span class="tab-name">LoginForm.tsx</span><span class="close">${ic("x", "i12")}</span></div>
      <div class="tab" data-spec="탭 / 저장 안 됨 (ED-02)">${ic("file-code", "ico")}<span class="tab-name">auth.mts</span><span class="dirty-dot"></span></div>
      <div class="tabs-actions"><div class="icon-btn" title="diff 보기" aria-label="diff 보기">${ic("git-compare", "i14")}</div><div class="icon-btn" title="분할" aria-label="분할">${ic("columns-2", "i14")}</div><div class="icon-btn" title="더 보기" aria-label="더 보기">${ic("ellipsis", "i14")}</div></div>
    </div>`;

  const editor = (el) => {
    const custom = el.innerHTML.trim();
    return `
      ${el.hasAttribute("no-tabs") ? "" : editorTabs()}
      <div class="editor" data-component="MonacoEditor" data-note="L2 Content · 떠 있는 검토 패널(--radius-pane) · 거터: 추가/수정 3px 막대 + 이번 턴 Claude 변경 점 (11.27)">
        ${custom || `<div class="breadcrumb">src ${ic("chevron-right")} components ${ic("chevron-right")} LoginForm.tsx ${ic("chevron-right")} <span class="c-primary">LoginForm</span></div>
        <div class="code">${loginFormCode()}</div><div class="minimap"></div>`}
      </div>`;
  };

  // ---------- 하단 패널 (터미널 · 문제 · 작업) ----------
  const terminal = (el) => {
    const active = attr(el, "active", "terminal");
    const errs = attr(el, "problems", "0");
    const jobs = attr(el, "jobs", "1");
    const tab = (k, label, icon, extra = "") => `<div class="term-tab ${active === k ? "active" : ""}">${ic(icon, "i12")}${label}${extra}</div>`;
    return `
    <section class="terminal" data-component="BottomPanel" data-note="검토 패널 아래 떠 있는 패널 · 탭 바 32px · 터미널(xterm.js) / 문제(TS 진단) / 작업(백그라운드)">
      <div class="term-tabs">
        ${tab("terminal", "터미널", "square-terminal")}
        ${tab("problems", "문제", "circle-dot", ` <span class="count-badge ${errs === "0" ? "muted" : "danger"}">${errs}</span>`)}
        ${tab("jobs", "작업", "server", ` <span class="count-badge muted">${jobs}</span>`)}
        <span class="pane-tabs-sep"></span>
        ${active === "terminal" ? `<div class="term-tab">${ic("square-terminal", "i12")}zsh</div><div class="term-tab">npm run dev</div><div class="icon-btn" title="새 터미널" aria-label="새 터미널">${ic("plus", "i14")}</div>` : ""}
        <div class="spacer"></div>
        <div class="icon-btn" title="최대화" aria-label="최대화">${ic("chevron-up", "i14")}</div>
        <div class="icon-btn" title="닫기 ⌃\`" aria-label="하단 패널 닫기">${ic("x", "i14")}</div>
      </div>
      <div class="term-body">${el.innerHTML.trim() || `<span class="prompt">jay@mac</span> <span class="path">~/project/my-app</span> <span class="dim">(feat/login-form)</span> $ npm run typecheck

<span class="dim">&gt; my-app@0.1.0 typecheck</span>
<span class="dim">&gt; tsc --noEmit</span>

<span class="green">✓</span> 타입 오류 없음 <span class="dim">(1.84s)</span>
<span class="prompt">jay@mac</span> <span class="path">~/project/my-app</span> <span class="dim">(feat/login-form)</span> $ <span class="term-cursor"></span>`}</div>
    </section>`;
  };

  // ---------- 입력창 + 설정 바 ----------
  const composer = (el) => {
    const running = el.getAttribute("state") === "running";
    return `
      <div class="composer-wrap ${el.hasAttribute("static") ? "static" : ""}" data-component="Composer">
        ${running ? `<div class="progress-line" data-spec="진행 상태 줄 (6.3)" data-note="현재 도구 + 대상 + 경과 시간. Thinking Pulse는 여기서만 반복">
          <span class="pulse"><i></i><i></i><i></i></span><span>Bash 실행 중</span><span class="mono c-tertiary">npm run typecheck</span><span class="elapsed">00:14</span></div>` : ""}
        <div class="composer ${el.hasAttribute("focus") ? "is-focus" : ""} ${attr(el, "mode-input", "")}" data-note="떠 있는 L3 캡슐 · --radius-composer 20 · 패널 바닥에서 12px · 1줄 44px부터 자동 확장, 최대 창 높이 40%">
          ${el.innerHTML.trim() || `<div class="field"><span class="ph">메시지를 입력하세요. <span class="mono">/</span> 스킬, <span class="mono">@</span> 파일</span></div>`}
          <div class="composer-actions">
            <div class="icon-btn md" title="파일 첨부" aria-label="파일 첨부">${ic("paperclip")}</div>
            <div class="icon-btn md" title="스킬 (/)" aria-label="스킬">${ic("slash")}</div>
            <div class="icon-btn md" title="파일 멘션 (@)" aria-label="파일 멘션">${ic("at-sign")}</div>
            <div class="spacer"></div>
            ${running ? `<span class="queue">Esc 로 중단</span><button class="send-btn stop" title="중단 (Esc)" data-spec="중단 버튼 (CH-05)"><span class="sq"></span></button>`
              : `<button class="send-btn ${el.hasAttribute("empty") || !el.innerHTML.trim() ? "is-disabled" : ""}" title="전송 ⏎" data-spec="전송 버튼">${ic("arrow-up")}</button>`}
          </div>
        </div>
        <div class="configbar" data-component="ConfigBar" data-note="한 번의 클릭으로 모델·effort·thinking·권한 모드 전환 (G4)">
          <span class="cfg" data-spec="모델 선택 (CF-01)">${ic("cpu")}${attr(el, "model", "Opus 5.5")}${ic("chevron-down")}</span>
          <span class="cfg" data-spec="effort (CF-02)">${ic("signal")}${attr(el, "effort", "high")}${ic("chevron-down")}</span>
          <span class="cfg" data-spec="thinking 토글 (CF-03)">${ic("brain")}Thinking${ic("lock")}</span>
          <span class="cfg-sep"></span>
          <span class="cfg ${attr(el, "mode-class", "")}" data-spec="권한 모드 (CF-04)">${ic(attr(el, "mode-icon", "shield"))}${attr(el, "mode", "기본 모드")}${ic("chevron-down")}</span>
          <span class="spacer"></span>
          <span class="cfg" data-spec="컨텍스트 사용률 (US-03)"><span class="ctx-gauge" style="--p:0.18"></span>ctx 18%</span>
        </div>
      </div>`;
  };

  // ---------- 기본 대화 ----------
  const defaultMessages = (running) => `
    <div class="msg-user" data-spec="사용자 메시지" data-note="말풍선 금지 · --bg-surface-sunken 블록 · --radius-lg">
      <div class="attach-row"><span class="chip"><span class="thumb"></span><span class="cname">login-design.png</span></span></div>
      디자인 시안대로 로그인 폼 컴포넌트 만들어줘. 에러 메시지도 보여주고.
    </div>
    <div class="msg-claude" data-component="AssistantTurn">
      <div class="claude-head"><i class="claude-mark"></i><span class="model">Opus 5.5 · high</span></div>
      <div class="thinking" data-component="ThinkingBlock"><div class="thinking-head">${ic("chevron-right", "chev")}${ic("brain", "i14")}8초 동안 생각함</div></div>
      <div class="md"><p>시안을 확인했습니다. 기존 <code>Button</code> 컴포넌트와 인증 훅 구조를 먼저 살펴보겠습니다.</p></div>
      <div class="tool-line" data-spec="R0 조회 묶음" data-note="Read/Grep 3개 이상 연속 → 한 줄로 묶음 (P3)">${ic("file-search")}파일 4개 읽음 · <span class="mono">Button.tsx, App.tsx, …</span>${ic("chevron-right", "i12")}</div>
      <div class="tool r1" data-component="ToolCard" data-spec="도구 카드 / R1 Write">
        <div class="tool-head">${ic("file-plus", "i14")}<span class="tname">Write</span><span class="target">src/components/LoginForm.tsx</span><span class="stat"><span class="c-success">+31</span> <span class="c-danger">−0</span></span>${ic("chevron-down", "chev")}</div>
      </div>
      <div class="hook-line" data-component="HookLine" data-spec="hook 결과 줄 (CH-15)">${ic("webhook")}PostToolUse · <span class="mono">format.sh</span><span class="c-success">${ic("circle-check")}</span>0.3초</div>
      <div class="tool r2" data-component="ToolCard" data-spec="도구 카드 / R2 Bash">
        <div class="tool-head">${ic("square-terminal", "i14")}<span class="tname">Bash</span><span class="target">npm run typecheck</span>${running ? `<span class="spinner"></span>` : `<span class="c-success">${ic("check", "i14")}</span>`}${ic("chevron-right", "chev")}</div>
      </div>
      ${running ? `<div class="md"><p>타입 검사를 실행하고 있습니다<span class="stream-caret"></span></p></div>` : `<div class="md"><p><code class="path">src/components/LoginForm.tsx</code>를 만들었습니다.</p>
        <ul><li>아이디·비밀번호 입력과 제출 처리</li><li><code>useAuth</code>의 <code>error</code>를 <code>role="alert"</code>로 표시</li><li>타입 검사 통과</li></ul></div>
      <div class="turn-summary" data-component="TurnChangeSummary" data-spec="턴 변경 요약 (CH-12)" data-note="턴 종료 시 진행 상태 줄이 이 카드로 펼쳐짐 (8.4). 행 클릭 → 검토 패널 diff">
        <div class="turn-head">${ic("git-compare", "i14")}<span class="ttl">이 턴에서 파일 3개 변경</span><span class="stat"><span class="c-success">+42</span> <span class="c-danger">−8</span></span><span class="spacer"></span><span class="t-caption c-tertiary">체크포인트 14:02</span></div>
        <div class="turn-files">
          <div class="turn-file">${ic("file-code", "i14")}<span class="fname">LoginForm.tsx</span><span class="fpath">src/components</span><span class="stat c-success">+31</span><span class="gbadge a">A</span></div>
          <div class="turn-file">${ic("file-code", "i14")}<span class="fname">useAuth.mts</span><span class="fpath">src/hooks</span><span class="stat"><span class="c-success">+9</span> <span class="c-danger">−6</span></span><span class="gbadge m">M</span></div>
          <div class="turn-file">${ic("file-code", "i14")}<span class="fname">App.tsx</span><span class="fpath">src</span><span class="stat"><span class="c-success">+2</span> <span class="c-danger">−2</span></span><span class="gbadge m">M</span></div>
        </div>
        <div class="turn-actions"><button class="btn sm secondary">${ic("git-compare", "i12")}모두 검토</button><button class="btn sm plain">${ic("plus", "i12")}모두 stage</button><span class="spacer"></span><button class="btn sm destructive-plain">${ic("history", "i12")}이 턴 되돌리기</button></div>
      </div>`}
    </div>`;

  const chat = (el) => {
    const running = el.getAttribute("state") === "running";
    const composerEl = el.querySelector("x-composer");
    const customMsgs = el.querySelector("template.messages");
    const fallback = document.createElement("x-composer");
    running && fallback.setAttribute("state", "running");
    const composerHtml = composer(composerEl ?? fallback);
    const todo = attr(el, "todo", running ? "running" : "done");
    const todoHtml = todo === "none" ? "" : `
        <div class="todo-strip" data-component="TodoList" data-spec="작업 목록 / 접힘 (CH-11)" data-note="대화 헤더 아래 고정 · 스크롤해도 남음 · 클릭하면 펼침">
          <div class="todo-head">${ic("list-todo", "i14")}<b>작업 ${running ? "3/5" : "5/5"}</b><span class="t-now">${running ? "· 타입 검사 실행 중" : "· 모두 완료"}</span><span class="meter ${running ? "accent" : ""}" style="--p:${running ? 0.6 : 1}"><i></i></span>${ic("chevron-down", "i12 c-tertiary")}</div>
        </div>`;
    return `
      <section class="chat ${running ? "running" : ""}" data-component="ChatPanel" data-note="가운데 떠 있는 패널 · 남는 너비 전부 (최소 420px) · 본문 최대 760px 가운데 정렬 · 작업 중 Claude Glow">
        <div class="chat-header">
          <span class="title">${attr(el, "title", "로그인 폼 컴포넌트 구현")}</span>
          ${el.getAttribute("bypass") !== null ? `<span class="pill solid-danger">${ic("shield-off", "i12")}전체 허용 모드</span>` : ""}
          <span class="pill" data-spec="MCP 상태 캡슐 (CH-17)">${ic("plug", "i12")}MCP 2</span>
          <div class="tb-group" data-spec="대화 헤더 캡슐 그룹">
            <div class="icon-btn" title="대화 목록 ⌘⇧H" aria-label="대화 목록">${ic("messages-square", "i14")}</div>
            <div class="icon-btn" title="새 대화 ⌘N" aria-label="새 대화">${ic("message-square-plus", "i14")}</div>
          </div>
        </div>${todoHtml}
        <div class="messages ${el.hasAttribute("bottom") ? "bottom" : ""}">${customMsgs ? customMsgs.innerHTML : defaultMessages(running)}</div>
        ${composerHtml}
      </section>`;
  };

  // ---------- TS 상태 항목 (11.25) ----------
  const tsItem = (el) => {
    const st = attr(el, "ts", "ok");
    const errs = attr(el, "ts-errors", "0");
    const body = {
      ok: `${ic("braces")}TS 5.6${errs === "0" ? "" : ` <span class="c-danger">${ic("octagon-alert")}${errs}</span>`}`,
      busy: `<span class="spinner" style="width:10px;height:10px"></span>TS 분석 중`,
      restart: `${ic("refresh-cw", "spin")}TS 재시작 중`,
      stale: `${ic("braces")}TS 5.6 <span class="c-warning">${ic("triangle-alert")}오래됨</span>`,
    }[st];
    return `<span class="sb-item ${st === "stale" ? "warning" : ""}" data-spec="TS 상태 (TS-03)" data-note="클릭 → 메뉴: 문제 패널 열기 / TS 서버 재시작 / 로그 보기">${body}</span>`;
  };

  // ---------- 상태 바 ----------
  const statusbar = (el) => {
    const st = attr(el, "state", "normal");
    const five = Number(attr(el, "five", "42"));
    const week = Number(attr(el, "week", "23"));
    const lvl = (p) => (p >= 95 ? "danger" : p >= 80 ? "warning" : "");
    const fiveItem = st === "unknown"
      ? `<span class="sb-item" data-spec="5시간 한도 / 값 없음" data-note="값을 받지 못하면 추정하지 않음 (P5). 툴팁에 마지막 수신값">5h <span class="dot"></span>여유 있음</span>`
      : st === "limit"
        ? `<span class="sb-item danger" data-spec="5시간 한도 / 도달">${ic("octagon-alert")}5h 한도 도달 · ${attr(el, "reset", "14:30")} 재개</span>`
        : `<span class="sb-item ${lvl(five)}" data-spec="5시간 한도 (US-01)">${lvl(five) ? ic("triangle-alert") : ""}5h <span class="meter ${lvl(five)}" style="--p:${five / 100}"><i></i></span>${five}% · ${attr(el, "reset", "14:30")} 초기화</span>`;
    return `
      <footer class="statusbar ${st === "limit" ? "limit" : ""}" data-component="StatusBar" data-note="L1 · 24px · tabular-nums · 임계값 80% warning / 95% danger">
        ${fiveItem}
        <span class="sb-sep"></span>
        <span class="sb-item ${lvl(week)}" data-spec="주간 한도">주간 <span class="meter ${lvl(week)}" style="--p:${week / 100}"><i></i></span>${week}%</span>
        <span class="sb-sep"></span>
        <span class="sb-item">ctx ${attr(el, "ctx", "18")}%</span>
        <span class="sb-sep"></span>
        ${tsItem(el)}
        <span class="sb-item" data-spec="백그라운드 작업 (CH-14)">${ic("server")}작업 ${attr(el, "jobs", "1")}</span>
        <span class="sb-item">$${attr(el, "cost", "0.42")}</span>
        <span class="sb-spacer"></span>
        <span class="sb-item">${ic("git-branch")}feat/login-form</span>
        <span class="sb-item">UTF-8 · LF · TypeScript React</span>
        <span class="sb-item" data-spec="CLI 상태 (ST-01)"><span class="dot ${attr(el, "cli", "success")}"></span>Claude Code 2.1.278</span>
      </footer>`;
  };

  const render = { "x-titlebar": titlebar, "x-activitybar": activitybar, "x-explorer": explorer, "x-editor": editor, "x-terminal": terminal, "x-composer": composer, "x-chat": chat, "x-statusbar": statusbar };

  // 파셜 치환 (중첩 파셜은 부모가 직접 처리하므로 바깥부터)
  const replaceAll = () => {
    const nodes = Array.from(document.querySelectorAll(Object.keys(render).join(","))).filter((n) => !n.parentElement.closest(Object.keys(render).join(",")));
    nodes.forEach((n) => {
      const t = document.createElement("template");
      t.innerHTML = render[n.tagName.toLowerCase()](n);
      n.replaceWith(t.content);
    });
  };
  replaceAll();
})();
