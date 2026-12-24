# 패키징 (M5-05)

개인용 도구라 Developer ID 서명·공증과 x64 빌드는 하지 않습니다 (16장 D10·D11, 2026-09-29 결정).

## 만들기

```bash
npm run dist:mac
```

결과: `dist/Claude ADE-<버전>-arm64.dmg` (Apple Silicon 전용, 약 225MB)

## 설정 요약 (`electron-builder.yml`)

| 항목 | 값 | 이유 |
| --- | --- | --- |
| 대상 | dmg · arm64 | x64 빌드 안 함 |
| 서명 | ad-hoc (`identity: "-"`) | Apple Silicon은 서명이 깨진 앱을 실행하지 않음 (fuse·asar 수정 뒤 다시 서명) |
| hardened runtime | 끔 | ad-hoc 서명 + hardened runtime이면 라이브러리 검증 때문에 네이티브 모듈(node-pty·@parcel/watcher) 로드가 막힘 |
| 공증 | 안 함 | Developer ID 없음 |
| 아이콘 | `resources/icon.png` (1024px) | `npx tsx scripts/make-icon.mts`로 다시 만들 수 있음 |
| SDK 번들 CLI (K5) | 포함 (약 207MB) | 사용자 `claude`를 찾지 못할 때의 대체 경로 (M0-S7). 빼면 앱이 약 300MB로 줄어듦 |

## 처음 열 때

ad-hoc 서명이라 Gatekeeper가 "확인되지 않은 개발자" 경고를 띄웁니다. Finder에서 앱을 **우클릭 → 열기**로 한 번 열거나, 터미널에서 격리 속성을 지웁니다.

```bash
xattr -dr com.apple.quarantine "/Applications/Claude ADE.app"
```

## 확인 결과 (2026-09-29)

- `codesign --verify --deep --strict` 통과, `Signature=adhoc`
- fuse: RunAsNode·NODE_OPTIONS·inspect 인자 끔, asar 무결성 검사·asar에서만 로드 켬
- `app.asar`에 가짜 Agent Host(`fakeQuery`)·E2E 알림 기록 코드 없음
- 패키지 앱 실행 → Main + Agent·Workspace·PTY Host 3개 시작, 종료 후 남은 프로세스 0개
- 수동 확인 필요: 프로젝트 열기 → 터미널(node-pty)·파일 감시(@parcel/watcher) 동작 (M5-07 릴리스 점검에서)
