/* =========================================================================
   목업 뷰어 — 피그마형 캔버스 (이동/확대, 레이어, Inspect, 토큰 역추적)
   각 목업 페이지는 <main class="board"> 안에 <section class="group"> 과
   <div class="frame" data-name data-prd> 만 작성하면 됨
   ========================================================================= */
(() => {
  // 페이지 목록 (상단 바 이동용)
  const PAGES = [
    { file: "index.html", title: "00 개요 · 화면 지도" },
    { file: "01-start.html", title: "01 시작 · 프로젝트 열기" },
    { file: "02-workspace.html", title: "02 워크스페이스 레이아웃" },
    { file: "03-explorer.html", title: "03 파일 탐색기" },
    { file: "04-editor.html", title: "04 에디터 · 뷰어 · diff" },
    { file: "05-chat.html", title: "05 채팅 대화" },
    { file: "06-approval.html", title: "06 권한 승인" },
    { file: "07-composer.html", title: "07 입력창 · 설정 바 · 스킬 · 첨부" },
    { file: "08-git.html", title: "08 Git · 커밋 · 푸시" },
    { file: "09-terminal.html", title: "09 통합 터미널" },
    { file: "10-sessions.html", title: "10 대화 목록" },
    { file: "11-usage.html", title: "11 사용량" },
    { file: "12-settings.html", title: "12 설정" },
    { file: "13-components.html", title: "13 컴포넌트 · 토큰 라이브러리" },
    { file: "14-agent.html", title: "14 에이전트 흐름 · 작업 목록 · 되감기" },
    { file: "15-typescript.html", title: "15 TypeScript 진단 · TS 서버 재시작" },
    { file: "16-pr.html", title: "16 PR 만들기 · 수정 (GitHub · Gitea)" },
    { file: "17-workspaces.html", title: "17 작업 공간 · 병렬 세션 (설계)" },
  ];

  // 타입 스케일 (DESIGN_SYSTEM 4.2)
  const TYPE_SCALE = [
    { token: "--font-large-title", size: 26, lh: 32 },
    { token: "--font-title-1", size: 20, lh: 26 },
    { token: "--font-title-2", size: 15, lh: 20 },
    { token: "--font-headline", size: 13, lh: 18, w: 600 },
    { token: "--font-body", size: 13, lh: 20 },
    { token: "--font-chat", size: 14, lh: 22 },
    { token: "--font-callout", size: 12, lh: 16 },
    { token: "--font-caption", size: 11, lh: 14 },
    { token: "--font-code", size: 12.5, lh: 19 },
    { token: "--font-terminal", size: 12.5, lh: 17 },
  ];

  const TOKEN_NAME_RE = /^--(accent|on-accent|gray|bg-|separator|text-|success|warning|danger|info|git-|diff-|syn-|ansi-|glass-|vibrancy|shadow-|scrim|space-|radius-|control-|focus-ring)/;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const h = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const store = {
    get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 불가 환경 무시 */ } },
  };

  // Claude 마크 (8방향 별)
  const CLAUDE_MARK = `<svg viewBox="-12 -12 24 24" fill="currentColor" aria-hidden="true">${[0, 45, 90, 135]
    .map((a) => `<rect x="-1.5" y="-11" width="3" height="22" rx="1.5" transform="rotate(${a})"/>`)
    .join("")}</svg>`;

  const board = $("main.board");
  if (!board) return;

  // ---------- 아이콘 · 마크 렌더 ----------
  const renderIcons = () => {
    $$("i.claude-mark").forEach((el) => {
      const svg = h(CLAUDE_MARK);
      svg.setAttribute("class", el.className);
      el.replaceWith(svg);
    });
    window.lucide?.createIcons({ attrs: { "stroke-width": 1.5 } });
  };

  // ---------- 보드 구조화 ----------
  const pageFile = location.pathname.split("/").pop() || "index.html";
  const pageInfo = PAGES.find((p) => p.file === pageFile) ?? { title: document.title };

  const buildBoard = () => {
    $$(".group", board).forEach((group, gi) => {
      const frames = $$(":scope > .frame", group);
      const wrap = h(`<div class="frames"></div>`);
      group.prepend(
        ...[
          h(`<div class="group-title">${esc(group.dataset.title ?? "")}</div>`),
          group.dataset.desc ? h(`<div class="group-desc">${group.dataset.desc}</div>`) : null,
        ].filter(Boolean),
      );
      frames.forEach((frame, fi) => {
        frame.id = frame.id || `f-${gi + 1}-${fi + 1}`;
        const fw = h(`<div class="frame-wrap"></div>`);
        const w = frame.offsetWidth || parseInt(frame.style.width, 10);
        const hgt = frame.offsetHeight || parseInt(frame.style.height, 10);
        const prd = frame.dataset.prd ? `<span class="fprd">${esc(frame.dataset.prd)}</span>` : "";
        const label = h(`<div class="frame-label"><b>${esc(frame.dataset.name ?? frame.id)}</b><span class="fsz">${w}×${hgt}</span>${prd}</div>`);
        label.addEventListener("click", () => { select(frame); zoomTo(frame); });
        const notes = $(":scope > .notes", frame);
        frame.before(fw);
        fw.append(label, frame);
        notes && (notes.classList.add("vw-notes"), notes.style.setProperty("--fw", `${Math.max(w, 360)}px`), fw.append(notes));
        wrap.append(fw);
      });
      group.append(wrap);
    });
  };

  // ---------- 뷰어 크롬 ----------
  const theme0 = store.get("vw-theme", "light");
  document.documentElement.dataset.theme = theme0;

  const shell = h(`
    <div class="vw">
      <div class="vw-top">
        <div class="vw-logo">${CLAUDE_MARK}<span>Claude ADE</span></div>
        <select class="vw-select" aria-label="페이지 이동">
          ${PAGES.map((p) => `<option value="${p.file}" ${p.file === pageFile ? "selected" : ""}>${esc(p.title)}</option>`).join("")}
        </select>
        <button class="vw-btn" data-act="left" title="레이어 패널 ([)">레이어</button>
        <div class="vw-title">${esc(pageInfo.title)}<small>DESIGN_SYSTEM.md v0.2</small></div>
        <div class="vw-seg" role="group" aria-label="테마">
          <button data-theme-btn="light">Light</button><button data-theme-btn="dark">Dark</button>
        </div>
        <button class="vw-btn on" data-act="notes" title="주석 표시 (N)">주석</button>
        <div class="vw-sep"></div>
        <button class="vw-btn" data-act="out" title="축소 (-)">−</button>
        <span class="vw-zoom">100%</span>
        <button class="vw-btn" data-act="in" title="확대 (+)">+</button>
        <button class="vw-btn" data-act="fit" title="전체 맞춤 (Shift+1)">맞춤</button>
        <button class="vw-btn" data-act="right" title="Inspect 패널 (])">Inspect</button>
      </div>
      <aside class="vw-left">
        <div class="vw-ph">레이어</div>
        <div class="vw-filter"><input type="search" placeholder="프레임 검색"></div>
        <div class="vw-layers"></div>
      </aside>
      <section class="vw-canvas"></section>
      <aside class="vw-right">
        <div class="vw-ph">Inspect</div>
        <div class="vw-inspect"></div>
      </aside>
    </div>`);
  document.body.append(shell);
  const canvas = $(".vw-canvas", shell);
  const inspect = $(".vw-inspect", shell);
  const layers = $(".vw-layers", shell);
  const zoomLabel = $(".vw-zoom", shell);
  canvas.append(board);

  renderIcons();
  buildBoard();

  // ---------- 이동 · 확대 ----------
  const view = { x: 0, y: 0, s: 1 };
  const overlays = { hover: null, sel: null };
  const state = { hoverEl: null, selEl: null };

  const apply = () => {
    board.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
    zoomLabel.textContent = `${Math.round(view.s * 100)}%`;
    updateOverlays();
  };

  const zoomAt = (factor, cx, cy) => {
    const s = clamp(view.s * factor, 0.05, 4);
    const k = s / view.s;
    view.x = cx - (cx - view.x) * k;
    view.y = cy - (cy - view.y) * k;
    view.s = s;
    apply();
  };

  const boardRect = (el) => {
    const r = el.getBoundingClientRect();
    const b = board.getBoundingClientRect();
    return { x: (r.left - b.left) / view.s, y: (r.top - b.top) / view.s, w: r.width / view.s, h: r.height / view.s };
  };

  const fitRect = (r, pad = 60) => {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    view.s = clamp(Math.min((cw - pad * 2) / r.w, (ch - pad * 2) / r.h), 0.05, 2);
    view.x = (cw - r.w * view.s) / 2 - r.x * view.s;
    view.y = (ch - r.h * view.s) / 2 - r.y * view.s;
    apply();
  };

  const fitAll = () => fitRect({ x: 0, y: 0, w: board.offsetWidth, h: board.offsetHeight }, 24);
  const zoomTo = (el) => {
    const target = el.closest(".frame-wrap") ?? el;
    fitRect(boardRect(target), 48);
    history.replaceState(null, "", `#@${(el.closest(".frame") ?? el).id}`);
  };

  // 앵커·포커스로 인한 브라우저 자동 스크롤 차단
  canvas.addEventListener("scroll", () => { canvas.scrollTop = 0; canvas.scrollLeft = 0; });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    (e.ctrlKey || e.metaKey)
      ? zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
      : ((view.x -= e.deltaX), (view.y -= e.deltaY), apply());
  }, { passive: false });

  // 스페이스 또는 빈 캔버스 드래그로 이동
  const drag = { on: false, sx: 0, sy: 0, vx: 0, vy: 0, moved: false };
  const isSpace = { v: false };
  canvas.addEventListener("mousedown", (e) => {
    const onBlank = !e.target.closest(".frame, .frame-label, .vw-notes");
    (isSpace.v || onBlank || e.button === 1) && (
      Object.assign(drag, { on: true, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false }),
      canvas.classList.add("panning"),
      e.preventDefault()
    );
  });
  window.addEventListener("mousemove", (e) => {
    drag.on && (
      (view.x = drag.vx + e.clientX - drag.sx),
      (view.y = drag.vy + e.clientY - drag.sy),
      (drag.moved = true),
      apply()
    );
  });
  window.addEventListener("mouseup", () => {
    drag.on && ((drag.on = false), canvas.classList.remove("panning"));
  });

  // ---------- 호버 · 선택 오버레이 ----------
  const makeOverlay = (cls) => {
    const el = h(`<div class="vw-ov ${cls}"></div>`);
    canvas.append(el);
    return el;
  };
  overlays.hover = makeOverlay("hover");
  overlays.sel = makeOverlay("sel");

  const place = (ov, el, withLabels) => {
    ov.style.display = el ? "block" : "none";
    if (!el) return;
    const r = el.getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    Object.assign(ov.style, { left: `${r.left - c.left}px`, top: `${r.top - c.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    ov.innerHTML = withLabels
      ? `<span class="vw-ov-name">${esc(nameOf(el))}</span><span class="vw-ov-size">${Math.round(el.offsetWidth)} × ${Math.round(el.offsetHeight)}</span>`
      : "";
  };
  const updateOverlays = () => {
    place(overlays.hover, state.hoverEl !== state.selEl ? state.hoverEl : null, false);
    place(overlays.sel, state.selEl, true);
  };

  const inspectable = (t) => t instanceof Element && t.closest(".frame") && !t.closest(".vw-notes") && !t.classList.contains("pin");

  canvas.addEventListener("mousemove", (e) => {
    const t = drag.on || isSpace.v ? null : e.target;
    state.hoverEl = t && inspectable(t) ? t : null;
    updateOverlays();
  });
  canvas.addEventListener("mouseleave", () => { state.hoverEl = null; updateOverlays(); });
  canvas.addEventListener("click", (e) => {
    if (drag.moved) return;
    const t = e.target;
    // 프레임 안 링크는 그대로 이동
    if (t.closest?.("a[href]")) return;
    inspectable(t) ? (e.preventDefault(), select(t)) : !t.closest(".frame-label, .vw-notes") && select(null);
  });
  canvas.addEventListener("dblclick", (e) => {
    const f = e.target.closest?.(".frame");
    f && zoomTo(f);
  });

  // ---------- 레이어 패널 ----------
  const buildLayers = (q = "") => {
    const ql = q.trim().toLowerCase();
    layers.innerHTML = $$(".group", board)
      .map((g) => {
        const items = $$(".frame", g)
          .filter((f) => !ql || (f.dataset.name ?? "").toLowerCase().includes(ql) || (f.dataset.prd ?? "").toLowerCase().includes(ql))
          .map((f) => `<div class="vw-layer" data-id="${f.id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/></svg><span class="nm">${esc(f.dataset.name ?? f.id)}</span><span class="sz">${f.offsetWidth}×${f.offsetHeight}</span></div>`)
          .join("");
        return items ? `<div class="vw-layer-group">${esc(g.dataset.title ?? "")}</div>${items}` : "";
      })
      .join("");
    $$(".vw-layer", layers).forEach((row) =>
      row.addEventListener("click", () => {
        const f = document.getElementById(row.dataset.id);
        select(f);
        zoomTo(f);
      }),
    );
    markLayer();
  };
  const markLayer = () => {
    const fid = state.selEl?.closest(".frame")?.id;
    $$(".vw-layer", layers).forEach((r) => r.classList.toggle("on", r.dataset.id === fid));
    $$(".frame-wrap", board).forEach((w) => w.classList.toggle("sel", !!fid && $(".frame", w)?.id === fid));
  };
  $(".vw-filter input", shell).addEventListener("input", (e) => buildLayers(e.target.value));

  // ---------- 토큰 역추적 ----------
  const tokenNames = (() => {
    const names = Array.from(document.styleSheets)
      .flatMap((s) => { try { return Array.from(s.cssRules); } catch { return []; } })
      .filter((r) => r.style)
      .flatMap((r) => Array.from(r.style).filter((p) => TOKEN_NAME_RE.test(p)));
    return [...new Set(names)];
  })();

  const tokenCache = new Map();
  const tokenMapFor = (ctx) => {
    const themeHost = ctx.closest("[data-theme]");
    const key = [
      themeHost?.dataset.theme,
      ctx.closest("[data-window-focus]")?.dataset.windowFocus,
      ctx.closest("[data-material]")?.dataset.material,
      ctx.closest("[data-contrast]")?.dataset.contrast,
    ].join("|");
    if (tokenCache.has(key)) return tokenCache.get(key);
    const probe = document.createElement("i");
    probe.style.display = "none";
    ctx.append(probe);
    const cs = getComputedStyle(ctx);
    const map = tokenNames.reduce((m, name) => {
      const raw = cs.getPropertyValue(name).trim();
      const norm = /^(#|rgb|hsl)/.test(raw)
        ? ((probe.style.color = raw), `c:${getComputedStyle(probe).color}`)
        : /\d+px .*(rgb|#)|inset/.test(raw)
          ? ((probe.style.boxShadow = raw), `s:${getComputedStyle(probe).boxShadow}`)
          : /^-?\d+(\.\d+)?px$/.test(raw)
            ? `l:${raw}`
            : null;
      return norm ? m.set(norm, [...(m.get(norm) ?? []), name]) : m;
    }, new Map());
    probe.remove();
    tokenCache.set(key, map);
    return map;
  };

  const findTok = (map, key, prefixFilter) =>
    (map.get(key) ?? []).filter((n) => !prefixFilter || prefixFilter.some((p) => n.startsWith(p)));

  const tokHtml = (names) => names.slice(0, 2).map((n) => `<span class="vw-tok">${n}</span>`).join(" ");

  // ---------- Inspect 패널 ----------
  const nameOf = (el) =>
    el.dataset?.spec ??
    (el.classList.contains("frame") ? `Frame · ${el.dataset.name ?? ""}` : `${el.tagName.toLowerCase()}${Array.from(el.classList).slice(0, 3).map((c) => `.${c}`).join("")}`);

  const hasOwnText = (el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());

  const isTransparent = (c) => c === "rgba(0, 0, 0, 0)" || c === "transparent";

  const sides = (cs, prop) => {
    const v = ["top", "right", "bottom", "left"].map((s) => cs.getPropertyValue(`${prop}-${s}`));
    return v.every((x) => x === v[0]) ? v[0] : v[0] === v[2] && v[1] === v[3] ? `${v[0]} ${v[1]}` : v.join(" ");
  };

  const spaceTok = (map, v) =>
    v.split(" ").map((p) => (p === "0px" ? "0" : findTok(map, `l:${p}`, ["--space-"])[0] ? `var(${findTok(map, `l:${p}`, ["--space-"])[0]})` : p)).join(" ");

  const inspectHtml = (el) => {
    const cs = getComputedStyle(el);
    const frame = el.closest(".frame");
    const map = tokenMapFor(el);
    const fr = frame.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const comp = el.closest("[data-component]")?.dataset.component;
    const note = el.closest("[data-note]")?.dataset.note;
    const crumbs = [];
    const walk = (n) => n && n !== frame.parentElement && (crumbs.unshift(n), walk(n.parentElement));
    walk(el);

    const color = cs.color;
    const bg = cs.backgroundColor;
    const radius = cs.borderTopLeftRadius;
    const shadow = cs.boxShadow;
    const pad = sides(cs, "padding");
    const gap = cs.gap && cs.gap !== "normal" ? cs.gap : null;
    const fs = parseFloat(cs.fontSize);
    const lh = parseFloat(cs.lineHeight);
    const type = TYPE_SCALE.find((t) => t.size === fs && (Number.isNaN(lh) || t.lh === lh));
    const textual = hasOwnText(el);
    const colTok = findTok(map, `c:${color}`, ["--text-", "--accent", "--on-accent", "--success", "--warning", "--danger", "--info", "--git-", "--syn-", "--ansi-", "--gray"]);
    const bgTok = findTok(map, `c:${bg}`);
    const radTok = findTok(map, `l:${radius}`, ["--radius-"]);
    const shTok = shadow !== "none" ? findTok(map, `s:${shadow}`) : [];
    const hTok = findTok(map, `l:${cs.height}`, ["--control-", "--titlebar", "--statusbar", "--tabs"]);

    const cssLines = [
      `/* ${nameOf(el)} */`,
      `width: ${Math.round(el.offsetWidth)}px;`,
      `height: ${hTok[0] ? `var(${hTok[0]})` : `${Math.round(el.offsetHeight)}px`};`,
      pad !== "0px" ? `padding: ${spaceTok(map, pad)};` : null,
      gap ? `gap: ${spaceTok(map, gap)};` : null,
      radius !== "0px" ? `border-radius: ${radTok[0] ? `var(${radTok[0]})` : radius};` : null,
      !isTransparent(bg) ? `background: ${bgTok[0] ? `var(${bgTok[0]})` : bg};` : null,
      textual ? `color: ${colTok[0] ? `var(${colTok[0]})` : color};` : null,
      textual ? `font: ${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight} var(${/Mono|Menlo|monospace/.test(cs.fontFamily) ? "--font-mono" : "--font-ui"});` : null,
      shadow !== "none" ? `box-shadow: ${shTok[0] ? `var(${shTok[0]})` : shadow};` : null,
    ].filter(Boolean).join("\n");

    const kv = (k, v) => `<span class="k">${k}</span><span class="v">${v}</span>`;
    const sw = (c) => `<span class="vw-sw" style="background:${c}"></span>`;

    return `
      <div class="vw-sec">
        ${comp ? `<div style="margin-bottom:6px"><span class="vw-comp">❖ ${esc(comp)}</span></div>` : ""}
        <div class="vw-name">${esc(nameOf(el))}</div>
        <div class="vw-crumbs">${crumbs.map((c, i) => `<span data-crumb="${i}">${esc(c === frame ? "Frame" : c.dataset.spec ?? (c.classList[0] ?? c.tagName.toLowerCase()))}</span>`).join(" › ")}</div>
      </div>
      ${note ? `<div class="vw-sec"><h4>디자인 노트</h4><div class="vw-note">${esc(note)}</div></div>` : ""}
      <div class="vw-sec"><h4>레이아웃</h4><div class="vw-kv">
        ${kv("W × H", `${Math.round(el.offsetWidth)} × ${Math.round(el.offsetHeight)}${hTok[0] ? `<br>${tokHtml(hTok)}` : ""}`)}
        ${kv("X, Y", `${Math.round((r.left - fr.left) / view.s)}, ${Math.round((r.top - fr.top) / view.s)} <span style="color:var(--vw-dim)">(프레임 기준)</span>`)}
        ${cs.display.includes("flex") || cs.display.includes("grid") ? kv("display", `${cs.display}${cs.display.includes("flex") ? ` · ${cs.flexDirection}` : ""}`) : ""}
        ${pad !== "0px" ? kv("padding", `${pad}<br><span class="vw-tok">${spaceTok(map, pad)}</span>`) : ""}
        ${gap ? kv("gap", `${gap} ${tokHtml(findTok(map, `l:${gap.split(" ")[0]}`, ["--space-"]))}`) : ""}
      </div></div>
      ${textual || el.children.length === 0 ? `<div class="vw-sec"><h4>타이포그래피</h4><div class="vw-kv">
        ${kv("font", `${cs.fontFamily.split(",")[0].replace(/"/g, "")}`)}
        ${kv("size / lh", `${cs.fontSize} / ${cs.lineHeight}`)}
        ${kv("weight", cs.fontWeight)}
        ${kv("스케일", type ? `<span class="vw-tok">${type.token}</span>` : `<span style="color:var(--vw-dim)">스케일 외 (컴포넌트 전용)</span>`)}
        ${kv("color", `${sw(color)}${color}<br>${tokHtml(colTok)}`)}
      </div></div>` : ""}
      <div class="vw-sec"><h4>채우기 · 모양</h4><div class="vw-kv">
        ${kv("background", isTransparent(bg) ? "없음" : `${sw(bg)}${bg}<br>${tokHtml(bgTok)}`)}
        ${kv("radius", radius === "0px" ? "0" : `${radius} ${tokHtml(radTok)}`)}
        ${shadow !== "none" ? kv("shadow", shTok.length ? tokHtml(shTok) : `<span style="font-size:10px">${esc(shadow)}</span>`) : ""}
        ${cs.backdropFilter && cs.backdropFilter !== "none" ? kv("material", `${esc(cs.backdropFilter)}`) : ""}
      </div></div>
      <div class="vw-sec"><h4>CSS (토큰 치환)</h4><textarea class="vw-code" readonly>${esc(cssLines)}</textarea></div>`;
  };

  const frameHtml = (frame) => `
    <div class="vw-sec"><div class="vw-name">${esc(frame.dataset.name ?? frame.id)}</div>
      <div class="vw-kv" style="margin-top:8px">
        <span class="k">크기</span><span class="v">${frame.offsetWidth} × ${frame.offsetHeight}</span>
        ${frame.dataset.prd ? `<span class="k">PRD</span><span class="v">${esc(frame.dataset.prd)}</span>` : ""}
        <span class="k">테마</span><span class="v">${frame.dataset.theme ?? "뷰어 설정 따름"}</span>
        <span class="k">링크</span><span class="v">#@${frame.id}</span>
      </div></div>
    <div class="vw-empty">프레임 안의 요소를 클릭하면 크기·색·토큰을 확인할 수 있습니다.</div>`;

  const helpHtml = () => `
    <div class="vw-empty">요소를 클릭하면 크기, 간격, 색, 토큰 이름과 CSS가 표시됩니다.</div>
    <div class="vw-sec vw-help"><h4>조작</h4>
      <div><span>이동</span><span>스크롤 / 빈 곳 드래그 / <kbd>Space</kbd>+드래그</span></div>
      <div><span>확대·축소</span><span><kbd>⌘</kbd>+스크롤 / 핀치 / <kbd>+</kbd> <kbd>−</kbd></span></div>
      <div><span>전체 맞춤</span><span><kbd>⇧</kbd><kbd>1</kbd></span></div>
      <div><span>선택 맞춤</span><span><kbd>⇧</kbd><kbd>2</kbd></span></div>
      <div><span>100%</span><span><kbd>⇧</kbd><kbd>0</kbd></span></div>
      <div><span>부모 선택</span><span><kbd>⇧</kbd><kbd>Enter</kbd></span></div>
      <div><span>테마 전환</span><span><kbd>T</kbd></span></div>
      <div><span>주석 표시</span><span><kbd>N</kbd></span></div>
      <div><span>패널 토글</span><span><kbd>[</kbd> <kbd>]</kbd></span></div>
      <div><span>프레임 확대</span><span>더블클릭 / 제목 클릭</span></div>
    </div>`;

  const select = (el) => {
    state.selEl = el;
    inspect.innerHTML = !el ? helpHtml() : el.classList.contains("frame") ? frameHtml(el) : inspectHtml(el);
    $$("[data-crumb]", inspect).forEach((c) =>
      c.addEventListener("click", () => {
        const frame = el.closest(".frame");
        const chain = [];
        const walk = (n) => n && n !== frame.parentElement && (chain.unshift(n), walk(n.parentElement));
        walk(el);
        select(chain[Number(c.dataset.crumb)]);
      }),
    );
    updateOverlays();
    markLayer();
  };

  // ---------- 상단 바 동작 ----------
  const setTheme = (t) => {
    document.documentElement.dataset.theme = t;
    store.set("vw-theme", t);
    $$("[data-theme-btn]", shell).forEach((b) => b.classList.toggle("on", b.dataset.themeBtn === t));
    state.selEl && select(state.selEl);
  };
  $$("[data-theme-btn]", shell).forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeBtn)));
  $(".vw-select", shell).addEventListener("change", (e) => { location.href = e.target.value; });

  const actions = {
    in: () => zoomAt(1.25, canvas.clientWidth / 2, canvas.clientHeight / 2),
    out: () => zoomAt(0.8, canvas.clientWidth / 2, canvas.clientHeight / 2),
    fit: fitAll,
    notes: () => { shell.classList.toggle("hide-notes"); $("[data-act=notes]", shell).classList.toggle("on"); },
    left: () => { shell.classList.toggle("no-left"); setTimeout(updateOverlays, 0); },
    right: () => { shell.classList.toggle("no-right"); setTimeout(updateOverlays, 0); },
  };
  $$("[data-act]", shell).forEach((b) => b.addEventListener("click", () => actions[b.dataset.act]()));

  const keymap = {
    "!": fitAll,
    "@": () => state.selEl && zoomTo(state.selEl),
    ")": () => zoomAt(1 / view.s, canvas.clientWidth / 2, canvas.clientHeight / 2),
    "+": actions.in, "=": actions.in, "-": actions.out,
    t: () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
    n: actions.notes, "[": actions.left, "]": actions.right,
    Escape: () => select(null),
  };
  window.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select")) return;
    e.code === "Space" && ((isSpace.v = true), canvas.classList.add("space"), e.preventDefault());
    e.shiftKey && e.key === "Enter" && state.selEl && !state.selEl.classList.contains("frame") && select(state.selEl.parentElement);
    const k = e.shiftKey && e.code === "Digit1" ? "!" : e.shiftKey && e.code === "Digit2" ? "@" : e.shiftKey && e.code === "Digit0" ? ")" : e.key;
    !e.metaKey && !e.ctrlKey && keymap[k] && (keymap[k](), e.preventDefault());
  });
  window.addEventListener("keyup", (e) => { e.code === "Space" && ((isSpace.v = false), canvas.classList.remove("space")); });
  window.addEventListener("resize", updateOverlays);

  // ---------- 시작 ----------
  setTheme(theme0);
  buildLayers();
  select(null);
  canvas.append(h(`<div class="vw-hint">스크롤 이동 · <kbd>⌘</kbd>+스크롤 확대 · 요소 클릭 Inspect · <kbd>T</kbd> 테마</div>`));
  setTimeout(() => $(".vw-hint", canvas)?.remove(), 5000);

  // 숨은 탭에서는 rAF가 멈추므로 setTimeout 사용
  const initView = () => {
    const target = location.hash && document.getElementById(location.hash.replace(/^#@?/, ""));
    target ? (select(target), zoomTo(target)) : fitAll();
  };
  // 폰트 로딩 후 한 번만 초기 배치 (사용자가 먼저 조작하면 건너뜀)
  const touched = { v: false };
  ["wheel", "mousedown", "keydown"].forEach((t) => window.addEventListener(t, () => { touched.v = true; }, { once: true, capture: true }));
  const initOnce = (() => { const done = { v: false }; return () => { !done.v && !touched.v && ((done.v = true), initView()); }; })();
  (document.fonts?.ready ?? Promise.resolve()).then(() => setTimeout(initOnce, 0));

  // 검수·자동화용 API: vw.focus("f-1-1", 2, 280, 40) → 프레임 기준 (dx, dy) 지점을 배율 s로 좌상단에 표시
  window.vw = {
    focus: (id, s = 1, dx = 0, dy = 0) => {
      touched.v = true;
      const f = document.getElementById(id);
      const r = boardRect(f);
      view.s = s; view.x = -(r.x + dx) * s; view.y = -(r.y + dy) * s;
      apply();
      return f.dataset.name;
    },
    fit: fitAll,
  };
})();
