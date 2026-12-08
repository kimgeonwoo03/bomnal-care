# 로고와 시작 화면

참고 자료: `stitch_beauty_salon_pos_crm (2).zip`의 `_1/screen.png`, `_2/screen.png`.
첨부 HTML은 디자인 참고로만 읽었으며 외부 스크립트·폰트·이미지를 앱에 연결하지 않습니다.

## 적용

- 표시 이름: 봄날 케어 앤 뷰티. 앱 식별용 slug/scheme과 SQLite 파일명은 유지합니다.
- `assets/brand/logo.png`: 제공한 로고 원본을 앱에 포함합니다.
- `assets/icon.png`: 1024×1024 불투명 기본/iOS 아이콘.
- `assets/android-icon-foreground.png`: Android 마스크에 대응하는 투명 전경.
- `assets/android-icon-monochrome.png`: 심볼·점·곡선으로 구성한 테마 아이콘.
- `assets/splash-icon.png`: 네이티브 시작 화면. `expo-splash-screen` 설정 플러그인을 사용합니다.
- `StartupScreen.tsx`: React Native Animated로 등장·부유·빛 맥동·회전·진행 표시·퇴장 효과를 구성합니다.

네이티브 화면은 로컬 로고를 읽고 첫 레이아웃을 마칠 때 숨깁니다.
DB 열기 → 마이그레이션 → 준비 완료를 실제 초기화 단계와 연결합니다. 시간으로 가짜 완료율을 만들지 않습니다.
기본 약 1.1초의 짧은 등장 효과가 끝나고 DB 준비가 성공하면 화면을 전환합니다.
DB가 늦으면 계속 기다리며, 오류가 나면 내용과 다시 시도 버튼을 표시합니다.
화면을 벗어날 때 애니메이션·타이머·접근성 구독을 정리하고, 기기의 동작 줄이기 설정을 반영합니다.

현재 기능에 맞춰 참고 화면의 동기화/암호화 문구를 `기기 내 저장 · 오프라인 사용`으로 바꿨습니다.
버전은 앱 설정의 실제 버전을 표시합니다.

## 검증

- TypeScript, ESLint 통과.
- 기존 SQLite/서비스 자동 테스트 92개 통과.
- Android·iOS JS/Hermes 번들 생성 성공. 로고가 두 번들에 포함됩니다.
- 기본 아이콘 1024×1024, 전체 픽셀 불투명 여부 확인.
- Expo 공개 설정에서 아이콘·splash 플러그인·SDK 58 패키지 설정 확인.

JS 번들 검증은 설치 앱 실행 검증이 아닙니다.
Expo Go에서는 React Native 시작 화면을 확인할 수 있지만, 홈 화면의 앱 아이콘과 최종 네이티브 splash는 새로 빌드한 설치 앱에서 확인해야 합니다.
실기기에서 콜드 스타트, 작은 화면/큰 글씨, DB 준비 실패 후 재시도, 동작 줄이기 설정을 추가 확인합니다.
