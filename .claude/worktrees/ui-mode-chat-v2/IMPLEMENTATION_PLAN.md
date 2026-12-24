# Claude ADE 구현 계획서

> **에이전트 작업자용:** 이 문서는 마일스톤 단위 **마스터 계획**입니다. 마일스톤을 시작할 때 `superpowers:writing-plans`로 해당 마일스톤의 **세부 계획**(`docs/plans/Mx-*.md`, 단계별 테스트 코드 포함)을 먼저 만들고, `superpowers:subagent-driven-development` 또는 `superpowers:executing-plans`로 실행합니다. 체크박스(`- [ ]`)로 진행을 추적합니다.

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.2 (2026-09-23 검수 반영: 코드 검증, E2E 빌드 모드, 설정 쓰기 경합, 신뢰 강제, 제한 시간 규칙, 일정·의존 관계 수정) |
| 작성일 | 2026-09-23 |
| 기준 문서 | [PRD.md](PRD.md) v0.2 · [ELECTRON_ARCHITECTURE.md](ELECTRON_ARCHITECTURE.md) v0.2 · [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) v0.2 · [mockups/](mockups/README.md) · [SETUP_PROGRESS.md](SETUP_PROGRESS.md) |
| 상태 | 검토 요청 |

**Goal:** PRD v0.2의 P0 요구사항 전부를 갖춘 MVP(시나리오 A·B·C·D·E 수행 가능)를 macOS arm64 앱으로 패키징합니다.

**Architecture:** Main은 창·네이티브·설정만 맡고, 무거운 작업은 Agent·Workspace·PTY 세 개의 `utilityProcess` Host가 맡습니다. Renderer는 Host와 `MessagePort`로 직접 통신하며, 모든 채널은 `src/shared/ipc/*.contract.mts`의 zod 계약에서 파생합니다. 기능은 **세로 조각(vertical slice)** 단위로 Host 명령 → 계약 → Renderer 상태 → UI → E2E까지 한 번에 완성합니다.

**Tech Stack:** Electron 44 · electron-vite 5 · Vite 7 · React 19 · TypeScript 7(검사)/6(도구) · Tailwind CSS 4 (토큰 전용) · Base UI · Zustand · TanStack Query · zod 4 · Monaco(코어)+Shiki · xterm.js 6 + node-pty · `@parcel/watcher` · `@anthropic-ai/claude-agent-sdk` 0.3.280 · Vitest 5 · Playwright `_electron` · Storybook 10

**Spec:** [PRD.md](PRD.md)(무엇을), [ELECTRON_ARCHITECTURE.md](ELECTRON_ARCHITECTURE.md)(어떤 구조로), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) + [mockups/](mockups/README.md)(어떻게 보이게). 이 계획은 세 문서를 근거로 삼으므로 실행자는 해당 절을 함께 읽습니다.

---

## 목차

0. [계획 수립 방법](#0-계획-수립-방법)
1. [현재 상태 (기준선)](#1-현재-상태-기준선)
2. [Global Constraints](#2-global-constraints)
3. [Review Focus](#3-review-focus)
4. [마일스톤 개요와 일정](#4-마일스톤-개요와-일정)
5. [공통 완료 기준 (Definition of Done)](#5-공통-완료-기준-definition-of-done)
6. [M0. 기술 검증 (스파이크)](#6-m0-기술-검증-스파이크)
7. [M1. 기반 + 골격](#7-m1-기반--골격)
8. [M2. 채팅 핵심](#8-m2-채팅-핵심)
9. [M3. 대화 관리 · 첨부 · 스킬 · 백그라운드 작업](#9-m3-대화-관리--첨부--스킬--백그라운드-작업)
10. [M4. Git · PR · 체크포인트](#10-m4-git--pr--체크포인트)
11. [M4.5 TypeScript 진단](#11-m45-typescript-진단)
12. [M5. 사용량 · 설정 · 마감](#12-m5-사용량--설정--마감)
13. [M6. P1 백로그](#13-m6-p1-백로그)
14. [요구사항 추적표](#14-요구사항-추적표)
15. [리스크 대응 계획](#15-리스크-대응-계획)
16. [문서 불일치와 선행 결정](#16-문서-불일치와-선행-결정)
17. [참고 자료](#17-참고-자료)

---

## 0. 계획 수립 방법

개발 계획 작성법을 조사하고, 이 프로젝트 조건(1인 개발 + AI 코딩 에이전트, 설계 문서 완비, 불확실성이 큰 외부 SDK 의존)에 맞는 것만 골랐습니다.

| 원칙 | 내용 | 이 계획에 적용한 방식 |
| --- | --- | --- |
| **스펙 → 계획 → 태스크 분리** (Spec-Driven Development) | "무엇·왜"(spec) → 기술 설계(plan) → 작은 코딩 단계(tasks)로 나누고, 에이전트는 태스크만 받아 실행 | PRD(무엇) · ARCH(구조) · DS(모양)는 이미 있으므로 이 문서는 **태스크 계층**만 담당. 각 태스크는 근거 절(예: ARCH 5.2)을 명시 |
| **위험 먼저, 시간 제한 스파이크** | 막히는 질문 하나에 답하는 짧은 실험. 산출물은 지식(증거, 권고, 결정 기록) | M0에 스파이크 13개. 각각 질문·합격 기준·불합격 시 대체안을 미리 적고, 결과는 ADR로 남김 |
| **워킹 스켈레톤 / 트레이서 불릿** | 모든 계층을 관통하는 가장 얇은 끝-끝 경로를 먼저 만들고, 버리지 않는 코드로 유지 | 이미 환경 구성 단계에서 Renderer ↔ Main ↔ Host 3개 `host.ping` 골격이 있음. 이후 기능은 이 골격 위에 **세로 조각**으로 추가 (Host 명령 → 계약 → 스토어 → UI → E2E를 한 태스크 묶음에서 완성) |
| **롤링 웨이브 계획** | 곧 시작할 일만 상세히, 먼 일은 개략적으로 두고 진행하며 구체화 | M0·M1 앞부분은 단계·코드까지 이 문서에 기록. M2 이후는 태스크 명세(파일·인터페이스·테스트 포인트)까지만 적고, 마일스톤 시작 시 세부 계획 파일을 따로 작성 |
| **결정 기록 (ADR)** | 제목·상태·맥락·결정·결과의 짧은 문서로 설계 결정을 남김 | 스파이크 불합격, 문서 불일치 해소, 설계 변경마다 `docs/adr/` 작성 |
| **테스트 피라미드 + TDD** | 빠른 단위 테스트를 가장 많이, 느린 E2E는 핵심 흐름에만. 실패 테스트 먼저 | 순수 함수(리듀서·파서·어댑터·가드)를 먼저 테스트. E2E는 마일스톤 출구 시나리오에만 Playwright `_electron` 사용 |
| **완료 기준 (Definition of Done)과 출구 기준** | "끝났다"의 공통 정의를 두고, 마일스톤마다 사용자 시나리오로 검증 | 5장에 태스크·마일스톤 DoD, 각 마일스톤에 PRD 시나리오 기반 출구 기준 |
| **추적성** | 요구사항 → 태스크 연결로 누락을 기계적으로 점검 | 14장 추적표에서 PRD P0 전 항목을 태스크 ID에 연결 |
| **버퍼와 범위 조정 규칙** | 불확실성을 일정에 명시적으로 반영 | 끝에 1주 버퍼, 20% 초과 시 범위 재조정 규칙 (4장) |

**AI 에이전트가 실행하는 계획의 추가 규칙** (superpowers `writing-plans` 기준)

- 태스크는 **스스로 테스트 사이클을 가진 가장 작은 단위**입니다. 실행자는 자기 태스크만 보므로 `Interfaces`(소비·생산하는 정확한 이름과 타입)를 적습니다.
- "적절히 처리", "나중에 구현" 같은 표현을 쓰지 않습니다. 테스트 포인트는 입력과 기대 결과로 적습니다.
- 프로젝트 전역 제약은 2장에 한 번만 적고, 모든 태스크가 암묵적으로 따릅니다.
- 스펙이 말하지 않지만 사용자를 가장 먼저 괴롭힐 조건 5개를 3장(Review Focus)에 모으고, 그 테스트를 담당 태스크에 넣습니다.

---

## 1. 현재 상태 (기준선)

[SETUP_PROGRESS.md](SETUP_PROGRESS.md)의 환경 구성 12단계가 끝났습니다. 기능 코드는 아직 없습니다.

| 영역 | 있는 것 | 없는 것 |
| --- | --- | --- |
| 빌드·품질 | electron-vite 빌드, TS 7/6 typecheck, ESLint(7.5·8.8·9.2 규칙), Stylelint, Prettier, Vitest(3파일 13건 + 추가 테스트) | **git 저장소**, `verify` 통합 스크립트, Playwright, Storybook |
| Main | 보안 창, `app://` 프로토콜, CSP, 권한 거부, 단일 인스턴스, shell-env, Host 감독자(fork·재시작·PID 정리·포트 중개), `streams.connect` | 설정 저장소(`store.mts`), 메뉴·단축키, 외관 상태 전달, 파일 대화상자 |
| Host | RPC 서버(zod 검증), 3개 Host의 `host.ping` | 모든 도메인 명령 |
| Renderer | 토큰 파이프라인(`tokens.css`·`theme.css`·`a11y.css`), `cn`, Host 클라이언트, Host 상태 표시 | UI 프리미티브, 레이아웃, 모든 기능 화면 |
| 패키징 | electron-builder, fuses, entitlements, `pack:local` | 앱 아이콘, Developer ID 서명·공증, x64 빌드 |

**이월된 알려진 한계** (SETUP_PROGRESS 로그)

| # | 내용 | 처리 태스크 |
| --- | --- | --- |
| K1 | `streams.connect` 실패 시 `waitForPort`의 message 리스너가 남음. 요청 타임아웃·재연결 없음 | M1-02 |
| K2 | 이 기기에서 FSEvents 디렉터리 감시가 `EMFILE`로 조용히 실패 | M1-05 |
| K3 | 앱 아이콘 없음, `author` 없음 | M5-05 | **패키징 마감** — 앱 아이콘, `author`, **서명 없는 arm64 `.dmg`** (D10: Developer ID 서명·공증·x64 없음), M0-S7 결과로 SDK 바이너리 제외 여부(K5), 가짜 Agent Host 미포함 확인 | `electron-builder.yml`, `resources/` | `.dmg` 설치 후 실행(Gatekeeper는 우클릭 → 열기), fuses 읽기 | NFR |
| K4 | x64 패키징은 x64 선택 의존성 설치가 필요 | M5-05 |
| K5 | SDK 번들 `claude` 바이너리가 앱 크기 207MB 차지 | M0-S7 결과에 따라 M5-05 |

---

## 2. Global Constraints

모든 태스크의 요구사항에 암묵적으로 포함됩니다. 값은 원문 그대로 옮겼습니다.

| 분류 | 제약 | 출처 |
| --- | --- | --- |
| 버전 | Electron `44.4.x`, electron-vite `5.0.x`, Vite `7.x` (**8.x 금지**), React `19.3.x`, Tailwind `4.3.x`, Agent SDK `0.3.280` **정확 고정** | ARCH 2.1, A1 |
| 버전 | 메이저 업그레이드는 ELECTRON_ARCHITECTURE 2.1을 먼저 갱신 | ARCH 2.1 |
| 플랫폼 | macOS 13 이상, Apple Silicon·Intel | PRD 8 |
| 언어 | `.tsx`(React 컴포넌트), `.mts`(그 외). `.ts` **금지**. 상대 import는 확장자까지 표기 | ARCH 7.1, 7.4 |
| 코드 | 화살표 함수만, `for`/`while` 금지, `enum` 금지, `any` 금지, 불변 업데이트, 주석은 한국어 | ARCH 7.5, CLAUDE.md |
| 코드 | ID는 브랜드 타입(`SessionId`, `TurnId`, `ToolUseId`, `RequestId`, `ProjectPath`), 판별 유니온은 `assertNever`로 완전성 검사 | ARCH 7.5 |
| 경계 | 프로세스 경계에서 예외를 던지지 않고 `IpcResult`로 반환. 입력 방향만 zod 검증 | ARCH 5.2 |
| 경계 | Agent SDK import는 `src/hosts/agent/` 안에서만 | ARCH 7.6 |
| 경계 | `src/shared`는 DOM·Node API 금지 | ARCH 6 |
| 보안 | `contextIsolation`·`sandbox` 켬, `nodeIntegration` 끔, CSP 4.2, 외부 URL은 `https:`만 기본 브라우저로 | ARCH 4 |
| 보안 | 파일 작업은 `realpath`가 (열린 프로젝트 루트 ∪ 앱 데이터 폴더) 안이어야 함 | ARCH 4.4 |
| 인증 | `ANTHROPIC_API_KEY` 주입 금지·Host 환경에서 제거, `--bare` 금지, 앱은 Claude·GitHub·Gitea 토큰을 다루지 않음 | ARCH 4.6, PRD PR-06 |
| UI | 토큰 클래스만 사용. 대괄호 임의 값·`dark:`·`backdrop-`·`shadow-` 금지. hex·px 직접 사용 금지 | ARCH 8.8, DS 15.5 |
| UI | `features/`는 `@base-ui/react`·`lucide-react` 직접 import 금지 (`components/ui`와 `Icon`만) | ARCH 9.2, 9.5 |
| UI | 한 개념 = 한 아이콘, 크기는 12·16·20만 | DS 9.1, ARCH 9.5 |
| UI | 모든 `components/ui`는 6가지 상태를 라이트·다크로 Storybook에 등록 | ARCH 9.2, DS 11.0 |
| 상태 | 쿼리 무효화는 스트림 이벤트로만. **폴링 금지** (파일 감시 자체의 폴링 대체는 예외, M1-05) | ARCH 10.2 |
| 성능 | 첫 화면 3초 이내, 첫 토큰 추가 지연 300ms 이내, 1만 파일 트리 첫 화면 1초 이내, 파일 변경 반영 1초 이내, 메시지 1,000개 이상 스크롤 유지 | PRD 8, 5.2 |
| Git | force push 제공 안 함. push 거부 시 원인과 권장 조치 안내 | PRD 5.5 |
| 문구 | 버튼 라벨은 동사로 시작, 오류 문구는 원인 + 다음 행동 | DS 13 |
| 배포 | 자동 업데이트 없음, 개인 도구로 배포하지 않음 | PRD R1, ARCH 14.2 |
| 커밋 | `[타입] 한국어 제목` (`feat`·`fix`·`refactor`·`docs`·`test`·`chore`) | CLAUDE.md |

---

## 3. Review Focus

스펙이 암시하지만 개별 태스크 테스트가 놓치기 쉬운 입력·장애 조건입니다. 사용자에게 먼저 닥칠 가능성이 높은 순서입니다. 각 줄의 테스트는 담당 태스크에 포함되어 있습니다.

| # | 조건 | 기대 동작 | 테스트 위치 |
| --- | --- | --- | --- |
| RF1 | **파일 감시가 조용히 멈춤** (이 기기에서 실제로 FSEvents `EMFILE` 발생, K2) | 감시 실패를 감지해 폴링으로 전환하고 상태 바에 "파일 감시: 폴링" 표시. Claude가 만든 파일이 1초(폴링 시 2초) 안에 트리에 나타남 | M1-05 |
| RF2 | **Host 크래시 중의 대기 요청과 승인 카드** | 대기 중인 요청은 `HOST_UNAVAILABLE`로 끝나고(무한 대기 없음), 승인 카드는 "중단됨"으로 바뀌며, 같은 `sessionId`로 이어가기 버튼 제공 | M1-02, M2-05 |
| RF3 | **경로 가드 경계값**: `..foo`처럼 `..`로 시작하는 정상 파일명, 바깥을 가리키는 심볼릭 링크, 아직 없는 새 파일 경로 | 첫째와 셋째는 허용, 둘째는 `PATH_OUTSIDE_WORKSPACE` | M1-03 |
| RF4 | **한글·공백·따옴표·개행이 들어간 파일명**의 Git 상태·diff·stage | 이스케이프 없이 원래 이름으로 표시되고 stage·discard가 해당 파일에만 적용 (`-z`, `core.quotepath=false`) | M1-06, M4-01 |
| RF5 | **응답 중 대화 전환·새 대화·앱 종료** | 진행 중 턴을 `interrupt()`하고, 승인 대기 Promise를 거부로 정리하며, 입력 큐의 미전송 메시지는 입력창 초안으로 되돌림. 고아 `claude` 프로세스 없음 | M2-04 |

---

## 4. 마일스톤 개요와 일정

PRD 9장의 마일스톤을 그대로 쓰고, 두 가지를 조정했습니다.

1. **M1에 공통 기반을 추가** (0.5주): E2E 하네스, Storybook, 설정 저장소, 단축키, Host 클라이언트 견고화. 모든 이후 마일스톤이 쓰므로 먼저 만듭니다.
2. **v0.2에 추가된 P0 요구사항(CH-11~14, GT-13·14, LY-*, PR-*)을 배치**: PRD 9장 표에 명시되지 않은 항목을 의존 관계에 맞춰 넣었습니다 (14장 추적표).

| 단계 | 기간 | 날짜 (예상) | 범위 | 출구 기준 (Exit) |
| --- | --- | --- | --- | --- |
| **M0** 기술 검증 | 1주 | 09-28 ~ 10-02 | 스파이크 13개, SDK 메시지 녹화 | `docs/spikes/M0-results.md` + ADR. 불합격 항목의 대체 설계 확정 |
| **M1** 기반 + 골격 | 1.5주 | 10-05 ~ 10-14 (10-09 한글날 휴일 포함, 실작업 6.5일) | E2E·Storybook·설정·단축키, 레이아웃, 프로젝트 열기·신뢰, 파일 트리, Monaco 뷰어·편집, 터미널 | E2E: 프로젝트 열기 → 파일 열기·저장 → 터미널 명령 실행 |
| **M2** 채팅 핵심 | 2주 | 10-15 ~ 10-28 | 스트리밍 채팅, 도구 카드, 승인, 중단, 설정 바, 작업 목록, 사전 점검 | 시나리오 A 1~4단계 (가짜 Agent Host E2E + 실제 계정 수동 1회) |
| **M3** 대화·첨부·스킬 | 1주 | 10-29 ~ 11-04 | 새 대화, 대화 목록·이어가기, 첨부, 스킬 팔레트, 백그라운드 작업 | 시나리오 B |
| **M4** Git·PR | 2주 | 11-05 ~ 11-18 | Git 패널, diff, 커밋·푸시, 커밋 메시지 생성, 거터, 턴 요약, 되감기, 보호 브랜치, PR | 시나리오 A 5~6단계, 시나리오 E |
| **M4.5** TS 진단 | 0.5주 | 11-19 ~ 11-20 | 진단 서버 2종, 문제 패널, TS 상태, 재시작 | 시나리오 D |
| **M5** 사용량·마감 | 1주 | 11-23 ~ 11-27 | 사용량 표시·경고, 설정 화면, 성능 측정, 서명·공증 | 시나리오 C, 성능 목표 충족, 서명된 `.dmg` |
| 버퍼 | 1주 | 11-30 ~ 12-04 | 미끄러진 작업, 버그 | **MVP 릴리스** |
| **M6** 개선 | 이후 | — | P1 백로그 (13장) | — |

합계 10주 (PRD 추정 8.5주 + 기반 0.5주 + 버퍼 1주). 버퍼는 마일스톤마다 나눠 두지 않고 끝에 모아 둡니다. 마일스톤이 기간을 20% 넘기면 다음 마일스톤 시작 전에 범위를 재조정합니다 (P0를 P1로 내리는 것은 사용자 승인 필요).

### 4.1 의존 관계와 임계 경로

```mermaid
flowchart LR
  M0[M0 스파이크] --> M2
  M0 --> M4_8[M4-08 되감기]
  M0 --> M45[M4.5 TS]
  M1a[M1 기반<br/>01~04] --> M1b[M1 골격<br/>05~12]
  M1b --> M2[M2 채팅]
  M1b --> M4[M4 Git]
  M2 --> M3[M3 대화·첨부·스킬]
  M2 --> M4
  M3 --> M4_10[M4-10 PR]
  M1b --> M45
  M2 --> M5[M5 사용량·마감]
  M45 --> M5
  M4 --> M5
```

- **임계 경로**: M0 → M1 → M2 → M4 → M5. M2의 Agent Host(M2-02~06)가 가장 큰 불확실성입니다.
- **M4.5는 임계 경로 밖입니다.** 필요한 것은 M1의 에디터·파일 감시와 M0-S10뿐이고 Git·채팅에 의존하지 않습니다. 일정표상 M4 뒤에 두었지만, M2가 SDK 문제로 막히면 M4.5를 앞당겨 대기 시간을 채웁니다 (M4.5의 "문제 → Claude에게 고치게 하기"(TS-07)만 채팅이 필요하며 P1입니다).
- M1의 기반 태스크(01~04)는 M0과 겹쳐 진행해도 됩니다 (의존 없음). 한 사람이 진행하므로 M0 대기 시간(실제 계정 호출 결과 확인 등)에 끼워 넣습니다.
- M4의 Git 명령(M4-01~05)은 M2 없이도 진행할 수 있습니다. M2가 막히면 M4 앞부분을 먼저 당깁니다.

### 4.2 태스크 표기

- 태스크 ID: `M<마일스톤>-<번호>` (예: `M2-05`). 커밋 본문과 세부 계획에서 이 ID를 씁니다.
- 각 태스크는 **독립적으로 테스트 가능한 결과물**로 끝납니다. 설정·스캐폴딩·문서는 그것이 필요한 태스크에 포함합니다.
- **Files / Interfaces / 테스트 / 완료 조건**을 적습니다. 세부 계획에서는 이를 단계(실패 테스트 작성 → 실패 확인 → 구현 → 통과 확인 → 커밋)로 풀어 씁니다.
- M0과 M1-01~05는 바로 실행할 수 있도록 단계와 코드를 이 문서에 적었습니다.

---

## 5. 공통 완료 기준 (Definition of Done)

### 5.1 태스크 완료 기준

- [ ] 실패하는 테스트를 먼저 작성했고, 구현 후 통과한다 (순수 함수·리듀서·파서·어댑터는 Vitest 필수)
- [ ] `npm run verify` 통과 (M1-01에서 추가: typecheck + lint + lint:css + format:check + test + build)
- [ ] UI 태스크: 목업 프레임과 대조했고(`data-component` 이름 = 컴포넌트 파일 이름) 라이트·다크에서 확인 (Storybook은 D11로 제거)
- [ ] IPC를 추가했다면: 계약 파일에 zod 스키마, 실패 경로가 `IpcErrorCode`로 표현되고 UI 문구가 원인 + 다음 행동
- [ ] `[타입] 한국어 제목` 커밋 1개 이상 (태스크 ID를 본문에)

### 5.2 마일스톤 완료 기준

- [ ] 출구 기준의 시나리오를 Playwright E2E로 자동화 (Claude 호출은 가짜 Agent Host)
- [ ] 실제 구독 계정으로 같은 시나리오를 수동 1회 수행하고 결과를 `docs/plans/Mx-*.md` 끝에 기록
- [ ] [DESIGN_SYSTEM 16장 QA 체크리스트](DESIGN_SYSTEM.md#16-디자인-qa-체크리스트)를 새 화면 전부에 적용 (라이트·다크·고대비·투명도 줄이기, 키보드 전용, 1024px, 창 비활성)
- [ ] `pack:local` 빌드가 실행되고 Host 3개가 응답
- [ ] 발견한 문서 불일치를 16장에 추가하고, 해당 문서를 갱신

### 5.3 테스트 전략

| 계층 | 도구 | 대상 | 비중 |
| --- | --- | --- | --- |
| 단위 | Vitest (node) | 리듀서, SDK 어댑터, Git 파서, 위험도, 경로 가드, 이벤트 병합, 진단 판정, 스키마 | 가장 많음 |
| 통합 | Vitest (node) | Host 핸들러를 임시 디렉터리·임시 git 저장소에 대해 실행, RPC 서버↔클라이언트를 `MessageChannel`로 연결 | 중간 |
| 컴포넌트 | Storybook 10 (+ interaction test) | `components/ui`, 주요 `features` 컴포넌트의 상태 | 중간 |
| E2E | Playwright `_electron.launch` (`build:e2e` 산출물, 패키징 전) | 마일스톤 출구 시나리오. `ADE_FAKE_AGENT=1`이면 Agent Host가 녹화된 이벤트를 재생 | 적음 |
| 수동 | 실제 구독 계정 | 마일스톤마다 1회, 실제 `claude` 연동 | 마일스톤당 1회 |

- 실제 Claude 호출은 CI·자동 테스트에서 하지 않습니다 (구독 한도 소모, 비결정성). M0-S12에서 녹화한 SDK 메시지로 어댑터를 테스트하고, 가짜 Agent Host가 같은 녹화를 재생합니다.

---

## 6. M0. 기술 검증 (스파이크)

**목표**: PRD R1~R4, ARCH O8~O10과 설계가 기대는 SDK 동작을 실제 구독 계정으로 확인하고, 이후 테스트에 쓸 SDK 메시지를 녹화합니다.

**방식**: 각 스파이크는 **질문 · 방법 · 합격 기준 · 불합격 시 대체안**을 가집니다. 스파이크 코드는 버리는 코드이므로 `spikes/`에 두고 앱 빌드·린트 대상에서 제외합니다. 결과는 `docs/spikes/M0-results.md`에, 설계를 바꾸는 결정은 `docs/adr/NNNN-제목.md`(맥락·결정·결과)에 남깁니다.

### M0-00: 스파이크 작업 공간

**Files:**
- Create: `spikes/README.md`, `spikes/lib/record.mts`, `docs/spikes/M0-results.md`, `docs/adr/0000-template.md`
- Modify: `eslint.config.mts` (`globalIgnores`에 `spikes/**` 추가), `.prettierignore`, `package.json` (`tsx` devDependency)

- [ ] **Step 1**: 녹화 도우미 작성 — SDK 메시지를 받은 그대로 JSONL로 저장

```typescript
// spikes/lib/record.mts
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

// SDK 메시지를 받은 순서대로 JSONL에 기록
export const createRecorder = (file: string) => {
  const ready = mkdir(dirname(file), { recursive: true });
  return async (message: unknown): Promise<void> => {
    await ready;
    await appendFile(file, `${JSON.stringify({ at: Date.now(), message })}\n`);
  };
};
```

- [ ] **Step 2**: `spikes/`를 린트·포맷에서 제외하고 `npm run lint` 통과 확인
- [ ] **Step 3**: 커밋 `[chore] M0 스파이크 작업 공간 추가`

### M0 스파이크 목록

모든 스파이크는 `npx tsx spikes/<이름>.mts`로 실행합니다 (M0-00에서 `tsx`를 devDependency로 설치). 이 기기의 시스템 Node는 **22.14**라 `.mts`를 바로 실행하지 못하고, 앱의 Host는 Electron 내장 Node 24.21에서 돕니다. 따라서 S1의 지연 측정은 **M2-04 완료 후 앱 안에서 한 번 더** 측정해 기준으로 삼습니다. `pathToClaudeCodeExecutable`은 `which claude` 결과(현재 `~/.local/bin/claude`, 2.1.278), `env`에서 `ANTHROPIC_API_KEY`를 제거합니다.

| ID | 질문 | 방법 | 합격 기준 | 불합격 시 대체안 |
| --- | --- | --- | --- | --- |
| **S1** | 구독 로그인으로 SDK `query()`가 동작하는가 (R1 기술 측면) | 사용자 설치 `claude`로 "hello" 1턴. 첫 `text_delta`까지 시간을 `claude -p --output-format stream-json` 직접 실행과 5회씩 비교 | 인증 오류 없음, 평균 추가 지연 ≤ 300ms | CLI 직접 실행 어댑터 설계 (ADR) |
| **S2** | `rate_limit_event`의 실제 형태와 빈도 (R2) | 긴 대화 3턴, 모든 메시지 녹화 | 이벤트 형태를 fixture로 확보. `utilization` 유무 기록 | 5.7 다중 출처 전략 유지, 값 없음 UI 확정 |
| **S3** | 이미지 첨부 (UP-02) | 스트리밍 입력에 base64 png 블록 포함 | 모델이 이미지 내용을 설명 | 파일 경로 참조 방식으로 전환 |
| **S4** | thinking 옵션 (R4, CF-03) | 모델 5종 × `thinking` 켬/끔 × effort 5단계 조합의 `system/init`·응답 기록 | 모델별 지원 매트릭스 표 작성 | 표 그대로 `shared/domain/models.mts`에 반영 |
| **S5** | `canUseTool` 왕복과 중단 (PM-01~04) | Edit 요청 → 콜백에서 3초 대기 후 허용 / 거부(사유) / 대기 중 `interrupt()` | 거부 사유가 다음 응답에 반영, 중단 시 `AbortSignal` 발생 | ADR: 승인 타임아웃 정책 |
| **S6** | 파일 체크포인트로 되감기 (O8, CH-13) | `enableFileCheckpointing` 켜고 3턴 편집 후 2번째 사용자 메시지로 되감기. 코드: `Query.rewindFiles(userMessageId)`, 대화: `resume` + `resumeSessionAt`, 둘 다: 두 방식 조합 (SDK 0.3.280 타입에서 세 API 존재 확인) | 세 방식 모두 가능 | Workspace Host 스냅샷 방식 (ARCH O8 제안) |
| **S7** | SDK 번들 바이너리의 키체인 접근 (O9) | `pathToClaudeCodeExecutable` 없이 실행 | 확인 창 없이 인증 | 대체 경로 제거 → `asarUnpack`에서 제외, 앱 크기 −207MB (K5) |
| **S8** | 커밋 메시지 일회성 호출 (O10, CM-02) | `maxTurns: 1` + `outputFormat: json_schema(title, body)` + 도구 비활성 + `persistSession: false` | 유효한 JSON 반환, 세션 파일 미생성 | `maxTurns` 최소값 확인 후 상향 |
| **S9** | 백그라운드 작업 관찰 (CH-14) | "`sleep 30 && echo done`을 백그라운드로 실행해줘" → 관련 SDK 메시지 녹화 | 시작·출력·종료를 메시지로 식별 가능 | 도구 카드 기반 표시만 제공 + ADR |
| **S10** | TS 7 `tsc --lsp --stdio` 진단 (TS-01) | 오류 있는 임시 프로젝트에 LSP `initialize` → `didOpen` | push 또는 pull 방식으로 진단 수신 | tsserver 어댑터만 우선 구현 |
| **S11** | 이용 약관 (R1 정책 측면) | 최신 Anthropic 소비자 약관·Agent SDK 안내 확인 | 개인 PC·본인 계정 사용이 허용 범위 | 사용자와 방향 재논의 (API 키 전환) |
| **S12** | 어댑터 테스트용 녹화 | S1~S9 녹화 중 대표 흐름을 선별: 텍스트, thinking, Read/Edit/Bash 도구, 승인, 서브에이전트, TodoWrite, api_retry, rate_limit, result, 오류 | `src/hosts/agent/__fixtures__/*.jsonl` 10개 이상. 커밋 전 `spikes/lib/sanitize.mts`로 홈 경로(`/Users/<user>`), 프로젝트 이름, 이메일, 세션 원문 중 개인 내용을 치환 | — |
| **S13** | 로그인 상태·CLI 호환 범위 판별 (ST-01·02, R3) | `claude auth status`류 명령 존재 여부, 미로그인 상태에서 `query()` 첫 메시지·오류 형태 녹화, SDK가 요구하는 최소 CLI 버전의 출처(패키지 메타데이터·`system/init`) 조사 | 미로그인을 인증 오류 코드로 구분 가능, 최소 버전 값 확보 | 첫 `query()` 오류로 판별하는 방식으로 대체 |

- [ ] 각 스파이크마다: 스크립트 작성 → 실행 → 결과·녹화 저장 → `M0-results.md`에 합격/불합격 기록
- [ ] 불합격 항목마다 ADR 작성, 영향받는 태스크(14장)에 표시
- [ ] 커밋 `[docs] M0 기술 검증 결과 기록`

**M0 완료 기준**: 13개 결과 기록, `models.mts`에 넣을 지원 매트릭스 확정, fixture 10개 이상, S11이 불합격이면 **M1 착수 전 사용자와 결정**.

---

## 7. M1. 기반 + 골격

**목표**: 프로젝트를 열고, 파일을 탐색·열기·저장하고, 터미널을 쓸 수 있는 앱. 이후 모든 마일스톤이 쓰는 기반(E2E·Storybook·설정·단축키·견고한 Host 연결)을 갖춥니다.

**출구 기준 (E2E)**: 앱 실행 → 시작 화면 → fixture 프로젝트 열기(신뢰 확인) → 트리에서 파일 열기 → 편집·⌘S 저장 → 외부 수정 배너 → ⌃\` 터미널에서 `echo ok` 출력 확인 → 레이아웃 크기 변경 후 재실행 시 복원.

### M1-01: 저장소 초기화와 통합 검증 스크립트

**Files:**
- Create: `.github/PULL_REQUEST_TEMPLATE.md` (CLAUDE.md 기본 PR 양식)
- Modify: `package.json` (`verify` 스크립트), `.gitignore`

- [x] **Step 1**: `git init -b main`, `.gitignore`에 `.omc/`, `spikes/.recordings/`, `test-results/`, `storybook-static/` **추가** (현재 `.gitignore`에는 `node_modules/`·`out/`·`dist/`·`.DS_Store`·`*.log`만 있음)
- [x] **Step 2**: `package.json` 스크립트 추가

```json
"verify": "npm run typecheck && npm run lint && npm run lint:css && npm run format:check && npm test && npm run build"
```

- [x] **Step 3**: `npm run verify` 실행. Expected: exit 0
- [x] **Step 4**: 첫 커밋 `[chore] 환경 구성 결과 커밋 및 통합 검증 스크립트 추가`
- [x] **Step 5**: pre-commit hook은 두지 않습니다 (개인 저장소, verify 시간). 대신 세부 계획의 모든 태스크 마지막 단계에 `npm run verify`를 둡니다.

### M1-02: Host 연결 견고화 (K1, RF2)

**Files:**
- Create: `src/renderer/ipc/rpc-client.mts` (`host-client.mts`의 `createClient`를 창 의존 없이 분리), `src/renderer/ipc/rpc-client.test.mts`
- Modify: `src/renderer/ipc/host-client.mts`, `src/shared/ipc/rpc.mts` (`IpcErrorCode`에 `"TIMEOUT"` 추가)

**Interfaces:**
- Produces: `createRpcClient<M extends CommandMap, E>(port: MessagePort, defaults?: { timeoutMs: number }): HostClient<M, E>` — `request(command, input, options?: RequestOptions)`, `RequestOptions = { timeoutMs?: number | null }`. `close()`는 대기 중 요청을 모두 `HOST_UNAVAILABLE`로 끝냄. `connectHost`는 `streams.connect` 실패 시 리스너를 제거. `useHostClient(host)` 훅은 `host.crashed` 이벤트를 받으면 `close()` 후 재연결 (M2 이후 모든 기능이 사용).
- **제한 시간 규칙**: 기본 30초. 사용자 hook·네트워크·외부 프로세스를 기다리는 명령(`git.commit`, `git.push`, `chat.send`, `ts.restart`, 커밋 메시지 생성)은 `timeoutMs: null`로 호출하고 진행 상황은 스트림 이벤트로 받습니다. 제한 시간이 지나도 **Host 쪽 작업은 취소되지 않으므로** 비멱등 명령(commit, push, discard)은 UI에서 자동 재시도하지 않습니다.

- [x] **Step 1: 실패 테스트 작성** (이 절의 코드 블록은 2026-09-23 검수 때 실제 저장소에 넣어 Vitest·TS 7 typecheck·ESLint·Prettier 통과를 확인한 뒤 되돌렸습니다)

```typescript
// src/renderer/ipc/rpc-client.test.mts
import { afterEach, describe, expect, it, vi } from "vitest";
import type { hostBaseCommands } from "#shared/ipc/host.contract.mts";
import type { RpcRequest } from "#shared/ipc/rpc.mts";
import { createRpcClient } from "./rpc-client.mts";

type Base = typeof hostBaseCommands;

// 요청을 받으면 같은 requestId로 응답하는 가짜 Host
const echoHost = (port: MessagePort): void => {
  port.addEventListener("message", ({ data }: MessageEvent<RpcRequest>) =>
    port.postMessage({
      kind: "response",
      requestId: data.requestId,
      result: { ok: true, value: { host: "agent", pid: data.requestId, uptimeMs: 0 } },
    }),
  );
  port.start();
};

describe("createRpcClient", () => {
  afterEach(() => vi.useRealTimers());

  it("requestId로 응답을 짝짓는다", async () => {
    const { port1, port2 } = new MessageChannel();
    echoHost(port2);
    const client = createRpcClient<Base, never>(port1);
    const [a, b] = await Promise.all([client.request("host.ping", {}), client.request("host.ping", {})]);
    expect(a).toEqual({ ok: true, value: { host: "agent", pid: 1, uptimeMs: 0 } });
    expect(b).toEqual({ ok: true, value: { host: "agent", pid: 2, uptimeMs: 0 } });
    client.close();
  });

  it("응답이 없으면 제한 시간 뒤 TIMEOUT으로 끝난다", async () => {
    vi.useFakeTimers();
    const { port1 } = new MessageChannel();
    const client = createRpcClient<Base, never>(port1, { timeoutMs: 1000 });
    const pending = client.request("host.ping", {});
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: "TIMEOUT" } });
    client.close();
  });

  it("close하면 대기 중인 요청이 HOST_UNAVAILABLE로 끝난다", async () => {
    const { port1 } = new MessageChannel();
    const client = createRpcClient<Base, never>(port1);
    const pending = client.request("host.ping", {});
    client.close();
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: "HOST_UNAVAILABLE" } });
  });
  it("timeoutMs가 null이면 제한 시간 없이 기다린다", async () => {
    vi.useFakeTimers();
    const { port1 } = new MessageChannel();
    const client = createRpcClient<Base, never>(port1, { timeoutMs: 1000 });
    const settled = { value: false };
    const pending = client.request("host.ping", {}, { timeoutMs: null }).then((result) => {
      settled.value = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled.value).toBe(false);
    client.close();
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: "HOST_UNAVAILABLE" } });
  });
});
```

- [x] **Step 2**: `npx vitest run src/renderer/ipc/rpc-client.test.mts` → FAIL (모듈 없음)
- [x] **Step 3: 구현**

```typescript
// src/renderer/ipc/rpc-client.mts
import type { CommandInput, CommandMap, CommandOutput, IpcResult, RpcMessage, RpcRequest } from "#shared/ipc/rpc.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err } from "#shared/result.mts";

// 요청별 옵션: null이면 제한 시간 없음 (push·hook이 있는 commit 등 긴 명령)
export type RequestOptions = { readonly timeoutMs?: number | null };

export type HostClient<M extends CommandMap, E = unknown> = {
  readonly request: <C extends keyof M & string>(
    command: C,
    input: CommandInput<M, C>,
    options?: RequestOptions,
  ) => Promise<IpcResult<CommandOutput<M, C>>>;
  readonly onEvent: (listener: (event: E) => void) => () => void;
  readonly close: () => void;
};

type Pending = {
  readonly resolve: (result: IpcResult<unknown>) => void;
  readonly timer: ReturnType<typeof setTimeout> | undefined;
};

/**
 * 포트 위 RPC 클라이언트: requestId로 응답 짝짓기, 제한 시간, 종료 시 정리
 * @param port - Host와 연결된 MessagePort
 * @returns 계약 기반 클라이언트
 */
export const createRpcClient = <M extends CommandMap, E>(
  port: MessagePort,
  defaults: { readonly timeoutMs: number } = { timeoutMs: 30_000 },
): HostClient<M, E> => {
  const pending = new Map<number, Pending>();
  const listeners = new Set<(event: E) => void>();
  const counter = { next: 1 };

  // 대기 중인 요청 하나를 결과로 끝냄
  const settle = (requestId: number, result: IpcResult<unknown>): void => {
    const entry = pending.get(requestId);
    pending.delete(requestId);
    clearTimeout(entry?.timer);
    entry?.resolve(result);
  };

  port.addEventListener("message", ({ data }: MessageEvent<RpcMessage>) => {
    data.kind === "response" && settle(data.requestId, data.result);
    data.kind === "event" && listeners.forEach((listener) => listener(data.event as E));
  });
  port.start();

  return {
    request: (command, input, options) =>
      new Promise((resolve) => {
        const requestId = counter.next++;
        const timeoutMs = options?.timeoutMs === undefined ? defaults.timeoutMs : options.timeoutMs;
        const timer =
          timeoutMs === null
            ? undefined
            : setTimeout(
                () =>
                  settle(requestId, err(ipcError("TIMEOUT", `${command} 응답이 ${timeoutMs}ms 안에 오지 않았습니다.`))),
                timeoutMs,
              );
        pending.set(requestId, { resolve: resolve as Pending["resolve"], timer });
        port.postMessage({ kind: "request", requestId, command, input } satisfies RpcRequest);
      }),
    onEvent: (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    close: () => {
      [...pending.keys()].forEach((id) => settle(id, err(ipcError("HOST_UNAVAILABLE", "Host 연결이 끊어졌습니다."))));
      listeners.clear();
      port.close();
    },
  };
};
```

- [x] **Step 4**: `host-client.mts`가 `createRpcClient`를 쓰고 `HostClient` 타입을 다시 내보내며(`useHostPing.mts`가 사용 중), `streams.connect`가 실패하면 `waitForPort`의 리스너를 제거하도록 `waitForPort`가 `{ promise, cancel }`을 반환하게 수정
- [x] **Step 5**: 테스트 통과 확인 → `npm run verify`
- [x] **Step 6**: `src/renderer/ipc/use-host-client.mts` 작성: `host.crashed`(해당 host) 수신 시 `close()` → `connectHost` 재시도 (지수 백오프 250ms·500ms·1s, 최대 3회). 수동 확인: 개발 모드에서 workspace Host를 `kill -9` → Host 상태가 "재연결 중" → 새 pid
- [x] **Step 7**: 커밋 `[fix] Host RPC 클라이언트 타임아웃·종료 정리·재연결 추가`

### M1-03: Workspace 경로 가드와 파일 명령 (RF3)

**Files:**
- Create: `src/hosts/workspace/path-guard.mts`, `src/hosts/workspace/path-guard.test.mts`, `src/hosts/workspace/fs.mts`, `src/hosts/workspace/fs.test.mts`, `src/shared/domain/fs.mts`
- Modify: `src/shared/ipc/workspace.contract.mts`, `src/hosts/workspace/index.mts`

**Interfaces:**
- Produces:
  - `isInside(root: string, target: string): boolean`
  - `guardPath(roots: readonly string[], requested: string): Promise<Result<string, IpcError>>` — 실제 경로(realpath) 반환
  - **`ProjectPath`의 의미 (D7)**: 프로젝트 루트 기준 **상대 경로, POSIX 구분자 `/`**, 루트 자신은 `""`. Renderer는 절대 경로를 다루지 않고, Host가 `join(root, path)` 후 `guardPath`로 검증합니다. 절대 경로 입력은 zod 단계에서 `INVALID_INPUT`
  - 계약: `workspace.open { root } → { root: string, trust: TrustReport }`(열 때만 절대 경로), `fs.list { dir: ProjectPath } → TreeEntry[]`, `fs.readFile { path } → FileContent`, `fs.writeFile { path, text, expectedMtimeMs: number | null } → { mtimeMs }` (`null` = 새 파일, 이미 있으면 `FILE_CHANGED_EXTERNALLY`)
  - `FileContent = { kind: "text"; text; mtimeMs } | { kind: "binary"; size } | { kind: "tooLarge"; size }` (ED-05, 5MB 기준)
  - `TreeEntry = { name; path: ProjectPath; type: "file" | "dir" | "symlink"; ignored: boolean }` (FM-02)

- [x] **Step 1: 실패 테스트 작성**

```typescript
// src/hosts/workspace/path-guard.test.mts
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { guardPath, isInside } from "./path-guard.mts";

describe("isInside", () => {
  it.each([
    ["/p", "/p", true],
    ["/p", "/p/a/b.ts", true],
    ["/p", "/p/..foo", true],
    ["/p", "/p/../q", false],
    ["/p", "/q", false],
    ["/p", "/pp/a", false],
  ])("root %s, target %s → %s", (root, target, expected) => expect(isInside(root, target)).toBe(expected));
});

describe("guardPath", () => {
  const dirs = { root: "", outside: "" };

  beforeAll(async () => {
    const base = await mkdtemp(join(tmpdir(), "ade-guard-"));
    dirs.root = join(base, "project");
    dirs.outside = join(base, "outside");
    await mkdir(join(dirs.root, "src"), { recursive: true });
    await mkdir(dirs.outside);
    await writeFile(join(dirs.root, "src", "a.ts"), "");
    await writeFile(join(dirs.outside, "secret"), "");
    await symlink(dirs.outside, join(dirs.root, "link-out"));
  });

  it("프로젝트 안의 기존 파일을 허용한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "src", "a.ts"));
    expect(result.ok).toBe(true);
  });

  it("아직 없는 새 파일은 부모 폴더 기준으로 허용한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "src", "new.ts"));
    expect(result.ok).toBe(true);
  });

  it("바깥을 가리키는 심볼릭 링크를 거부한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "link-out", "secret"));
    expect(result).toMatchObject({ ok: false, error: { code: "PATH_OUTSIDE_WORKSPACE" } });
  });

  it("상위 경로 탈출을 거부한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "..", "outside", "secret"));
    expect(result).toMatchObject({ ok: false, error: { code: "PATH_OUTSIDE_WORKSPACE" } });
  });
});
```

- [x] **Step 2**: 실행 → FAIL (모듈 없음)
- [x] **Step 3: 구현**

```typescript
// src/hosts/workspace/path-guard.mts
import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { type IpcError, ipcError } from "#shared/ipc/rpc.mts";
import { type Result, err, ok } from "#shared/result.mts";

// root 안의 경로인지 판정 ("..foo" 같은 파일명은 허용)
export const isInside = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

// 존재하지 않는 경로는 부모의 실제 경로 + 파일명으로 해석
const resolveReal = async (path: string): Promise<string> =>
  realpath(path).catch(async () => join(await resolveReal(dirname(path)), basename(path)));

/**
 * 파일 작업 대상 경로 검증 (ARCH 4.4)
 * @param roots - 허용 루트 (열린 프로젝트, 앱 데이터 폴더)
 * @param requested - 요청 경로
 * @returns 실제 경로 또는 PATH_OUTSIDE_WORKSPACE
 */
export const guardPath = async (roots: readonly string[], requested: string): Promise<Result<string, IpcError>> => {
  const [real, realRoots] = await Promise.all([resolveReal(requested), Promise.all(roots.map(resolveReal))]);
  return realRoots.some((root) => isInside(root, real))
    ? ok(real)
    : err(ipcError("PATH_OUTSIDE_WORKSPACE", `프로젝트 밖의 경로는 열 수 없습니다: ${requested}`));
};
```

- [x] **Step 4**: 테스트 통과 확인 (macOS `tmpdir()`은 `/var` → `/private/var` 심볼릭 링크이므로 루트도 `resolveReal`로 정규화한 것이 핵심)
- [x] **Step 5**: `fs.mts` 테스트 먼저 작성 — 표 기반:

| 입력 | 기대 |
| --- | --- |
| 텍스트 파일 | `{ kind: "text", text, mtimeMs }` |
| NUL 바이트 포함 파일 (첫 8KB) | `{ kind: "binary", size }` |
| 5MB 초과 파일 | `{ kind: "tooLarge", size }` (내용 읽지 않음) |
| `writeFile`의 `expectedMtimeMs`가 현재와 다름 | `IpcErrorCode` `"FILE_CHANGED_EXTERNALLY"` (ED-03) |
| `fs.list`에서 `node_modules`, `.git`, `.gitignore` 대상 | `ignored: true` (숨김이 아니라 흐리게, FM-02) |
| `fs.list` 정렬 | 폴더 먼저, 이름 오름차순(`localeCompare`, 숫자 인식) |

- [x] **Step 6**: `fs.mts` 구현 (`.gitignore` 판정은 `git check-ignore --stdin -z`를 폴더 단위로 한 번 호출; git 저장소가 아니면 기본 목록만), 계약 추가, 핸들러 등록 → 테스트 통과 → `npm run verify`
- [x] **Step 7**: 커밋 `[feat] Workspace Host 경로 가드와 파일 목록·읽기·쓰기 명령 추가`

### M1-04: 설정 저장소 · 단축키 · 메뉴 · 외관 상태

**Files:**
- Create: `src/shared/domain/config.mts` (zod `AppConfigSchema`), `src/main/store.mts`, `src/main/store.test.mts`, `src/shared/shortcuts.mts`, `src/shared/shortcuts.test.mts`, `src/main/menu.mts`, `src/main/native-state.mts`, `src/renderer/stores/appearance.mts`
- Modify: `src/shared/ipc/main.contract.mts`, `src/main/ipc.mts`, `src/main/index.mts`

**Interfaces:**
- Produces:
  - Main 명령: `settings.get {} → AppConfig`, `settings.update { patch: Partial<AppSettings> } → AppConfig`(앱 전역 설정만), `project.update { root, patch: Partial<ProjectConfig> } → ProjectConfig`(프로젝트 하나만 병합), `dialog.openFolder {} → { path } | null`, `projects.recent {} → RecentProject[]`
  - **쓰기 직렬화**: Main의 `store.mts`가 모든 쓰기를 하나의 Promise 체인으로 순서대로 처리합니다. Renderer가 `projects` 전체를 보내 덮어쓰는 방식은 레이아웃 저장(M1-09)과 신뢰 저장(M1-10)이 서로의 값을 지우므로 금지
  - Main 이벤트 추가: `menu.command { command: ShortcutId }`, `window.focusChanged { focused }`, `native.accentChanged { color | null }`
  - `SHORTCUTS: Readonly<Record<ShortcutId, Shortcut>>`, `Shortcut = { label: string; keys: readonly KeyChord[]; menu: boolean; scope: "global" | "chat" | "git" | "composer" | "editor" | "palette" }`, `KeyChord = readonly string[]` — 한 동작에 키가 여러 개(`중단` = `Esc` · `⌘.`)이거나 연속 입력(`Esc Esc`)인 경우, 키가 없고 명령 팔레트로만 실행하는 경우(`TS 서버 재시작`)를 모두 표현. `toAccelerator(chord): string | null`은 `menu: true`이고 단일 조합일 때만 Electron accelerator를 만듦
  - `formatKeycap(accelerator: string): string` (`"CmdOrCtrl+Shift+G"` → `"⌘⇧G"`)
  - `AppConfig` 필드: `version`, `recentProjects`, `projects[root] = { trusted, trustHash, layout, lastChat: { model, effort, thinking, permissionMode } }`, `window`, `appearance`, `defaults`, `commitMessage`, `gitea.domains`, `usage.thresholds`

- [x] **Step 1**: `store.test.mts` — 손상된 JSON·스키마 불일치 파일을 읽으면 `config.json.bak-<시각>`으로 백업하고 기본값 반환; `update`는 깊은 병합이 아니라 최상위 키 교체 + zod 검증 실패 시 `INVALID_INPUT`
- [x] **Step 2**: `shortcuts.test.mts` — DS 14장 표의 동작 21개(탐색기·Git·대화 목록을 각각 1개로, 본문에 언급된 모델 선택 `⌘⇧M` 포함) 존재, 같은 scope에서 키 중복 없음, `Esc Esc`는 accelerator가 `null`, `formatKeycap` 표 테스트 (`⌘`, `⇧`, `⌃`, `⌥`, `⏎`, `` ` ``)
- [x] **Step 3**: 구현 → `menu.mts`는 `SHORTCUTS`의 global 항목으로 앱 메뉴를 만들고 클릭 시 `menu.command` 전송
- [x] **Step 4**: `native-state.mts` — 창 `focus`/`blur` → `window.focusChanged`, `systemPreferences.getAccentColor()` + `AppleColorPreferencesChangedNotification` → `native.accentChanged`; 테마 설정 → `nativeTheme.themeSource`
- [x] **Step 5**: `appearance.mts` 스토어가 `<html>`의 `data-theme`·`data-contrast`·`data-material`·`data-window-focus`와 `--accent`를 갱신 (ARCH 11.2 표). 수동 확인: 창 전환 시 액센트 무채색
- [x] **Step 6**: `npm run verify` → 커밋 `[feat] 설정 저장소·단축키 단일 원천·네이티브 메뉴·외관 상태 연동`

### M1-05: 파일 감시 (FM-03, RF1, K2)

**Files:**
- Create: `src/hosts/workspace/watcher.mts`, `src/hosts/workspace/coalesce.mts`, `src/hosts/workspace/coalesce.test.mts`, `src/hosts/workspace/watcher.test.mts`

**Interfaces:**
- Produces:
  - `coalesce(events: readonly RawFsEvent[]): readonly FsChange[]` — 같은 경로는 마지막 상태 하나로; `create` 후 `delete`는 제거; `delete` 후 `create`는 `update`
  - Workspace 스트림 이벤트: `{ type: "fs.changed"; changes: FsChange[] }` (100ms 묶음), `{ type: "watcher.mode"; mode: "native" | "polling"; reason?: string }`
  - `startWatcher(root, { onChanges, onMode }): Promise<Unsubscribe>` — `@parcel/watcher`의 `subscribe`가 동기 예외를 던지거나 **비동기 오류 콜백**(`EMFILE` 등, K2의 실제 증상)을 받으면 2초 간격 폴링으로 전환. 폴링 대상은 **트리에서 펼친 폴더 + 열린 파일 + `.git/HEAD`·`index`·`refs`** 로 한정합니다 (1만 파일 전체를 2초마다 `stat`하지 않음). 사용자 프로젝트에 점검용 파일을 쓰지 않습니다

- [x] **Step 1**: `coalesce.test.mts` 표 기반 테스트

| 입력 | 기대 |
| --- | --- |
| `a create`, `a update`, `a update` | `a create` |
| `a create`, `a delete` | (없음) |
| `a delete`, `a create` | `a update` |
| `a update`, `b update` | `a update`, `b update` (순서 유지) |

- [x] **Step 2**: 구현 → 통과
- [x] **Step 3**: `watcher.test.mts` 통합 테스트: 임시 디렉터리에서 `startWatcher` → 파일 생성 → 1초 안에 `onChanges` 호출; `subscribe`를 실패하게 주입(의존성 주입 파라미터)하면 `onMode("polling")` 후 2.5초 안에 변경 감지
- [x] **Step 4**: `.git/HEAD`·`.git/index`·`.git/refs` 변경은 `{ type: "git.changed" }`로 따로 보냄 (M1-06·M4가 사용)
- [x] **Step 5**: `npm run verify` → 커밋 `[feat] 파일 감시와 이벤트 병합, EMFILE 시 폴링 전환`

### M1-06: Git 상태 파서 (FM-04, RF4)

**Files:** Create `src/hosts/workspace/git/run.mts`, `src/hosts/workspace/git/status-parser.mts`, `status-parser.test.mts`, `src/shared/domain/git.mts`; Modify `workspace.contract.mts`

**Interfaces:**
- Produces: `runGit(cwd, args, env): Promise<Result<{ stdout; stderr }, GitError>>` (`execFile`, `-c core.quotepath=false`, `GIT_TERMINAL_PROMPT=0`, 셸 없음) · `parseStatusV2(stdout: string): GitStatus` (`--porcelain=v2 -z --branch`) · 계약 `git.status {} → GitStatus | { notRepo: true }`
- `GitStatus = { branch: { head; upstream?; ahead; behind; detached }; files: GitFileStatus[] }`, `GitFileStatus = { path: ProjectPath; origPath?; index: GitChange; worktree: GitChange; conflict: boolean }`, `GitChange = "unmodified" | "modified" | "added" | "deleted" | "renamed" | "copied" | "untracked" | "ignored"`

**테스트 (표 기반, 실제 `git`으로 만든 출력을 fixture로 저장)**: 일반 수정 · 스테이지+워크트리 동시 수정 · rename(`2` 레코드, `-z`에서 원래 경로가 다음 필드) · untracked(`?`) · 충돌(`u`) · detached HEAD · upstream 없음 · 파일명 `한글 파일.ts`, `a"b.ts`, `new\nline.ts`

**완료 조건**: 임시 git 저장소 통합 테스트에서 위 파일명 3종이 원래 이름으로 나옴. 커밋 `[feat] Git 상태 파서와 git 실행기 추가` — **완료 (2026-09-23)**

### M1-07: E2E 하네스와 Storybook

**Files:** Create `playwright.config.mts`, `e2e/fixtures/app.mts`, `e2e/fixtures/projects/basic/**`, `e2e/smoke.e2e.mts`, `.storybook/main.mts`, `.storybook/preview.tsx`; Modify `package.json` (`e2e`, `storybook` 스크립트), `tsconfig.node.json`

- `package.json`: `"build:e2e": "electron-vite build --mode e2e"`, `"e2e": "npm run build:e2e && playwright test"`. 가짜 Agent Host(M2-06)는 `import.meta.env.MODE === "e2e"`일 때만 번들에 들어가므로, E2E는 **일반 `build`가 아닌 `build:e2e` 산출물**로 실행합니다
- `e2e/fixtures/app.mts`: `build:e2e` 산출물로 `_electron.launch({ args: ["out/main/index.js"], env: { ADE_USER_DATA: <임시>, ADE_FAKE_AGENT: "1" } })`, 테스트마다 임시 userData와 fixture 프로젝트 복사본
- Main이 `ADE_USER_DATA`가 있고 `!app.isPackaged`이면 `app.setPath("userData", …)` (패키징 앱에서는 무시)
- Storybook 10 (React + Vite 빌더), `preview.tsx`에 `theme.css` import + 데코레이터 툴바: 라이트/다크, 창 비활성, Tinted, 고대비 → `<html data-*>` 설정
- **스모크 E2E**: 창이 뜨고 Host 3개 ping 성공, `require`·`process`가 `undefined`
- 커밋 `[test] Playwright Electron E2E 하네스와 Storybook 테마 데코레이터 추가` — **완료 (2026-09-28)**

### M1-08: UI 프리미티브 1차와 아이콘 사전

**Files:** Create `src/renderer/theme/icons.tsx`, `src/renderer/components/ui/{Button,Tooltip,Kbd,Menu,AlertDialog,Sheet,Tabs,Disclosure,Toast,Field,Segmented}.tsx` + 각 `.stories.tsx`

- 아이콘 사전: DS 9.4 전체를 `ICONS`에 등록하고 **O4 대조**(Lucide 0.460 이름 → lucide-react 1.47 이름). 바뀐 이름은 16장에 기록 후 DS 갱신 — **완료: 73개 모두 같은 이름으로 존재, 변경 없음 (2026-09-28)**
- 각 프리미티브: shadcn Base UI 레지스트리 코드를 가져와 클래스를 토큰 클래스로 교체 (ARCH 9.2 규칙). `Button`은 ARCH 8.7 `buttonVariants`
- 테스트: 6가지 상태 × 라이트·다크 스토리, `Kbd`는 `formatKeycap` 사용, `AlertDialog`는 기본 포커스가 "취소"(R3)인지 interaction test
- 나머지 프리미티브(`Popover`, `Meter`, `Switch`, `RadioGroup`, `Select`, `Slider`, `NumberField`, `CommandPalette`, `TriggerMenu`)는 **처음 쓰는 태스크에서** 만듭니다 (YAGNI)
- 커밋 `[feat] 아이콘 사전과 1차 UI 프리미티브 추가` — **완료 (2026-09-28, 3개 커밋으로 분할)**

### M1-09: 앱 셸과 패널 레이아웃 (LY-01~04)

**Files:** Create `src/renderer/components/layout/{AppShell,Pane,Splitter}.tsx`, `src/renderer/features/titlebar/TitleBar.tsx`, `features/activitybar/ActivityBar.tsx`, `features/statusbar/StatusBar.tsx`, `src/renderer/stores/layout.mts`, `layout.test.mts`

- `react-resizable-panels` 4, px 단위 크기 (DS 10.1 표: 사이드 240/180/480, 대화 최소 420, 검토 500/360, 하단 35%/120px/80%)
- 스냅(최소의 50%), 더블클릭 복원, 방향키 16px·⇧ 64px, hover 150ms 핸들 (DS 10.5)
- `layoutReducer(state, action)` 순수 함수 테스트: 검토 패널 자동 펼침(파일 열기 액션), ⌘J·⌘B 토글, 프리셋 적용, 창 축소 시 검토 → 사이드 → 대화 순 축소
- 레이아웃은 `project.update { root, patch: { layout } }`로 저장(300ms 디바운스), 재실행 시 `defaultLayout` 복원
- 반응형(DS 10.2): 1024~1279px에서 사이드 오버레이
- E2E: 경계 드래그 → 재실행 후 크기 유지
- 커밋 `[feat] 대화 중심 앱 셸과 크기 조절 패널 레이아웃` — **부분 완료 (2026-09-28)**: 셸·스플리터·토글·드래그 접힘 동기화·메뉴 명령·저장 훅 완료. 남은 것: ① 1024~1279px 사이드 오버레이(DS 10.2), ② 스플리터 방향키 16px·⇧64px(라이브러리 기본 단계 확인 필요), ③ 드래그 중 크기 툴팁, ④ "재실행 후 크기 유지" E2E는 프로젝트 루트가 생기는 M1-10 이후

### M1-10: 시작 화면 · 프로젝트 열기 · 신뢰 확인 (WS-01~03)

**Files:** Create `src/hosts/workspace/trust.mts`, `trust.test.mts`, `src/renderer/features/start/{WelcomeScreen,RecentProjectList,TrustSheet}.tsx`

- `inspectTrust(root): TrustReport` — hooks(`.claude/settings*.json`의 `hooks`), `.mcp.json` 서버 목록, `.claude/settings.json` 존재 여부와 **내용 해시**. 해시가 바뀌면 다시 확인 (신뢰한 뒤 설정이 바뀌는 경우)
- 테스트: 없음 / hooks만 / mcp만 / 둘 다 / 해시 변경
- **신뢰 강제 지점**: 신뢰 결과는 Main이 `config.json`에 저장하고, Main이 Agent Host에 제어 메시지 `{ type: "trusted-roots"; roots: string[] }`(신뢰했고 해시가 현재와 같은 루트)를 보냅니다. Agent Host는 목록에 없는 `cwd`의 `chat.start`를 `PROJECT_NOT_TRUSTED`로 거부합니다(M2-04 테스트). UI에서 시트를 건너뛰는 버그가 있어도 hooks·MCP가 실행되지 않게 하기 위함입니다 (R5)
- 목업 `01-start.html`의 `WelcomeScreen`, `RecentProjectRow`, `TrustSheet`, `TrustItemList`
- ⌘O로 폴더 열기, 최근 프로젝트 클릭, 존재하지 않는 최근 프로젝트는 흐리게 + "목록에서 제거"
- 커밋 `[feat] 시작 화면과 프로젝트 신뢰 확인` — **완료 (2026-09-28)**. 신뢰 강제 지점의 `chat.start` 거부 테스트는 M2-04

### M1-11: 파일 탐색기 (FM-01~04)

**Files:** Create `src/renderer/features/explorer/{ExplorerPanel,FileTree,TreeRow}.tsx`, `src/renderer/queries/fs.mts`, `src/renderer/features/explorer/tree-model.mts`, `tree-model.test.mts`

- `flattenTree(expanded, entriesByDir, gitStatus): TreeRowModel[]` 순수 함수 → `@tanstack/react-virtual`
- 폴더를 펼칠 때만 `fs.list` (lazy). `fs.changed`·`git.changed` 이벤트로 `["fs","list",dir]`·`["git","status"]` 무효화
- Git 배지 색·글자는 DS 3.6 (색 외에 글자 `M`·`A`·`U`·`D`로도 구분)
- 성능 테스트: fixture 생성 스크립트로 1만 파일 저장소를 만들고 E2E에서 첫 화면 1초 이내 측정
- 커밋 `[feat] 가상 스크롤 파일 트리와 Git 상태 배지` — **완료 (2026-09-28)**

### M1-12: 에디터 (ED-01·02·03·05)

**Files:** Create `src/renderer/features/editor/{EditorArea,EditorTabs,MonacoEditor,EditorBanner}.tsx`, `src/renderer/theme/{monaco-theme,shiki}.mts`, `src/renderer/stores/editor.mts`, `editor.test.mts`

- Monaco 코어(`editor.api`) + `loader.config({ monaco })` + 에디터 워커만 `?worker`. 검토 패널을 처음 열 때 동적 import
- Shiki JS 정규식 엔진 + `@shikijs/monaco`, 테마 `claude-ade-light/dark`는 토큰에서 생성, 테마 변경 시 재생성
- `editorReducer` 테스트: 탭 열기·닫기·미저장 표시·외부 변경 수신 시 `conflict` 상태 전환(미저장일 때만), 닫은 탭은 모델 `dispose` 대상 목록에 추가
- ⌘S → `fs.writeFile`(expectedMtimeMs) → `FILE_CHANGED_EXTERNALLY`면 `UnsavedChangesDialog`/`ExternalUpdateBanner` ("다시 불러오기" / "내 변경 유지")
- 바이너리·5MB 초과는 `FileGuard` 안내
- CSP 확인: 개발자 도구 콘솔에 CSP 위반 0건
- 커밋 `[feat] Monaco 코어 에디터와 탭·저장·외부 변경 처리` — **완료 (2026-09-28)**. `UnsavedChangesDialog`(미저장 탭 닫기 확인)는 M1 출구 점검 때 추가

### M1-13: 통합 터미널 (TM-01~04)

**Files:** Create `src/hosts/pty/sessions.mts`, `src/hosts/pty/batch.mts`, `batch.test.mts`, `src/shared/ipc/pty.contract.mts`(확장), `src/renderer/features/terminal/{TerminalPanel,TerminalTabs,XtermView}.tsx`, `src/renderer/theme/xterm-theme.mts`, `src/renderer/features/bottom-panel/BottomPanel.tsx`

- PTY 계약: `pty.create { cwd, cols, rows } → { terminalId }`, `pty.write`(스키마 대신 `typeof` 검사, ARCH 5.2), `pty.resize`, `pty.kill`; 스트림 `pty.data { terminalId, data }`(16ms 묶음), `pty.exit { terminalId, code }`
- `batchByInterval` 순수 로직 테스트 (가짜 타이머)
- 셸: `$SHELL -l`, cwd = 프로젝트 루트, 환경 = 3.3 로그인 환경. 생성·종료 시 PID를 Main에 보고(기존 감독자)
- xterm 스크롤백 5,000줄, WebGL 애드온 실패 시 캔버스로 대체, ⌃\` 토글, 탭 여러 개
- `TerminalExitBar`(종료 코드 표시 + "다시 시작")
- E2E: 터미널에서 `echo ok` → 출력 확인
- 커밋 `[feat] node-pty 기반 통합 터미널` — **완료 (2026-09-28)**. E2E 빌드는 xterm DOM 렌더러 사용(WebGL 캔버스는 글자를 읽을 수 없음), 실제 앱은 WebGL

**M1 완료**: 5.2 마일스톤 완료 기준 + 출구 E2E 통과. — **완료 (2026-09-28)**: 출구 E2E `e2e/m1-exit.e2e.mts` 통과, 기록과 이월 항목은 [docs/plans/M1-foundation.md](docs/plans/M1-foundation.md)

---

## 8. M2. 채팅 핵심

**목표**: 시나리오 A 1~4단계. 메시지를 보내면 스트리밍 응답·도구 카드·승인 카드가 보이고, 중단할 수 있으며, 모델·effort·thinking·권한 모드를 바꿀 수 있습니다.

**출구 기준**: 가짜 Agent Host E2E — 새 대화 → 모델 opus·effort high → "로그인 폼 만들어줘" → 스트리밍 텍스트·thinking → Read 도구 한 줄 → Edit 승인 카드에서 diff 확인 후 허용 → Bash 승인 카드에서 거부(사유) → Esc 중단. 실제 계정으로 수동 1회.

### M2-01: 도메인 타입과 모델 매트릭스

**Files:** Create `src/shared/domain/{agent,tool,models,risk}.mts`, `models.test.mts`
- `AgentEvent`(ARCH 5.3 전체), `ToolCall`(판별 유니온: `read`·`edit`·`write`·`bash`·`grep`·`glob`·`todoWrite`·`task`·`askUserQuestion`·`mcp`·`other`), `TodoItem`, `TurnUsage`, `RateLimitInfo`, `ChatConfig`, `PermissionMode`, `Effort`
- `MODELS`: M0-S4 결과 표. `supportedEfforts(model)`, `canDisableThinking(model)`, `clampEffort(model, effort)`
- 테스트: Opus 5.5·Fable은 thinking 끌 수 없음, 미지원 effort는 하위 레벨로
- 커밋 `[feat] Agent 도메인 타입과 모델 지원 매트릭스`

### M2-02: SDK 어댑터 (부패 방지 계층)

**Files:** Create `src/hosts/agent/sdk-adapter.mts`, `sdk-adapter.test.mts`
- `toAgentEvents(message: SDKMessage, ctx: AdapterContext): readonly AgentEvent[]`, `toSdkOptions(config: ChatConfig, deps): Options` (PRD 7.3 예시, 선택 속성은 조건부 스프레드)
- 테스트: M0-S12 fixture 전부를 재생해 이벤트 시퀀스 스냅샷; 알 수 없는 `type`은 `[]` + 로그; `ANTHROPIC_API_KEY`가 `env`에 없음; `resume`은 id가 있을 때만
- `tool.start`의 `parentToolUseId` 보존 (CH-07 대비)
- 커밋 `[feat] SDK 메시지를 앱 도메인 이벤트로 변환하는 어댑터`

### M2-03: 위험도 계산 (DS 10.4)

**Files:** Create `src/hosts/agent/risk.mts`, `risk.test.mts`
- `riskOf(tool: ToolCall): RiskLevel` — R0 조회(Read·Grep·Glob·LS), R1 변경(Edit·Write), R2 실행(Bash·MCP), R3 파괴(`rm -rf`·`git reset --hard`·`git push --force`·`git clean -f` 등 패턴)
- 테스트: 명령 문자열 표 20개 이상 (`rm -rf node_modules` R3, `rm` 없는 `ls -la` R2, 파이프·`&&` 체인 안의 파괴 명령 R3)
- 커밋 `[feat] 도구 호출 위험도 계산`

### M2-04: ClaudeService (RF5)

**Files:** Create `src/hosts/agent/{claude-service,input-queue,cli-detect}.mts` + 테스트; Modify `src/shared/ipc/agent.contract.mts`, `src/hosts/agent/index.mts`
- 계약: `chat.start { config, resumeSessionId? }`, `chat.send { message: UserMessageInput }`, `chat.interrupt {}`, `chat.setConfig { model?, permissionMode? }`, `chat.stop {}`, `cli.info {} → { path; version; compatible; loggedIn }`
- `createInputQueue()`: `AsyncIterable<SDKUserMessage>` + `push` + `drain(): UserMessageInput[]` (전환 시 미전송 메시지 회수)
- 단일 세션: `start`가 기존 인스턴스를 `interrupt()` → 종료 대기(최대 2초) → 새 인스턴스
- 새 대화는 앱이 만든 UUID를 SDK `sessionId` 옵션으로 넘깁니다. 그래서 첫 메시지 전에 `uploads/<sessionId>/`를 만들어 `additionalDirectories`에 넣을 수 있습니다 (`additionalDirectories`는 `query()` 생성 시에만 지정 가능, UP-03)
- 신뢰하지 않은 `cwd`는 `PROJECT_NOT_TRUSTED`로 거부 (M1-10)
- **SDK를 주입 가능하게**(`deps.query`) 만들어 가짜 query로 단위 테스트: 전환 시 interrupt 호출, 승인 대기 Promise 거부, 큐 회수, 자식 PID 보고
- `cli-detect`: 로그인 PATH의 `claude` → 버전 파싱 → SDK 최소 버전 비교 (ST-01, R3)
- 커밋 `[feat] 단일 세션 ClaudeService와 스트리밍 입력 큐`

### M2-05: 승인 브리지와 보호 브랜치 (PM-01·02·04, GT-14 백엔드, RF2)

**Files:** Create `src/hosts/agent/approval-bridge.mts`, 테스트; Modify `claude-service.mts`, `src/hosts/workspace/index.mts`(피어 포트 명령 `git.currentBranch`)
- `createApprovalBridge(emit)`: `canUseTool` → `RequestId` 생성 → `approval.request` 전송 → `approval.respond { requestId, decision: "allowOnce" | "allowSession" | "deny", reason? }` 대기. `AbortSignal` 중단 시 `approval.cancelled` 전송
- "이 대화에서 항상 허용"은 SDK 응답의 `updatedPermissions`(세션 범위)로 전달 — M0-S5에서 형태 확인
- 첫 Edit/Write 전에 피어 포트로 현재 브랜치 조회, 보호 브랜치(`main`·`master`·설정값)면 `protectedBranch` 첨부
- Agent Host 크래시 시 Renderer는 대기 중 승인 카드를 "중단됨"으로 표시(M2-07 리듀서의 `host.crashed` 처리)
- 테스트: 허용·거부 사유 전달·중단·동시 2건·Host 종료 시 정리
- 커밋 `[feat] 권한 승인 브리지와 보호 브랜치 조회`

### M2-06: 가짜 Agent Host

**Files:** Create `src/hosts/agent/fake/{fake-host,scenarios}.mts`
- `ADE_FAKE_AGENT=1`이면 `claude-service` 대신 fixture 시나리오를 재생. `chat.send` 텍스트로 시나리오 선택, `approval.respond`를 기다리는 지점 지원
- 번들 포함 조건은 `import.meta.env.MODE === "e2e"`(M1-07 `build:e2e`)이고, 동적 import로 불러와 일반 빌드에서는 코드가 제거됩니다. 일반 `build` 산출물에 `fake-host` 문자열이 없는지 검사하는 테스트를 `verify`에 추가 (M5-05에서 패키징 앱으로 재확인)
- 커밋 `[test] E2E용 가짜 Agent Host`

### M2-07: 채팅 스토어 (ARCH 10.2)

**Files:** Create `src/renderer/stores/chat.mts`, `chat.test.mts`, `src/renderer/ipc/delta-batcher.mts`, 테스트
- `applyAgentEvent(state, event): ChatState` — `switch` + `assertNever`. 턴·블록·도구 카드·승인 대기·작업 목록·대기 메시지·오류
- `createDeltaBatcher(schedule = requestAnimationFrame)`: 같은 블록의 `text.delta`를 프레임당 한 번 합쳐 반영
- 테스트: fixture 시퀀스 전체 적용 결과 스냅샷, 완료된 턴 객체의 참조 불변(다시 렌더링 방지), 승인 요청→응답→결과, `host.crashed` 시 대기 승인 "중단됨"
- 커밋 `[feat] 채팅 이벤트 리듀서와 델타 묶음 반영`

### M2-08: 대화 패널 (CH-02·04·09)

**Files:** `src/renderer/features/chat/{ChatPanel,MessageRow,AssistantTurn,Markdown,CodeBlock,ThinkingBlock,SystemNotice,EmptyChat,JumpToLatest,InterruptDivider}.tsx`, `src/renderer/features/chat/markdown-blocks.mts` + 테스트
- 가상 스크롤(가변 높이 + 측정 캐시), 본문 최대 760px
- `splitMarkdownBlocks(text)`: 완료 블록 캐시 + 마지막 블록만 재파싱; 코드 블록 강조는 닫힌 뒤 (ARCH 13)
- 성능 테스트: 메시지 1,000개 fixture에서 스크롤 중 프레임 드롭 측정 (Playwright trace)
- 목업 `05-chat.html`
- 커밋 `[feat] 스트리밍 대화 패널`

### M2-09: 도구 카드 (CH-03, CH-07 표시 준비)

**Files:** `features/chat/{ToolCard,ToolLine,SubagentChildren,DiffPreview}.tsx`
- R0는 `ToolLine` 한 줄, R1은 diff 펼침, R2는 명령 코드 블록 + 출력, R3는 `--danger` 테두리
- Edit diff는 Monaco diff가 아니라 가벼운 줄 diff(`diff` 계산은 순수 함수 + 테스트)로 표시 (Monaco 지연 로드 유지)
- 커밋 `[feat] 위험도별 도구 카드`

### M2-10: 승인 카드 (PM-01·02·04, CF-05)

**Files:** `features/chat/{ApprovalCard,ApprovalDock,PlanApprovalCard}.tsx`, `features/composer/BypassConfirmDialog.tsx`
- "이번만 허용"(⏎) / "이 대화에서 항상 허용" / "거부"(사유 입력), 보호 브랜치 알림 슬롯
- 승인 대기 중 스크롤이 벗어나면 `ApprovalDock`(motion `layoutId` 변형 전환, DS 8.4)
- 키보드만으로 모든 선택 가능 (E2E)
- 커밋 `[feat] 권한 승인 카드와 도킹`

### M2-11: 입력창과 설정 바 (CH-01·05, CF-01~05)

**Files:** `features/composer/{Composer,ConfigBar,ModelMenu,EffortMenu,ThinkingMenu,PermissionModeMenu,QueuedMessage}.tsx`, `components/ui/{Popover,Switch}.tsx`
- ⏎ 전송 / ⇧⏎ 줄바꿈, Esc(채팅 포커스)·⌘.(전역) 중단, ⇧Tab 권한 모드 순환, ⌘L 포커스
- 미지원 effort는 disabled + Tooltip, thinking 잠금 이유 표시, bypass 선택 시 `BypassConfirmDialog`
- 진행 상태(현재 도구, 경과 시간) 표시 (PRD 6.3)
- 커밋 `[feat] 채팅 입력창과 모델·effort·thinking·권한 모드 설정 바`

### M2-12: 작업 목록 (CH-11)

**Files:** `features/chat/TodoList.tsx` — `todo.update` 이벤트, 상단 고정, 완료/진행/대기, 접기. 커밋 `[feat] 대화 상단 작업 목록`

### M2-13: 사전 점검 (ST-01·02)

**Files:** `features/start/{PreflightCliMissing,PreflightLogin}.tsx`
- `cli.info` 결과로 `claude` 없음 / 호환 범위 밖 / 로그인 안 됨 화면. 조치는 "터미널에서 `claude` 실행" 안내와 "다시 확인" 버튼 (앱은 인증 정보를 다루지 않음)
- 커밋 `[feat] Claude Code CLI·로그인 사전 점검`

---

## 9. M3. 대화 관리 · 첨부 · 스킬 · 백그라운드 작업

**출구 기준 (시나리오 B)**: 대화 목록에서 검색(제목) → 어제 대화 열기 → 이전 메시지·도구 기록 복원 → 이어서 요청 → 같은 `sessionId`로 응답. 이미지·텍스트 파일 첨부, `/` 스킬 선택 포함.

| ID | 태스크 | 핵심 파일 | 테스트 포인트 | PRD |
| --- | --- | --- | --- | --- |
| M3-01 | **대화 목록 명령** — SDK `listSessions`·`getSessionMessages`·`getSessionInfo` 래핑 (Agent Host, 16장 D1) | `hosts/agent/sessions.mts` | fixture JSONL 디렉터리로 목록 정렬(최근 수정), 제목·첫 프롬프트·브랜치 추출 | SS-02 |
| M3-02 | **대화 부가 정보 저장** — `sessions.json`(제목·보관·고정), zod + 마이그레이션 | `main/store.mts` 확장 | 손상 파일 복구, 원본 JSONL은 절대 쓰지 않음 | SS-04·07 기반 |
| M3-03 | **대화 목록 UI와 이어가기** — `SessionsPanel`, `SessionList`, `SessionRow`, `ResumeDivider`, ⌘N 새 대화, ⌘⇧H | `features/sessions/*`, `stores/chat.mts`에 `hydrate(messages)` | 이전 메시지를 `AgentEvent`로 재구성하는 `replaySession` 순수 함수 (M2-02 어댑터 재사용) | SS-01·02·03 |
| M3-04 | **첨부** — `classifyAttachment`(이미지/텍스트/프로젝트 내부/크기 초과), 이미지 base64 블록, 기타는 `uploads/<sessionId>/` 복사(폴더는 M2-04에서 세션 시작 시 이미 `additionalDirectories`에 포함), 프로젝트 파일은 `@상대경로`, 드롭·붙여넣기·클립 버튼 | `shared/domain/attachment.mts`, `hosts/workspace/uploads.mts`, `features/composer/{AttachmentChips,DropOverlay}.tsx` | 분류 표 테스트(확장자·MIME·크기 경계 5MB/20MB·경로 가드), 창에 떨어뜨려도 페이지 이동 없음 (ARCH 4.3) | UP-01~06 |
| M3-05 | **스킬 팔레트** — `session.init`의 `commands` + `supportedCommands()`, 세션 전에는 `~/.claude/skills`·`.claude/skills`·플러그인 폴더 스캔, 터미널 전용 명령 제외 목록 | `hosts/agent/skills.mts`, `components/ui/TriggerMenu.tsx`, `features/composer/{SkillPalette,SkillArgHint}.tsx` | 스캔 결과 병합·중복 제거·출처 표시, 제외 목록(`/login` 등), `aria-activedescendant` 키보드 탐색 | SK-01~04 |
| M3-06 | **백그라운드 작업** — M0-S9 결과에 따른 작업 목록, 출력 보기, 종료 | `features/bottom-panel/{JobsTab,JobRow}.tsx` (+ S9 결과에 따라 Agent/PTY Host) | 작업 상태 리듀서, 출력 1MB 링 버퍼 | CH-14 |

---

## 10. M4. Git · PR · 체크포인트

**출구 기준**: 시나리오 A 5~6단계 (Git 패널 diff 확인 → 에디터에서 수정 → AI 커밋 메시지 → 커밋 → 푸시, 변경 확인부터 푸시까지 클릭 3회 이내 G2), 시나리오 E (PR 만들기 → PR 카드 → 푸시 후 PR 수정). E2E는 임시 bare 저장소를 원격으로 사용.

| ID | 태스크 | 핵심 파일 | 테스트 포인트 | PRD |
| --- | --- | --- | --- | --- |
| M4-01 | **Git 명령** — stage·unstage·discard(파일 단위)·diff·`diffStat(paths)`·commit·push(`--set-upstream` 여부)·log(최근 10)·init, 오류 → `IpcErrorCode`(`GIT_PUSH_REJECTED`·`GIT_AUTH_FAILED`·`GIT_HOOK_FAILED`·`GIT_NO_UPSTREAM`) | `hosts/workspace/git/{commands,errors}.mts` | 임시 저장소 + bare 원격 통합 테스트, non-fast-forward 거부 메시지 매핑, RF4 파일명, force push 인자가 존재하지 않음을 검사 | GT-01~07·12 |
| M4-02 | **Git 패널** — `GitPanel`, Staged/Changes, `DiscardConfirmDialog`(R3), `CommitComposer`, `CommitSplitButton`(커밋/커밋 & 푸시), ⌘⏎, `SetUpstreamSheet`, `PushErrorNotice`, `CommitErrorNotice`(hook 출력), `GitEmptyState`(`git init` 안내), ⌘⇧G | `features/git/*` | G2 클릭 수 E2E, discard 기본 포커스 "취소" | GT-01~07·12 |
| M4-03 | **Monaco diff** — 검토 패널 diff 탭(좌우/인라인), 원본은 `git show HEAD:path`/index | `features/editor/MonacoDiffEditor.tsx`, `DiffToolbar.tsx` | 추가·삭제·rename 파일 | GT-03 |
| M4-04 | **거터 변경 표시** — `parseUnifiedDiff(text): Hunk[]` → 줄 장식, 클릭 시 hunk 인라인 펼침 | `hosts/workspace/git/diff-parser.mts`, `features/editor/gutter.mts` | 파서 표 테스트(추가만·삭제만·수정·파일 끝 개행 없음·바이너리) | GT-13 |
| M4-05 | **커밋 메시지 생성** — 일회성 `query()`(M0-S8 설정), 최근 커밋 10개 예시, `truncateDiff(diff, 50_000)` → 파일별 요약 + `--stat`, 모델·규칙 프롬프트 설정, staged 없으면 `StageFirstPopover` | `hosts/agent/commit-message.mts`, `features/git/CommitMessageInput.tsx` | `truncateDiff` 경계값, 구조화 출력 파싱 실패 시 오류 문구, 자동 커밋하지 않음 | CM-01~06 |
| M4-06 | **턴 변경 요약** — `turn.end.touchedPaths` → `git.diffStat` → `TurnChangeSummary`([검토] [모두 stage] [되돌리기]) | `features/chat/TurnChangeSummary.tsx` | 되돌리기는 R3 확인, 턴에서 안 바뀐 파일은 대상 아님 | CH-12 |
| M4-07 | **보호 브랜치 경고 UI** — 승인 카드의 `ProtectedBranchNotice` + "새 브랜치 만들고 계속" (`git switch -c`) | `features/chat/ProtectedBranchNotice.tsx`, `git.createBranch` | 브랜치 이름 검증(`git check-ref-format`) | GT-14 |
| M4-08 | **체크포인트·되감기** — M0-S6 결과에 따라 SDK 체크포인트 또는 Workspace 스냅샷, `RewindSheet`(코드만/대화만/둘 다), `CheckpointButton`, Esc Esc | `hosts/agent/rewind.mts` 또는 `hosts/workspace/snapshots.mts`, `features/chat/{RewindSheet,RewindMark}.tsx` | 3턴 편집 후 2번째로 되감기 통합 테스트 (가짜 또는 스냅샷) | CH-13 |
| M4-09 | **PR 조회** — `detectGitHost(remoteUrl, giteaDomains)`, `gh pr view --json`·`tea`·Gitea MCP 탐지, 읽기 전용 | `hosts/workspace/pr.mts` | 원격 URL 표(https·ssh·`git@`·GHE·Gitea 포트 포함), CLI 없음/미인증 → 안내 코드 | PR-01·02·06 |
| M4-10 | **PR 만들기·수정** — `PullRequestSheet`(base·draft·assignee `@me`), 미푸시 커밋이면 푸시 제안, `buildPrRequest(ctx)`로 템플릿·커밋 목록·diff 요약·CLAUDE.md PR 규칙을 담은 요청을 메인 세션 입력 큐에 넣기, `tool.result`에서 PR URL 추출 → `PullRequestCard` | `shared/domain/pr-request.mts`, `features/git/{PullRequestArea,PullRequestCard,PullRequestSheet}.tsx` | `buildPrRequest` 스냅샷(GitHub·Gitea·템플릿 없음), `extractPrUrl` 표 테스트 | PR-03~05·07 |

---

## 11. M4.5 TypeScript 진단

**출구 기준 (시나리오 D)**: 타입 오류 파일 열기 → 밑줄·문제 패널 표시 → 파일 수정 → 진단 갱신 → 상태 바 `TS` 메뉴에서 재시작 → 기존 진단 흐림 → 3초 안에 교체.

| ID | 태스크 | 핵심 파일 | 테스트 포인트 | PRD |
| --- | --- | --- | --- | --- |
| M4.5-01 | **버전 판별과 제공자 선택** — `pickProvider(projectTs?: string): "lsp" \| "tsserver" \| "bundled"` | `hosts/workspace/diagnostics/select.mts` | 7.x·6.x·5.x·없음·`node` 없음(TS 6 이하) | TS-01 |
| M4.5-02 | **LSP 제공자** (`tsc --lsp --stdio`, M0-S10 방식) | `diagnostics/lsp-provider.mts` | JSON-RPC 프레이밍 파서 단위 테스트 + 임시 프로젝트 통합 테스트 | TS-01·02 |
| M4.5-03 | **tsserver 제공자** (로그인 환경 `node`) | `diagnostics/tsserver-provider.mts` | `geterr` 응답 파싱, 프로세스 PID 보고 | TS-01·02 |
| M4.5-04 | **문제 패널·TS 상태·재시작** — `setModelMarkers`, `ProblemsTab`, `TsStatusItem`, `TsStatusMenu`, `RestartTsServerButton`, ⌘⇧U, ⌘K 명령 등록, 재시작 중 흐림 | `features/diagnostics/*` | 진단 스토어 리듀서(흐림→교체), 크래시 배너 | TS-02~04 |

---

## 12. M5. 사용량 · 설정 · 마감

**출구 기준**: 시나리오 C (5시간 사용률 80% 경고 → 모델·effort 낮추기), 13장 성능 목표 측정 통과, 서명 없는 arm64 `.dmg` 설치 후 시나리오 A 수동 수행 (D10).

| ID | 태스크 | 핵심 파일 | 테스트 포인트 | PRD |
| --- | --- | --- | --- | --- |
| M5-01 | **사용량 스토어와 상태 바** — `rateLimit` 이벤트(마지막 수신 시각), 5시간·주간 `Meter`, 값 없음 상태("정상(여유 있음)" + 수신 시각), 기준(80%·95%) 색·알림, 한도 도달·overage 안내 | `stores/usage.mts`, `features/usage/{UsageLimitPopover,LimitBanner,OverageNotice}.tsx`, `components/ui/Meter.tsx` | 경고 판정 순수 함수, 값 없음/오래된 값 표시 | US-01·02·04 |
| M5-02 | **컨텍스트·비용** — `turn.end.usage`·`costUsd` 누적, ctx 사용률 게이지, `ContextCostPopover` | `features/usage/*` | 누적 리듀서 | US-03 |
| M5-03 | **알림과 Dock 배지** — 창 비활성 시 승인 대기·한도 경고 `Notification` + `app.dock.setBadge`, 클릭 시 승인 카드로 스크롤 | `main/notify.mts` | 비활성 조건 판정 | (PM-03 P1 앞당김 여부는 16장 D4) |
| M5-04 | **설정 화면** — `SettingsWindow`(⌘,), CLI 경로·버전·로그인(ST-01·02), 새 대화 기본값(ST-03, CF-06), 커밋 메시지 모델·규칙(ST-04, CM-04), Gitea 도메인, 보호 브랜치, 외관 | `features/settings/*`, `components/ui/{Select,Slider,NumberField,RadioGroup}.tsx` | 설정 스키마 검증 실패 시 필드 오류 | ST-01~04, CF-06 |
| M5-05 | **패키징 마감** — 앱 아이콘, `author`, Developer ID 서명 + `notarize`, x64 빌드(K4), M0-S7 결과로 SDK 바이너리 제외 여부(K5), 가짜 Agent Host 미포함 확인 | `electron-builder.yml`, `resources/` | `spctl --assess`, `codesign --verify --deep --strict`, fuses 읽기 | NFR |
| M5-06 | **성능 측정** — 첫 화면(`ready-to-show`까지), 첫 토큰 추가 지연(M0-S1 기준 대비), 1만 파일 트리, 메시지 1,000개 스크롤, 메모리(탭 20개 열고 닫은 뒤) | `e2e/perf/*.e2e.mts`, `docs/perf/M5-results.md` | 목표 미달 시 원인·조치 기록, 필요하면 버퍼 기간 사용 | PRD 8 |
| M5-07 | **릴리스 점검** — DS 16장 QA 전 화면, 5.2 기준, 시나리오 A~E 수동, 앱 종료 시 고아 프로세스 0개(`pgrep claude`·셸) | `docs/release/MVP-checklist.md` | — | NFR |

---

## 13. M6. P1 백로그

MVP 이후 사용 경험을 보고 우선순위를 다시 정합니다. 표시한 순서는 초기 제안입니다.

| 순서 | ID | 내용 | 비고 |
| --- | --- | --- | --- |
| 1 | CH-06 | 응답 중 입력 큐 표시 | M2-04에서 큐는 구현됨, UI만 |
| 2 | CH-07·08 | 서브에이전트 중첩, AskUserQuestion 선택지 UI | `parentToolUseId`는 M2-02에서 보존 |
| 3 | PM-03 | 승인 대기 macOS 알림 | M5-03에서 구현했다면 완료 처리 |
| 4 | GT-08·09·10·15 | pull, 브랜치 목록·전환, 커밋 기록, hunk stage | M4-04 파서 재사용 |
| 5 | TS-05·06·07 | 자동 재시작, 낡은 진단 감지, "Claude에게 고치게 하기" | 판정 순수 함수 |
| 6 | FM-05·06·07, ED-04·06 | ⌘P, 파일 생성·이름 변경·휴지통, 드래그 첨부, 이미지·마크다운 미리보기, 선택 영역 첨부 | |
| 7 | CH-10·15·16·17 | 경로 클릭, hook 결과 줄, `!`·`#` 모드, 권한 규칙·MCP 상태 | |
| 8 | SS-04·05·07, WS-04, CF-07 | 제목 변경, 검색, 보관, 프로젝트별 설정 기억, 1M 컨텍스트 | |
| 9 | US-05·06, ST-05·06, CM-07, TM-05·06, LY-05 | 대시보드(O5 차트 결정), compact 제안, 테마·글꼴, Co-Authored-By, 터미널 연동, 레이아웃 프리셋 | |
| — | P2 | FM-08, SK-05, SS-06, GT-11 | 사용 후 재검토 |

---

## 14. 요구사항 추적표

PRD P0 요구사항 전부가 태스크에 연결되어 있는지 확인하는 표입니다. 세부 계획을 쓸 때 이 표를 기준으로 누락을 점검합니다.

| 영역 | P0 요구사항 | 태스크 |
| --- | --- | --- |
| 워크스페이스 | WS-01·02·03 | M1-10 (WS-01은 M1-04 `dialog.openFolder` 포함) |
| 파일 | FM-01·02·03·04 | M1-11, M1-03(FM-02), M1-05(FM-03), M1-06(FM-04) |
| 에디터 | ED-01·02·03·05 | M1-12, M1-03 |
| 채팅 | CH-01·02·03·04·05·09 | M2-04, M2-08, M2-09, M2-11 |
| 채팅 (v0.2) | CH-11 · CH-12 · CH-13 · CH-14 | M2-12 · M4-06 · M4-08 · M3-06 |
| 대화 관리 | SS-01·02·03 | M3-01, M3-03 |
| 설정 바 | CF-01~05 · CF-06 | M2-11, M2-01 · M5-04 |
| 승인 | PM-01·02·04 | M2-05, M2-10 |
| 스킬 | SK-01~04 | M3-05 |
| 첨부 | UP-01~06 | M3-04 |
| Git | GT-01~07·12 · GT-13 · GT-14 | M4-01·02·03 · M4-04 · M2-05, M4-07 |
| 커밋 메시지 | CM-01~06 | M4-05 |
| PR | PR-01~07 | M4-09, M4-10 |
| 사용량 | US-01~04 | M5-01, M5-02 |
| 터미널 | TM-01~04 | M1-13 |
| 설정 | ST-01~04 | M2-13, M2-04, M5-04 |
| TS 진단 | TS-01~04 | M4.5-01~04 |
| 레이아웃 | LY-01~04 | M1-09 |
| 비기능 | 성능·안정성·보안·호환성·유지보수 (PRD 8) | M1-02, M1-03, M1-07, M2-02, M2-04, M5-05, M5-06, M5-07 |

---

## 15. 리스크 대응 계획

PRD 10장 리스크를 계획의 어느 지점에서 줄이는지 연결합니다.

| ID | 리스크 | 계획상 대응 | 확인 시점 | 발생 시 계획 변경 |
| --- | --- | --- | --- | --- |
| R1 | 구독 로그인 정책 | M0-S11 약관 확인, S1 기술 확인 | M0 종료 | M1 착수 전 사용자 결정 (API 키 전환 시 M2-04·M5-01 범위 변경) |
| R2 | 사용률 값 부재 | M0-S2 녹화, M5-01 값 없음 UI | M0, M5 | 없음 (설계에 반영됨) |
| R3 | SDK·CLI 변경 | SDK 정확 고정, 어댑터 격리(M2-02), fixture 회귀 테스트, CLI 버전 검사(M2-04) | 계속 | SDK 업그레이드는 fixture 재녹화 + 어댑터 테스트 통과 후 |
| R4 | thinking 동작 차이 | M0-S4 매트릭스 → `models.mts` | M0 | 없음 |
| R5 | hooks·MCP 무확인 실행 | M1-10 신뢰 확인 + 해시 재확인 | M1 | — |
| R6 | 메모리 | 가상 스크롤, 모델 dispose, 스크롤백·링 버퍼 제한, M5-06 측정 | M5 | 버퍼 기간 사용 |
| R7 | 에디터·Claude 동시 수정 | `expectedMtimeMs` 충돌 감지(M1-03·12) | M1 | — |
| **R8** (추가) | 이 기기의 FSEvents `EMFILE` (K2) | M1-05 폴링 전환 + 상태 표시 | M1 | — |
| **R9** (추가) | 1인 개발 일정 초과 | 버퍼 1주, 마일스톤 20% 초과 시 범위 재조정, M4 Git 명령을 M2와 병행 가능하게 분리 | 매 마일스톤 종료 | P0 → P1 강등 후보: CH-14, GT-13, CH-13 (사용자 승인 필요) |
| **R10** (추가) | TS 7 네이티브 LSP 성숙도 | M0-S10, tsserver 제공자를 대체 경로로 유지 | M0, M4.5 | TS 7 프로젝트도 번들 TS 6 tsserver로 대체 |

---

## 16. 문서 불일치와 선행 결정

계획을 쓰며 확인한 불일치와, 해당 태스크 착수 전에 정해야 할 결정입니다. 결정 후 원문 문서를 갱신합니다.

### 16.1 문서 갱신 필요 (M1-01에서 처리 — U1~U4·U6 완료 2026-09-23, U5 완료 M1-07, U7은 D1 확정 후)

| # | 불일치 | 조치 |
| --- | --- | --- |
| U1 | ARCH 2.1: `@vitejs/plugin-react` 6.1.x → 실제 `~5.2.0` (Vite 7 호환) | ARCH 2.1 표 수정, O6(React Compiler) 검토 기준도 5.2로 |
| U2 | ARCH 8.8: `no-unregistered-classes` → better-tailwindcss 4.x의 `no-unknown-classes` | ARCH 8.8 표 수정 |
| U3 | DS 15.5 "Radix UI 권장" ↔ ARCH O1 Base UI 채택 (이미 설치됨) | O1을 Base UI로 확정하고 DS 15.5 수정 |
| U4 | DS 15.1 토큰 파일 구조(`tokens.dark.css`, `base.css`) ↔ 실제 구조(`tokens.css`·`theme.css`·`a11y.css`, ARCH 8.2) | DS 15.1을 ARCH 8.2 구조로 수정 |
| U5 | ARCH 2.1 `@playwright/test`·`storybook`이 아직 미설치 | M1-07에서 설치 후 SETUP_PROGRESS에 기록 |
| U6 | ARCH 6장·`eslint.config.mts` 메시지는 아이콘 사전을 `theme/icons.mts`로 적었지만, `Icon` 컴포넌트(JSX)를 담으므로 `.tsx`여야 함 (`.mts`는 JSX 불가) | ARCH 6장과 ESLint 메시지를 `theme/icons.tsx`로 수정 |
| U8 | DS 11.17 Alert는 "아이콘 48px"인데 DS 9.2·ARCH 9.5는 아이콘 크기를 12·16·20으로 제한. macOS Alert의 48px은 앱 아이콘 | M1-08 `AlertDialog`는 아이콘 없이 구현. 앱 아이콘이 생기면(M5-05, K3) 48px 앱 아이콘으로 넣고 DS 11.17에 "앱 아이콘"으로 명시 |
| U7 | ARCH 3.2가 Workspace Host 책임에 "대화 목록"을 포함 (D1과 충돌) | D1 확정 후 ARCH 3.2 수정 |

### 16.2 착수 전 결정

| # | 질문 | 제안 | 결정 시점 |
| --- | --- | --- | --- |
| D1 | 대화 목록(`listSessions`)은 SDK 함수인데 ARCH 3.2는 Workspace Host 책임, ARCH 7.6은 SDK를 Agent Host로 제한 | **Agent Host로 이동**. SDK 격리 규칙을 지키고 JSONL 파서를 직접 만들지 않습니다. JSONL 사용량 집계(US-05, P1)만 Workspace Host에 남깁니다. ARCH 3.2 갱신 | M3 착수 전 |
| D2 | 앱 오류 코드 확장 (`TIMEOUT`, `FILE_CHANGED_EXTERNALLY`, `GIT_AUTH_FAILED` 등) | 태스크마다 `IpcErrorCode`에 추가하고, 코드 → 문구 매핑 표를 `renderer/lib/error-copy.mts` 한 곳에 둡니다 (DS 13) | M1-02 |
| D3 | 우클릭 메뉴 네이티브 여부 (ARCH O7) | 네이티브 (`Menu.popup`) | M1-11 |
| D4 | PM-03(승인 알림, P1)을 M5-03에서 함께 구현할지 | 경로가 US-02 경고 알림과 같아 **함께 구현** 권장 | M5 착수 전 |
| D5 | React Compiler 도입 (ARCH O6) | M2-08 성능 측정 결과로 결정. 1,000개 스크롤에서 프레임 드롭이 있으면 도입 | M2 |
| D6 | 세부 계획 파일 위치 | `docs/plans/M<n>-<이름>.md`, 스파이크 결과 `docs/spikes/`, ADR `docs/adr/` | M0 |
| D7 | IPC에서 파일 경로 표현 | `ProjectPath` = 프로젝트 루트 기준 POSIX 상대 경로. Renderer는 절대 경로를 모름 (M1-03). ARCH 7.5 브랜드 타입 설명에 추가 | M1-03 |
| D9 | **구독 로그인 약관 위험 (M0-S11 불합격)** | **결정 (2026-09-29): A. 구독 로그인 유지** — 비배포 개인 도구로 한정, 약관 해석 위험은 사용자가 부담. 계정을 쓰는 M0 스파이크(S1~S9, S12, S13) 실행 허용 ([ADR 0001](docs/adr/0001-subscription-login-terms.md)) | 해결 |
| D10 | 배포 형태 | **결정 (2026-09-29): 개인 용도.** Developer ID 서명·공증 없음, arm64 `.dmg`만 (x64 제외). M5-05·M5 출구 기준의 서명·공증 항목 삭제 | 해결 |
| D11 | Storybook | **결정 (2026-09-29): 제거.** `components/ui` 상태 확인은 단위·E2E 테스트와 목업 대조로 대신 (5.1 DoD의 Storybook 항목 삭제). I11은 해당 없음 | 해결 |
| D8 | 신뢰 강제 위치 | Main → Agent Host `trusted-roots` 제어 메시지, Agent Host가 `chat.start`에서 거부 (M1-10, M2-04). ARCH 3.2·4장에 추가 | M1-10 |

### 16.3 구현 중 발견

| # | 발견 | 조치 |
| --- | --- | --- |
| I1 | Host 핸들러가 값을 반환하는 구조로는 `FILE_CHANGED_EXTERNALLY` 같은 도메인 오류 코드를 낼 수 없음 (예외는 모두 `HANDLER_FAILED`) | `Handlers<M>`가 `IpcResult<output>`을 반환하도록 변경 (M1-03). ARCH 5.2에 반영 완료 |
| I2 | React StrictMode 이중 실행 시 `waitForPort` 리스너 두 개가 같은 포트를 받아, 정리된 쪽이 포트를 닫으면 남은 클라이언트가 멈춤 | Host별 FIFO 대기열로 포트를 한 곳에만 전달 (M1-02) |
| I3 | K2(FSEvents `EMFILE`)의 유력 원인: 전역 `core.fsmonitor=true`로 떠 있는 `git fsmonitor--daemon` 945개가 FSEvents 스트림을 소진. `git add`도 멈춤 | 이 저장소는 `core.fsmonitor=false`. 데몬 정리는 사용자 결정. M1-05 폴링 대체는 그대로 구현 |
| I5 | `electron-store`는 zod 스키마·쓰기 직렬화·손상 파일 백업 요구와 맞지 않아 `main/store.mts`를 node fs로 직접 구현 (Vitest에서 Electron 없이 테스트) | `electron-store` 의존성 제거 후보 (M5-05 패키징 정리 때) |
| I6 | zod 4의 `.partial()`은 빠진 키에도 `.default()` 값을 채워, 패치가 다른 필드를 기본값으로 덮어씀 | 패치는 키 검사 후 기존 값과 병합해 전체 스키마로 검증 (M1-04). 이후 패치 스키마 작성 시 동일 규칙 |
| I7 | 이 기기의 FSEvents 상태가 세션 중에도 바뀜: 같은 날 ① 정상, ② `subscribe` 동기 예외 "Error starting FSEvents stream", ③ 비동기 `EMFILE` 세 가지를 모두 관찰. 셋 다 폴링 전환으로 처리됨. 단 **구독은 성공했는데 이벤트가 오지 않는 경우**(RF1의 "조용히 멈춤")는 아직 감지하지 못함 | 실제 감시 테스트는 모드별 제한 시간(1초/2.5초)으로 검증. 후속: 앱 데이터 폴더의 점검용 파일로 FSEvents 생존 확인 후 폴링 전환 (사용자 프로젝트에는 쓰지 않음) — M1-11 또는 M5-04. 상태 바 "파일 감시: 폴링" 표시는 M1-09 |
| I8 | 전역 `core.fsmonitor=true`이면 앱이 여는 모든 저장소에서 `git status`가 fsmonitor 데몬을 띄우고, 이 기기에서는 멈추기도 함 (I3) | `runGit`이 항상 `-c core.fsmonitor=false`를 붙임 (M1-06). 사용자 저장소 설정은 바꾸지 않음. ARCH 12장 Git 실행 규칙에 반영 완료 |
| I9 | M1-05에서 넣은 `events?.attach(serveRpc(...))`가 `events`가 없는 Agent·PTY Host에서 `serveRpc` 호출 자체를 건너뜀 (옵셔널 체이닝은 인자 평가도 생략). 단위 테스트·Workspace만 본 수동 확인으로는 못 잡고 M1-07 스모크 E2E가 발견 | 서버 생성과 허브 연결을 분리. 함께 Host `ready` 보고 후에만 포트를 보내도록 감독자 수정 (프로덕션 빌드에서 Renderer가 Host보다 먼저 포트를 요청하는 경합 방지) |
| I10 | 재부팅 후(fsmonitor 데몬 948 → 5개) FSEvents가 정상화되자, 네이티브 감시가 방금 만든 루트 자신을 `create`(경로 `""`)로 보고함 | 감시기가 루트 경로 이벤트를 버림 (M1-07 중 수정). 네이티브 묶음 테스트는 정확한 배열이 아니라 포함 여부로 검증 |
| I11 | ~~(D11로 Storybook 제거, 해당 없음)~~ Storybook play 함수(interaction test)가 `verify`에서 실행되지 않음 — 브라우저에서 열어야만 돎. hover·눌림·포커스 고정에 `storybook-addon-pseudo-states` 10.6 추가 | **사용자 결정 필요**: `@storybook/addon-vitest`(또는 test-runner)는 Playwright Chromium(~150MB) 다운로드가 필요. 그전까지는 Browser pane에서 스토리별 수동 확인 (M1-08의 play 함수 20개 전부 PASS 확인, 2026-09-28) |
| I12 | Base UI `Menu.Trigger`는 pointerdown에 열려 Storybook 합성 클릭으로는 가끔 열리지 않음. 전환 관련 실패(시트 DOM 제거 지연, 토스트 opacity 0)의 **근본 원인은 검증에 쓴 Browser pane이 숨겨져 `document.hidden`이면 Chromium이 CSS 전환을 진행하지 않는 것** (컴포넌트 결함 아님). `RadioItem`은 기본적으로 선택 후 열린 채 유지 | 메뉴 테스트는 키보드(ArrowDown)로 열기, 시트는 `data-closed` 진입으로 검증. `MenuRadioItem`은 `closeOnClick` 기본 true (macOS 메뉴 동작). play 함수는 전환 완료 대신 `data-closed`·`data-ending-style` 같은 상태 속성으로 검증 |
| I13 | **Electron 기동이 간헐적으로 `app.whenReady()`에서 30초 이상 멈춤** → **원인 확정·해결 (2026-09-28)**. `sample`로 메인 스레드를 보니 `NSPersistentUIRestorer promptToIgnorePersistentStateWithCrashHistory` → `NSAlert runModal`: 개발·테스트 중 Electron을 강제 종료한 이력 때문에 macOS가 앱 준비 전에 "창을 다시 열까요?" 모달을 띄워 `finishLaunching`을 막음. 로그인 셸 가설은 틀렸음 | Main 최상단에서 `systemPreferences.setUserDefault("ApplePersistenceIgnoreState", "boolean", true)` (앱은 창·레이아웃을 config.json으로 직접 복원하므로 macOS 창 복원 불필요), E2E는 `-ApplePersistenceIgnoreState YES` 인자도 전달. 검증: SIGKILL 반복 기동 15/15 멈춤 → 10/10 47~59ms, E2E 48/48 통과. 셸 detached 실행은 올바른 방식이라 유지. 실사용자도 앱이 비정상 종료된 뒤에는 같은 모달을 겪었을 것 |
| I14 | 폴링 모드에서 새로 펼친 폴더의 첫 스냅숏이 펼친 직후 생긴 파일을 기준에 포함해 create를 놓침 (M1-05 결함, 개발 앱에서 발견) | 감시기 `track(dir)`: `fs.list` 전에 기준 스냅숏. 테스트 추가 |
| I15 | 저장소가 아닌 큰 폴더에서 `git check-ignore`가 stdin을 읽기 전에 끝나 `EPIPE` 미처리 → **Workspace Host 크래시** (1만 파일 E2E가 발견) | stdin error 무시(결과는 종료 콜백). 회귀 테스트가 수정 전 실패 확인 |
| I16 | 효과(effect)에서 `queryClient.clear()`하면 이미 시작한 조회가 사라져 트리가 "불러오는 중"에서 멈춤 | 프로젝트마다 QueryClient를 새로 만들고(`ProjectScope key=root`), 탐색기 초기화는 열기 흐름에서. 폴링 모드에서 1만 파일 폴더를 펼치면 2초마다 1만 번 lstat 하는 비용은 남음 (M5-04 성능 점검 대상) |
| I17 | `shiki` 전체 번들을 import하면 수백 개 언어·테마 청크가 생겨 Renderer 자산 14MB | `shiki/core` + 사용하는 17개 언어만 명시적 import → 4.8MB. Monaco 0.56은 `monaco-editor/editor/editor.api`·`editor.worker` 경로로 import (exports 맵) |
| I18 | M0-S10: TS 7 LSP는 진단을 **pull로만** 줌(push는 빈 배열), `workspaceDiagnostics` 미지원 | M4.5 TS 7 어댑터는 pull 방식. 프로젝트 전체 문제 목록 전략은 M4.5 착수 때 결정 ([docs/spikes/M0-results.md](docs/spikes/M0-results.md) 메모) |
| I19 | M4.5-02: TS 7 LSP 서버가 파일을 **직접 감시**하면, 부하가 클 때 늦게 도착한 디스크 이벤트가 열린 문서(편집 중 내용)를 디스크 내용으로 덮어 진단이 편집 전 상태로 돌아감 (전체 테스트에서 재현, 단독 실행은 통과) | 클라이언트가 `didChangeWatchedFiles`(dynamicRegistration)를 지원한다고 알려 서버 자체 감시를 끄고, Workspace 감시기 이벤트를 `filesChanged`로 전달. 편집이 멈춘 뒤 1초 후 한 번 더 pull |
| I4 | 경로 가드 허용 루트에 "앱 데이터 폴더"(ARCH 4.4)가 아직 없음. Workspace Host가 userData 경로를 모름 | 첨부(UP-03, M3)에서 Main이 Host 시작 시 경로를 전달하도록 추가 |

---

## 17. 참고 자료

**계획 방법론**

- [GitHub Spec Kit](https://github.com/github/spec-kit) · [Spec-driven development with AI (GitHub Blog)](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/) · [Diving Into Spec-Driven Development (Microsoft)](https://developer.microsoft.com/blog/spec-driven-development-spec-kit/)
- [Walking skeletons and tracer bullets (Jim Newbery)](https://tinnedfruit.com/list/20180815) · [Tracer bullets (Pragmatic Programmer 노트)](https://www.barbarianmeetscoding.com/notes/books/pragmatic-programmer/tracer-bullets/) · [Tracer Bullets: Keeping AI Slop Under Control](https://www.aihero.dev/tracer-bullets)
- [Rolling-wave planning (Wikipedia)](https://en.wikipedia.org/wiki/Rolling-wave_planning) · [Rolling wave planning: when and how (Plane)](https://plane.so/blog/rolling-wave-planning-in-project-management-when-and-how-to-use-it)
- [Spike Work in Agile (AgileHour)](https://www.agilehour.org/blog/spike-work-in-agile-how-teams-de-risk-delivery-without-losing-speed) · [Spikes in Agile (Agile Ambition)](https://www.agileambition.com/Essays/Spikes-In-Agile)
- [Architectural Decision Records](https://adr.github.io/) · [Nygard ADR 템플릿](https://github.com/joelparkerhenderson/architecture-decision-record/tree/main/locales/en/templates/decision-record-template-by-michael-nygard)
- [The Practical Test Pyramid (Martin Fowler)](https://martinfowler.com/articles/practical-test-pyramid.html) · [Scrum Guide — Definition of Done](https://scrumguides.org/scrum-guide.html)

**Electron 테스트**

- [Electron: Automated Testing](https://www.electronjs.org/docs/latest/tutorial/automated-testing) · [Playwright: Electron API](https://playwright.dev/docs/api/class-electron) · [Testing Electron apps with Playwright (Simon Willison)](https://til.simonwillison.net/electron/testing-electron-playwright)

**프로젝트 문서**: 기준 문서 표 참고. 기술 참고 자료는 [ELECTRON_ARCHITECTURE 16장](ELECTRON_ARCHITECTURE.md#16-참고-자료), [PRD 12장](PRD.md#12-참고-자료)에 있습니다.
