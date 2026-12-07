# 메이트 상태

## 재생

- 프레임, 재생 시간, 전이와 대기 기준은 캐릭터 manifest와 [애니메이션 계약](mate-sprite/animation_contract.json)을 따른다. 같은 형식의 새 캐릭터에도 같은 규칙을 적용한다.
- 문서가 숨겨지거나 전체화면에 들어가면 프레임 타이머를 멈춘다. 동작 줄이기 설정에서는 대기 애니메이션을 재생하지 않는다.

## 번들

`bun run sync-mates --package <패키지 폴더>`로 [스프라이트 패키지](mate-sprite/README.md)를 동기화한다. 번들에는 카탈로그, 캐릭터 아틀라스와 manifest, 아이콘 manifest·겹침 좌표와 두 크기의 아이콘 PNG만 포함한다. 페이지에 공개하는 리소스는 [권한 표](permissions.md#웹에서-접근할-수-있는-리소스)를 따른다.
