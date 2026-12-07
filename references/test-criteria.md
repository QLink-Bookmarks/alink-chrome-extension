# Test Criteria

## Format

- Write task-specific criteria in the issue body under `4. 테스트 기준` from the [issue template](../.github/ISSUE_TEMPLATE/feature-flow.md). Write one observable result per checkbox and omit function names, internal state names, HTTP status codes, and scenario numbers.
- Check success and failure separately for actions that can fail. List checks in execution order. End each line with one scope label from `— 단위`, `— e2e`, `— 실제 사이트`, or `— PR 검사`.
- Keep the issue template's coverage checklist and mark items that do not apply with `(Not Scope)`. Limit platform coverage to desktop Chrome.

## Real Sites and Evidence

- Check YouTube, Naver, the Gmail sign-in screen, Notion, and a site with a support button. Verify that the page layout, scrolling, support button position, and shortcuts are preserved. Check that only one mate appears and the extension produces no console errors.
- Keep logs, captures, and other evidence in the Git-ignored `output/` directory. Record the checks actually performed and their evidence paths in the PR.
