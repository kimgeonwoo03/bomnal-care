# 봄날 케어 웹

React Native Web / TypeScript / Expo Router 기반 로그인 없는 웹사이트입니다.
운영 주소: [bomnal-care-web.vercel.app](https://bomnal-care-web.vercel.app)

## 실행

Node.js 24 이상을 설치한 뒤 저장소 루트에서 실행합니다.

```sh
cd 웹
npm ci
npm start
```

운영 빌드와 로컬 미리보기:

```sh
npm run build:web
npm run preview
```

미리보기 주소는 `http://127.0.0.1:4173`입니다.

## Vercel 배포

GitHub에서 가져올 때 다음과 같이 설정합니다.

| 항목 | 값 |
| --- | --- |
| Repository | kimgeonwoo03/bomnal-care |
| Production Branch | main |
| Root Directory | 웹 |
| Framework Preset | Other |
| Install Command | npm ci |
| Build Command | npm run build:web |
| Output Directory | dist-web |

기존 `bomnal-care-web` Vercel 프로젝트를 이 GitHub 저장소에 연결할 경우에도 Root Directory를 `웹`으로 지정합니다.
CLI에서 배포하려면 **웹 폴더 안에서** 실행합니다.

```sh
npx vercel@latest login
npx vercel@latest link --project bomnal-care-web --scope gw100474-5332
npx vercel@latest deploy --prod --scope gw100474-5332
```

운영 도메인은 로그인 없이 접속할 수 있도록 유지합니다.
`vercel.json`에 SPA 경로 재접속 설정과 SQLite Web에 필요한 COOP·COEP 헤더가 포함되어 있습니다.
이 헤더가 없는 일반 정적 서버에서는 SQLite 초기화가 실패할 수 있으므로 제공된 미리보기 서버를 사용합니다.

## 저장 방식

업무 데이터는 해당 기기·브라우저의 OPFS에 SQLite로 저장됩니다.
백업·복원 보조 파일은 IndexedDB에 저장하며, 백업 파일을 다운로드하거나 선택하여 복원할 수 있습니다.
동일한 기기·브라우저·사이트 주소로 재접속하면 기존 기록을 다시 불러옵니다.
시크릿 모드 종료나 사이트 데이터 삭제 시에는 기록이 사라질 수 있습니다.
앱·다른 브라우저·다른 기기와 자동 동기화되지 않으므로 데이터 이동에는 백업·복원을 사용합니다.

현재 웹은 사이트 파일을 최초로 불러올 인터넷 연결이 필요합니다. 서비스 워커 기반 오프라인 재접속은 제공하지 않습니다.
업무 데이터 처리에는 외부 API를 사용하지 않습니다.

## 검증

```sh
npm run typecheck
npm run lint
npm test
npm run build:web
```

앱 버전은 저장소의 [앱 폴더](../앱/)에서 관리합니다. 두 프로젝트의 공통 기능 변경은 각각 반영해야 합니다.
