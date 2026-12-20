# ArcaLinki Mate

ArcaLinki의 데스크톱 크롬 익스텐션이다. 개발에는 Bun과 Node.js 24가 필요하다. Bun 버전은 `package.json`의 `packageManager`를 따른다.

## 시작

```sh
bun install
bun run dev
```

`bun run dev`는 개발 빌드를 실은 크롬을 띄운다. 개발 서버 없이 올리려면 `bun run build:dev`를 실행하고, `chrome://extensions`에서 개발자 모드를 켠 뒤 “압축해제된 확장 프로그램을 로드”로 `.output/chrome-mv3-development`를 고른다.

`bun run build`의 스토어용 출력은 `.output/chrome-mv3-production`에 있다.
익스텐션은 한국어(`ko`)만 제공하며, 크롬의 표시 언어와 관계없이 이름과 설명이 한국어로 표시된다.

## 개발용 미리보기

개발 또는 e2e 빌드를 올린 뒤 `chrome://extensions`에서 익스텐션 ID를 확인한다.
`chrome-extension://<ID>/dev-preview.html`에서 기본 컴포넌트와 스프라이트를 보고,
`chrome-extension://<ID>/dev-isolation.html`에서 페이지 스타일과 키 입력이 Shadow DOM과 어떻게 상호작용하는지 확인한다.

## 검사

```sh
bun run typecheck
bun run lint
bun run format:check
bun run test:unit
bunx playwright install chromium
bun run build:e2e
bun run build:dev
bun run build
bun run check:bundle
bun run zip
bun run test:e2e
```

GitHub CI는 위 검사를 한 job에서 순서대로 실행한다. 브랜치 이름은 별도 워크플로에서 검사한다.

Playwright는 Chromium에 개발, e2e 및 스토어 빌드를 각각 실어 확인한다. Linux에서 Chromium 시스템 의존성도 설치할 때는 `bunx playwright install --with-deps chromium`을 실행한다.

## 스토어 배포

1. 업데이트할 때는 `package.json`의 `version`을 게시된 버전보다 올린다.
2. `bun run zip`으로 운영 빌드를 만들고 `.output/arcalinki-chrome-extension-<version>-chrome.zip`을 검사한다.
3. Chrome 웹 스토어 대시보드의 같은 항목에 검사한 ZIP을 업로드한다.
4. 대시보드에서 심사를 제출한다.

## 디자인 토큰

기본 입력은 형제 `../alink-channel`이다. 다른 경로에는 `--channel <경로>`를 쓴다.

```sh
bun run tokens:generate
bun run tokens:check
```

로컬에서 `bun run tokens:check`로 생성 결과를 확인하고 생성된 토큰을 함께 커밋한다. Tailwind 버전을 올리면 `bun run shadow:generate`로 Shadow 스타일의 CSS 속성 초기값도 갱신한다.

## 메이트 스프라이트

```sh
bun run sync-mates --package <패키지 폴더>
```

동기화한 `public/mates/`와 `references/mate-sprite/`를 함께 커밋한다. 파일 목록과 재생 규칙은 [메이트 상태](references/mate-states.md)를 따른다.
동기화할 때 준(`jun`)과 민(`min`)의 표시 이름과 ID를 적용한다.
