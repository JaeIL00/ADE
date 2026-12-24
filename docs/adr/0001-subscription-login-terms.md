# 0001. 구독 로그인(claude.ai)으로 Agent SDK를 쓰는 것의 약관 위험

| 항목 | 내용 |
| --- | --- |
| 상태 | **결정됨 — A (2026-09-29)** |
| 날짜 | 2026-09-28 |
| 관련 | M0-S11, PRD R1·4.6, ARCH 4.6, M2 전체 |

## 맥락

PRD는 "사용자가 설치·로그인한 Claude Code(구독 계정)를 Agent SDK로 구동하고, 앱은 API 키를 다루지 않는다"(4.6, `ANTHROPIC_API_KEY` 주입 금지)를 전제로 합니다. S11에서 2026-09-28 기준 공식 문서를 확인했습니다.

- **Agent SDK 개요** (code.claude.com/docs/en/agent-sdk/overview): "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods … instead." 또한 SDK 사용은 Commercial Terms의 적용을 받는다고 명시.
- **소비자 약관** (anthropic.com/legal/consumer-terms, 2025-10-08 시행): API 키를 쓰거나 Anthropic이 명시적으로 허용한 경우를 제외하고 봇·스크립트 등 자동화된 방식으로 서비스에 접속하지 못함.

이 앱은 **배포하지 않는 개인 도구**이고 본인 계정으로 로그인한 `claude` CLI를 구동합니다. 문서는 "제3자 개발자가 제품에서 claude.ai 로그인을 제공"하는 경우를 금지하며, 본인이 쓰는 비배포 개인 도구에 대한 명시적 허용·금지 문구는 없습니다. **허용 범위라고 확인되지 않았으므로 S11 합격 기준("개인 PC·본인 계정 사용이 허용 범위")을 충족하지 못했습니다.**

## 선택지

| # | 방향 | 장점 | 단점·위험 |
| --- | --- | --- | --- |
| A | 현행 유지: 본인 구독 로그인 + SDK, 비배포 개인 사용으로 한정 | 설계 변경 없음, 구독 한도 사용 | 약관 해석 위험을 사용자가 부담 (계정 제재 가능성). 문서 문구와 긴장 관계 |
| B | API 키 인증으로 전환 (Console 키, 사용량 과금) | 문서가 권장하는 방식, 약관 위험 해소 | PRD 4.6·ARCH 4.6 뒤집기(키 저장·주입 설계 필요: 키체인), 토큰 과금, 사용량 표시(US-*)를 API 기준으로 재설계 |
| C | A와 B 둘 다 지원 (설정에서 선택, 기본 B) | 사용자가 선택 | 구현·테스트 두 배 |
| D | Anthropic에 사용 승인 문의 후 A | 명확 | 응답 시간 불확실, M2 지연 |

## 결정

**A. 현행 유지** (2026-09-29, 사용자). 본인이 로그인한 `claude` CLI를 Agent SDK로 구동하고 앱은 API 키를 다루지 않습니다. 비배포 개인 도구로만 사용하며, 약관 해석 위험은 사용자가 부담합니다.

## 결과

- PRD 4.6·ARCH 4.6 그대로 유지 (`ANTHROPIC_API_KEY` 주입 금지, `--bare` 금지)
- M0-S1~S9·S12·S13: 본인 계정으로 실행 허용 (구독 한도 소량 사용)
- M2 착수 가능. M2-02 `toSdkOptions`는 구독 인증 기준, M5 사용량(US-*)은 구독 한도(rateLimit) 기준
