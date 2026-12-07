# 링크 저장

## 데이터 전송

- 페이지나 링크의 URL과 제목은 사용자가 저장 또는 AI 정리를 누를 때만 background를 통해 서버에 보낸다. 옵션과 저장 여부를 조회하거나 저장 표시를 구성할 때는 페이지에서 얻은 정보를 서버로 보내지 않는다. 미리보기, 파비콘과 영상 여부는 서버가 채운다.
- 페이지 안 링크는 [검증한 대상](page-isolation.md#이벤트와-데이터)을 사용한다. 폴더 선택지는 로그인 계정이 소유한 폴더로 제한한다.

## 메시지

- Content와 popup은 저장을 background에 요청한다. Background에서 메시지 입력을 검증하고 서버 오류 본문·오류 코드, 토큰과 계정 ID는 응답과 로그에 남기지 않는다.
- `save/page-info`는 팝업이 활성 탭에 묻고, HTTP(S) 문서의 content만 응답한다. PDF에서는 응답하지 않는다. `save/entry`는 background에서 최상위 content로, `save/archived`는 저장한 팝업에서 해당 탭의 최상위 content로 보낸다. Content는 이 메시지들을 같은 익스텐션에서 온 요청 중 발신 탭이 없는 경우에만 처리한다. `save/archived`의 URL이 현재 페이지와 같은지 확인한다.
- `save/open-link`는 content가 background에 보낸다. 발신 탭과 양의 안전 정수 링크 ID가 있을 때만 발신 탭 옆에 ALink의 링크 상세를 연다. 대상 주소는 익스텐션에서 만든다. 팝업에서 상세를 열 때는 팝업이 직접 탭을 연다.
