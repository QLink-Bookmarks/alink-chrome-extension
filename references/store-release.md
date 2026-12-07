# 스토어 출시

- 스토어 익스텐션 ID를 운영 서버의 `http.cors.extensionIds`에 등록한다. 스토어 ID로 운영 API에 `Alink-Requester: extension` 요청이 도달하는지 확인한다.
- URL 색인의 변경 확인 API(`GET /api/links/version`)를 운영 서버에 배포한다.
