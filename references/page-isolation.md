# 페이지 격리

## 호스트

- `alink-mate`를 `document.documentElement`의 마지막 자식으로 붙인다. 호스트의 크기는 0이며, 고정 위치와 `z-index: 2147483647`을 인라인 `!important`로 지정한다. 빈 호스트의 포인터 이벤트를 꺼 둔다.
- content script는 최상위 프레임에만 실행된다. 실제 페이지의 Shadow 루트는 `closed`이고 격리 확인 페이지는 측정을 위해 `open`을 사용한다.
- 메이트 UI는 전체화면에서 숨긴다. `chrome://`, 크롬 웹스토어, 새 탭, PDF 뷰어, `view-source:`, 권한을 받지 않은 `file://`에서는 페이지 주입 대신 툴바 팝업을 사용한다.

## 스타일과 이벤트

- Shadow 안에 번들에 포함된 `<style>`을 붙인다. 루트의 `data-alink-root`에서 토큰을 다시 선언하고 `data-theme`과 `data-accent`를 적용한다. Tailwind `@property` 초기값은 생성된 일반 CSS 선언으로 제공한다.
- Shadow 안쪽 루트는 `all: initial`로 호스트에서 상속되는 스타일을 초기화하고 `display: block`, 글자 방향, 글꼴, 크기, 줄 간격, 글자색과 줄바꿈 규칙을 지정한다. 페이지에서 호스트에 적용한 자간, 글자 굵기, 대소문자 변환과 기울임이 Shadow 안으로 이어지지 않는다.
- 크기 단위는 px를 사용하며 스토어 번들이 rem을 쓰면 검사가 실패한다. 글꼴은 설치된 Pretendard, Apple SD Gothic Neo, Noto Sans KR 등의 시스템 글꼴을 사용한다. 웹폰트는 싣지 않는다.
- 포털은 Shadow 내부에서만 연다. 바깥 클릭은 `event.composedPath()`에 대상 요소가 있는지로 판단한다.
- 메이트 띠가 보이는 동안은 띠가 덮은 영역의 누름을 받는다. 띠가 숨겨지면 같은 영역의 누름이 페이지로 간다.
- Shadow 내부의 `keydown`, `keyup`, `keypress`는 경계 밖으로 버블링되지 않는다. 페이지가 `document`나 `window`의 캡처 단계에서 등록한 리스너에는 이벤트가 도착한다. 저장 폼의 제목·메모·액션을 입력할 때 발생하는 키 입력, 입력 및 조합 이벤트에도 이 캡처 단계의 한계가 적용된다.
- `window`의 키 리스너는 두 가지로 제한한다. 활동 감지 리스너는 캡처 단계에서 입력 시각을 기록한다. 메이트가 잠들었거나 깜박일 때만 기상 또는 깜박임 중단을 한 번 예약한다. Esc 리스너는 메이트를 끄는 중에만 등록하고 끌기를 취소한다. 두 리스너 모두 passive이며 페이지의 기본 동작과 이벤트 전파를 막지 않는다.
- 말풍선이 열린 동안에만 `document`의 캡처 단계 `pointerdown`에서 `composedPath()`로 바깥 누름을 확인한다. `document`의 `visibilitychange`와 `window`의 `focus`는 로그인 상태를 다시 묻는 신호로 사용한다. 닫을 때 세 리스너를 해제한다.
- 링크 대상 추적은 `document`의 캡처 단계에 passive `pointerover`, `pointerout`, `contextmenu`만 등록한다. 신뢰된 이벤트의 `composedPath()`에서 가장 가까운 `a[href]` 또는 `area[href]`를 찾고, 포인터가 문서를 벗어나면 커서 대상을 비운다. 커서 대상을 읽을 때는 문서에 남아 있고 `:hover` 상태인지 다시 확인한다. 우클릭 때 기억한 주소가 크롬이 넘긴 주소와 같을 때만 기억한 링크 정보를 사용한다. 리스너는 기본 동작과 전파를 막지 않으며, 추적이 끝나면 `AbortSignal`로 해제한다. 추적한 정보는 content 안에만 둔다.
- Content script는 메이트 설정을 `storage.sync.onChanged`로 구독한다. 열린 탭의 메이트 위치는 background의 `mate/position-changed` 메시지로 맞춘다. `storage.local`의 변경 구독은 background에 둔다.

## 확인

개발용 격리 확인 페이지에서는 전역 스타일이 글자와 레이아웃을 덮거나 같은 이름의 CSS 변수를 선언해도 Shadow 내부의 글꼴, 크기, 색과 초점 링이 미리보기와 같은지 비교한다. 호스트 고정 위치와 바깥 요소의 레이아웃, 내외부 클릭, 키 이벤트의 캡처·버블 횟수도 확인한다.
