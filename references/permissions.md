# 권한

| 항목                                            | 사유                                               | 설치 화면 경고                      | 들어온 이슈 |
| ----------------------------------------------- | -------------------------------------------------- | ----------------------------------- | ----------- |
| `storage`                                       | 익스텐션 설정을 저장한다.                          | 별도 경고 없음                      | #1          |
| `contextMenus`                                  | 웹 링크에 "ALink에 저장" 메뉴를 표시한다.          | 별도 경고 없음                      | #22         |
| content script `<all_urls>`                     | 허용된 웹페이지의 최상위 프레임에 메이트를 붙인다. | 모든 웹사이트의 데이터 읽기 및 변경 | #1          |
| 운영 API 호스트 `https://api.archivelink.app/*` | 웹 세션을 확인하고 background에서 API를 호출한다.  | `<all_urls>` 경고에 포함            | #3          |

`host_permissions`는 빌드의 API 주소에 맞는 호스트 하나만 포함한다. 개발 및 e2e 빌드의 주소는 [인증 구성](auth.md#2-구성)을 따른다. Manifest V3의 기본 콘텐츠 보안 정책을 사용한다.

`commands`는 저장 단축키를 등록하는 manifest 키이며 권한 항목에 포함되지 않는다.

## 웹에서 접근할 수 있는 리소스

| 경로                                                                                                               | 용도                | 적용 페이지  | 동적 URL | 들어온 이슈 |
| ------------------------------------------------------------------------------------------------------------------ | ------------------- | ------------ | -------- | ----------- |
| `mates/characters/*/32/atlas.png`, `mates/characters/*/64/atlas.png`                                               | 메이트 몸           | `<all_urls>` | 사용     | #5          |
| `mates/icons/for-32/`, `mates/icons/for-64/`의 `hover-rays-blue.png`, `hover-rays-gray.png`, `hover-rays-pink.png` | 메이트 호버 광선    | `<all_urls>` | 사용     | #5          |
| `mates/icons/for-{32,64}/{bookmark-plus,check,folder-check,saving-chain,error}.png`                                | 메이트 머리 위 배지 | `<all_urls>` | 사용     | #15         |

Shadow 스타일과 스프라이트 manifest는 content script에 포함한다.

권한을 늘리려면 먼저 사용자 결정을 받는다. 승인 후 이 표, manifest, `scripts/check-bundle.ts`의 허용 목록을 함께 갱신한다. 스토어에 올리는 한국어 권한 설명은 사용자가 정한다.
