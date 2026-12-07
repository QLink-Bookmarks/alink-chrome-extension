# ALink 크롬 익스텐션 작업 지침

계획은 한국어로 작성한다. 사용자 결정과 확정 요구사항이 이 문서보다 우선한다.

## 기술과 구조

- 데스크톱 크롬 계열을 대상으로 WXT(Manifest V3), React 19, TypeScript strict, Tailwind 4, TanStack Query를 사용한다. 패키지와 스크립트는 Bun으로 실행하고, 확인한 안정 버전을 고정하며, `bun.lock`만 유지한다.
- `src/entrypoints`는 진입점별 초기화와 화면 조합을 맡는다. 기능은 `src/features/{domain}`, 공유 UI는 `src/components/ui`, 공통 로직은 `src/lib`, provider는 `src/providers`에 둔다.
- 파일은 kebab-case, 컴포넌트는 PascalCase, 함수와 변수는 camelCase를 쓴다. 이벤트 구현에는 `handle`, 이벤트 props에는 `on` 접두사를 쓴다.
- 서버 상태는 기능별 TanStack Query 훅으로 관리한다. 조회는 `use{Domain}Query`, 변경은 `use{Action}{Domain}Mutation`으로 이름을 붙인다.

## 권한과 보안

- 권한은 [권한 표](references/permissions.md)의 목록으로 고정한다. 추가·확대는 사용자 승인 후 표, manifest와 `scripts/check-bundle.ts`의 허용 목록을 함께 바꾼다.
- 인증 토큰은 background 메모리에서만 다룬다. 세션과 메시지 경계는 [인증](references/auth.md)을 따른다. 원격 코드를 실행하거나 페이지에서 읽은 값을 HTML로 삽입하지 않는다.
- 링크를 저장할 때 페이지에서 얻은 정보는 URL과 제목만 서버로 보낸다. 공개 저장소에는 AWS 식별자와 내부 정보를 기록하지 않는다.
- 페이지에 주입되는 코드를 바꾸는 PR은 열기 전에 보안 리뷰를 받고 결과를 PR 본문에 남긴다.

## 페이지 격리와 성능

- content UI와 포털을 Shadow DOM 안에 두고 페이지에 전역 CSS를 넣지 않는다. 크기는 px 기준으로 맞춘다. 페이지 단축키를 가로채지 않고 전체화면에서는 메이트를 숨긴다. [페이지 격리](references/page-isolation.md)
- 페이지를 열 때 content script가 네트워크를 호출하지 않는다. 문서가 숨겨지면 프레임 타이머를 멈추고 동작 줄이기 설정에서는 대기 애니메이션을 재생하지 않는다.

## 메이트와 문구

- 메이트 프레임 번호는 manifest에서 읽는다. 같은 형식으로 제공된 새 메이트도 같은 방식으로 읽는다. [메이트 재생과 번들 규칙](references/mate-states.md)을 따른다.
- 제품 안 이름은 “링크 메이트”다. 한국어 제품 문구는 사용자가 정하며 에이전트는 후보를 제안한다.

## 번들과 검증

- 스프라이트는 카탈로그, 아틀라스, manifest, 배지 아이콘만 번들에 싣는다. 스토어 빌드에서 `dev-` 진입점을 제외하고 `bun run check:bundle`로 확인한다.
- 공유 컴포넌트와 생성 토큰을 먼저 사용한다. 회색·핑크·블루 강조색과 라이트·다크를 확인한다.
- `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun run test:unit`, Chromium 설치, `bun run build:e2e`, `bun run build:dev`, `bun run build`, `bun run check:bundle`, `bun run test:e2e`를 순서대로 실행한다. CI는 이 순서를 한 job에서 실행한다. `bun run tokens:check`는 로컬에서 실행한다.
- Vitest는 순수 로직과 컴포넌트 동작, Playwright는 익스텐션을 실은 흐름을 확인한다. 실제 사이트 기준과 증거 위치는 [테스트 기준](references/test-criteria.md)을 따른다.

## 참고 문서

- `references/`에는 코드만으로 알기 어려운 규칙, 불변 조건, 실행 컨텍스트 사이의 경계, 계약과 그 이유만 둔다.
- 화면 구성, 흐름, 상태, 크기, 색, 타이밍, 문구와 타입에 있는 요청 필드는 코드와 테스트에 둔다. 작업별 테스트 기준은 이슈 본문에 쓴다.
- 규칙이나 경계가 바뀔 때만 참고 문서를 갱신한다. 기능만 추가하는 PR에서는 `references/`를 수정하지 않는다.

## channel 규칙의 적용 범위

원본은 `alink-channel/AGENTS.md`와 `PRODUCT.md`다. 구조, 쿼리 훅 이름, 토큰, 접근성, 검증 원칙을 적용한다. Expo Router는 WXT 진입점으로, React Native primitives는 semantic HTML로, NativeWind는 Tailwind 4로 대체한다. SecureStore에 해당하는 상태는 background 메모리와 `chrome.storage`의 보안 규칙에 따라 다룬다. Safe area, ScrollView, expo-image, Platform, Storybook, iOS 시뮬레이터 규칙은 적용 범위 밖이다. 작업 흐름과 디자인 후보는 channel issue-workflow를 따르고, 뷰포트는 데스크톱 크롬에서 확인한다.
