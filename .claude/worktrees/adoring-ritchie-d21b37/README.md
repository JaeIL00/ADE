# Claude ADE

Claude Code 데스크톱 개발 환경 (Electron, macOS Apple Silicon 전용)

## 요구 사항

- macOS 13 이상, Apple Silicon (arm64)
- Node.js 22 이상

```bash
npm install
```

## 개발

```bash
npm run dev
```

## macOS 패키지 만들기

### dmg (배포용)

```bash
npm run dist:mac
```

- 결과: `dist/Claude ADE-<버전>-arm64.dmg` (약 225MB)
- ad-hoc 서명(`identity: "-"`), 공증 없음, arm64만 빌드

### .app만 (설치 파일 없이 빠르게 확인)

```bash
npm run pack
```

- 결과: `dist/mac-arm64/Claude ADE.app`
- 서명 자동 탐색까지 끄려면 `npm run pack:local`

### 처음 열 때

ad-hoc 서명이라 Gatekeeper가 "확인되지 않은 개발자" 경고를 띄웁니다. Finder에서 앱을 **우클릭 → 열기**로 한 번 열거나, 격리 속성을 지웁니다.

```bash
xattr -dr com.apple.quarantine "/Applications/Claude ADE.app"
```

패키징 설정과 확인 결과는 [docs/release/packaging.md](docs/release/packaging.md)에 있습니다.

## 검증

```bash
npm run verify
```

typecheck · lint · format · 단위 테스트 · 빌드 · 가짜 Agent Host 미포함 검사를 한 번에 실행합니다. E2E는 `npm run e2e`.
