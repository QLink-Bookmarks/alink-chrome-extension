# 인증

## 1. 방식

방법 A에서 웹과 익스텐션은 같은 Chrome 프로필의 웹 세션을 공유한다. Background의 `POST /api/auth/token/refresh/web` 요청에는 브라우저가 HttpOnly 쿠키를 싣고 갱신 응답의 새 쿠키를 저장한다. 서버는 같은 쿠키로 요청이 겹치면 1분 유예 동안 최신 쿠키를 돌려준다. 개발 서버에서 동시 갱신이 웹 세션을 끊으면 방법 B인 익스텐션 전용 세션으로 바꿀지 사용자 결정을 받는다.

## 2. 구성

| 빌드                | `WXT_API_BASE_URL`                | 익스텐션 ID                        |
| ------------------- | --------------------------------- | ---------------------------------- |
| `bun run build`     | `https://api.archivelink.app`     | 스토어 등록 시 할당                |
| `bun run build:dev` | `https://dev.api.archivelink.app` | `obnlnmdeecgcafhkdcgkidhgjhmaleik` |
| `bun run build:e2e` | `http://localhost:43173`          | 개발 빌드와 동일                   |

Manifest의 `host_permissions`는 API 주소에서 만든다. 개발과 e2e는 manifest의 공개 키로 ID를 고정한다. ID가 바뀌면 개발 서버의 `http.cors.extensionIds`에 새 ID를 반영해 배포한다. 스토어 ID는 스토어 항목을 만든 뒤 운영 서버의 목록에 넣는다.

## 3. 상태와 전이

| 현재 상태    | 갱신 성공                                  | 인증 실패            | 일시 오류                   |
| ------------ | ------------------------------------------ | -------------------- | --------------------------- |
| `checking`   | `signed-in`                                | 지운 뒤 `signed-out` | `checking` 및 `checkFailed` |
| `signed-in`  | 같은 계정은 유지, 다른 계정은 지운 뒤 변경 | 지운 뒤 `signed-out` | `signed-in` 유지            |
| `signed-out` | `signed-in`                                | `signed-out` 유지    | `signed-out` 유지           |

인증 실패는 401 및 `AUTH_401_*` 응답이다. 네트워크, 시간 초과, CORS·CSRF, 요청자 헤더 거절, 서버 오류, 토큰이나 필수 클레임이 없는 갱신 응답은 일시 오류로 처리한다.

## 4. 갱신 시점

갱신은 background에서 하나의 요청으로 합친다. 만료 시각은 응답 시각에 JWT의 `exp - iat`를 더해 계산한다.

- 상태 조회는 만료 기한 뒤에 들어올 때 백그라운드에서 확인한다. 최초 확인에서 일시 오류가 났으면 30초, 로그인 안 된 상태에서는 1분 뒤의 조회에 확인한다.
- `fresh: true` 사용자 요청은 확인 중이거나 로그인 안 된 상태에서 즉시 확인한다. 이 요청 사이에는 5초 간격을 적용한다.
- 인증이 필요한 일반 API는 메모리 토큰이 없거나 만료가 60초 이내면 먼저 갱신한다. 인증 오류를 받으면 새 토큰으로 한 번 재시도한다.
- 갱신과 로그아웃은 대기자에게 15초 제한을 적용한다. 요청은 브라우저의 쿠키 갱신을 위해 계속 진행한다. 세대가 바뀌면 늦게 도착한 갱신이나 이전 계정의 API 응답을 버린다.

## 5. 워커와 브라우저 재시작

서비스 워커 재시작 때 `storage.session`의 `authSession`에서 상태, 계정, 세대, 확인 기한, 마지막 시도 시각을 되살린다. 초기화 자체에서 상태 변화 알림을 보내지 않는다. 토큰은 워커와 함께 사라져 다음 인증 API가 갱신한다. 브라우저를 다시 열거나 확장을 다시 로드하면 `checking`에서 다시 시작한다.

## 6. 사용 API

Content, popup, options는 `auth/get-state`와 `auth/changed`를 쓴다. `useAuthState()`는 `{ status, checkFailed, recheck }`를 돌려준다. 알림은 탭의 content script와 열린 익스텐션 페이지에 전달한다. 런타임 메시지 라우터는 익스텐션 ID와 등록된 타입을 확인하며, API 호출 메시지는 기능별로 등록한다.

Background에서는 `getAuthState()`, `whenAuthSettled()`, `onAuthChange((next, prev) => …)`, `registerUserDataCleaner(name, clean)`, `signOut()`과 `apiRequest<T>()`를 쓴다. API 클라이언트는 모든 요청에 `Alink-Requester: extension`을 붙이고 `AuthRequiredError`, `ApiNetworkError`, `ApiHttpError`로 실패를 전달한다.

## 7. 사용자 데이터 지우기

로그아웃, 세션 만료, 계정 변경은 세대를 올리고 메모리 토큰을 비운 뒤 등록한 지우기를 각각 실행한다. 서버에서 받은 사용자 데이터를 저장하는 기능은 키, 메모리 데이터와 진행 중인 작업의 정리를 등록한다. 지우기가 끝나면 새 상태와 세대를 알린다. `useAuthState()`는 로그인 상태를 벗어나거나 세대가 달라지면 화면의 TanStack Query 캐시를 비운다. 테마와 메이트 선택 같은 기기 설정은 정리 대상에서 제외한다.

## 8. 보안 경계

토큰은 background 메모리에 둔다. `authSession` 저장소 키는 background의 `auth-storage.ts`에서 다룬다. 화면에 보내는 상태와 알림에는 상태, 세대와 확인 실패 여부만 넣는다. 토큰, 쿠키, 계정 ID와 서버 오류 본문은 메시지 및 로그에서 제외한다. 개발 확인 화면은 계정별로 붙인 임시 이름만 표시한다.

ESLint는 일반 진입점과 공유 코드에서 `background` 모듈 및 `src/lib/api`를 가져오는 것을 막는다. 익스텐션 e2e는 스토어 빌드의 background 밖에서 갱신·로그아웃 주소와 CSRF 헤더 이름을, background 안에서 로컬 주소와 개발용 메시지 이름을 검사한다.

## 9. 알려진 한계

- 웹 로그아웃은 다음 확인에 반영된다. 인증을 확인하는 사용이 이어질 때 반영까지 액세스 토큰 수명인 최대 15분이 걸릴 수 있다.
- 워커가 응답 헤더를 받기 전에 내려가면 브라우저에 이전 쿠키가 남을 수 있다.
- 웹 로그아웃 API가 실패하면 웹 세션과 익스텐션의 로그인은 유지된다. 로그아웃 전에 발급된 액세스 토큰은 만료까지 서버에서 받아들일 수 있다.
- 사용자가 Chrome 사이트 액세스 설정에서 API 호스트를 막으면 로그인 확인이 실패할 수 있다.
- 익스텐션 로그아웃은 같은 프로필의 웹 세션도 종료한다.

## 10. 시험 방법

`bun run test:unit`으로 전이와 API 계약을 확인한다. `bun run build:e2e`, `bun run build:dev`, `bun run build` 이후 `bun run test:e2e`로 Chrome과 모의 서버를 사용한다. 여러 작업 트리에서 동시에 시험할 때는 `E2E_MOCK_PORT`를 빌드와 테스트에 같은 값으로 지정한다.

개발 서버에서는 로그인된 같은 프로필에 개발 익스텐션을 실어 갱신 성공, 쿠키 회전, 웹과의 동시 갱신과 웹 로그인 유지를 확인한다. 허용되지 않은 출처의 응답, 요청자 헤더의 API 도달 여부와 Chrome 확장 세부정보의 권한 문구도 확인한다. 출시 전에 스토어 ID를 사용해 운영 API에 `Alink-Requester: extension` 요청이 도달하는지 확인한다.

2026-12-04 개발 서버에서 허용된 개발 익스텐션 출처는 사전 요청에 200, 허용 목록에 없는 익스텐션 출처는 403을 받았다. `Alink-Requester: extension`을 붙인 익스텐션 갱신은 인증 API에 도달했다. Chrome 확장 세부정보의 권한 문구는 API 호스트를 넣기 전후에 같았다. 실제 서버의 쿠키 회전과 동시 갱신 검증은 개발 프로필의 로그인 복구를 기다린다.

macOS에서는 테스트 프로필을 로그인할 때와 Playwright 검증을 실행할 때 같은 키체인 설정을 사용한다. 로그인 창은 `--use-mock-keychain --password-store=basic`으로 열고, 이후 검증은 Playwright의 기본 옵션으로 같은 프로필을 연다. 로그인 창에서 시스템 키체인을 쓰면 Playwright가 저장된 쿠키를 복호화하지 못해 Chrome이 쿠키를 제거한다. 이 동작은 임시 프로필에서 재현했다. 확인 기록에는 쿠키의 존재 여부와 이름만 남긴다.

웹 로그아웃 뒤 익스텐션 갱신과 사용자 데이터 정리는 모의 서버 e2e에서 확인했다. 개발 프로필의 로그인을 유지하기 위해 실제 개발 서버에서의 로그아웃, 정리와 이전 액세스 토큰 만료 확인은 남겨 두었다. 실제 로그아웃은 해당 프로필을 사용하는 검증이 모두 끝난 뒤 진행한다.
