# URL Matching

## Normalization

- Normalize both saved and lookup URLs as Channel imports do. Strip leading and trailing whitespace, fragments, default ports, and trailing path slashes. Lowercase the scheme and host.
- Remove keys starting with `utm_` and the keys `fbclid`, `gclid`, `igshid`, `mc_cid`, and `mc_eid` case-insensitively. Sort remaining query parameters by key and preserve value order within each key.
- Distinguish HTTP from HTTPS, hosts with and without `www`, and raw from percent-encoded paths. Exclude URLs that are outside HTTP(S) or cannot be normalized.

## Index Boundaries

- Use `url-index/lookup` from content and popup to query the background's local index. Do not read or subscribe to index storage directly from content or popup. Keep user data out of `url-index/changed` and query the index again when receiving it. Return `unknown` if the current account has no index or the user is signed out.
- Expose only the complete index for the current account. Keep serving the existing index during updates and after update failures. Check server changes independently of page lookups and without periodic timers.
- The server's change-check value can recur when the contents revert. Store the index and server value together only when they are known to match. Clear the value attached to the index after a partial update or when the server value changes or cannot be confirmed during a full fetch.
- Cancel work and clear the previous account's index and check records on sign-out, session expiry, or account change. Discard late results from the previous account.
