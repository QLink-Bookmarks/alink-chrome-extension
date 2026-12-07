# 권한

| 항목                                            | 사유                                               | 설치 화면 경고                      |
| ----------------------------------------------- | -------------------------------------------------- | ----------------------------------- |
| `storage`                                       | 익스텐션 설정을 저장한다.                          | 별도 경고 없음                      |
| `contextMenus`                                  | 웹 링크를 저장하는 메뉴를 등록한다.                | 별도 경고 없음                      |
| content script `<all_urls>`                     | 허용된 웹페이지의 최상위 프레임에 메이트를 붙인다. | 모든 웹사이트의 데이터 읽기 및 변경 |
| 운영 API 호스트 `https://api.archivelink.app/*` | 웹 세션을 확인하고 background에서 API를 호출한다.  | `<all_urls>` 경고에 포함            |

`host_permissions`는 [빌드의 API 호스트](auth.md#빌드와-서버) 하나로 제한한다. Manifest V3의 기본 콘텐츠 보안 정책을 사용한다. `commands`는 단축키를 등록하는 manifest 키이며 권한 항목에 포함되지 않는다.

## 웹에서 접근할 수 있는 리소스

아래 리소스만 `<all_urls>`에 동적 URL로 공개한다. Shadow 스타일과 스프라이트 manifest는 content script에 포함한다.

- `mates/characters/*/{32,64}/atlas.png`
- `mates/icons/for-{32,64}/hover-rays-{blue,gray,pink}.png`
- `mates/icons/for-{32,64}/{bookmark-plus,check,folder-check,saving-chain,error}.png`

권한을 늘리려면 먼저 사용자 결정을 받는다. 승인 후 이 표, manifest, `scripts/check-bundle.ts`의 허용 목록을 함께 갱신한다. 스토어의 한국어 권한 설명은 사용자가 정한다.
