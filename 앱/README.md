# 봄날 케어 모바일 앱

React Native / TypeScript / Expo SDK 58 기반 Android·iOS 앱입니다.
고객·예약·금액권·미수·매출은 단말기 SQLite에 저장하며, 업무 기능은 외부 API 없이 동작합니다.

## 실행

Node.js 24 이상을 설치한 뒤 저장소 루트에서 실행합니다.

```sh
cd 앱
npm ci
npm start
```

Expo Go SDK 58에서 QR 코드를 열거나 다음 명령으로 실행합니다.

```sh
npm run android
npm run ios
```

iOS 시뮬레이터 실행은 macOS가 필요합니다. Android·iPhone 실기기는 Expo Go로 연결할 수 있습니다.
개발 서버 연결에는 네트워크가 필요하며, 독립 설치 앱은 개발 서버 없이 실행됩니다.

## Android APK 빌드

기존 Expo 프로젝트 `noru03/salon-pos`와 Android 패키지 `com.bomnalcare.salonpos`를 유지합니다.
해당 프로젝트 권한이 있는 Expo 계정으로 로그인한 뒤 빌드합니다.

```sh
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

`eas.json`의 preview 프로필은 직접 설치할 수 있는 APK를 생성합니다.
서명 키와 인증 정보는 GitHub에 포함하지 않습니다.

## 검증

```sh
npm run typecheck
npm run lint
npm test
```

`src/domain` / `src/application` / `src/infrastructure` / `src/presentation` / `src/app`으로 계층을 구분합니다.
업무 처리와 데이터베이스 검증 테스트는 `tests/`, 세부 변경 이력과 확인 절차는 `docs/`에 있습니다.
웹 버전은 저장소의 [웹 폴더](../웹/)에서 관리합니다. 두 프로젝트의 공통 기능 변경은 각각 반영해야 합니다.
