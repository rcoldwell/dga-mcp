# AGENTS.md

Rules for AI agents working on this code. The [README](README.md) explains what the server does and how to set it up.

## Checking a change

- There are no tests or linter. `npm run build` must compile cleanly; keep TypeScript's `strict` mode on.
- The build writes `dist/`, which Claude Desktop runs. If a change needs a newer API, build only once that API is live.
- The live site is rate limited. Test error handling against a local stub (set `API_URL`), never with bursts of live requests.

## Code

- Everything is in `src/mcp-server.ts`. The server stores nothing: no database, cache or saved state.
- All requests go through `apiCall`, which handles timeouts and errors. No automatic retries or parallel requests.
- Tools return readable text, and throw an `Error` when the API fails.
- The server talks over stdin and stdout, so never print to stdout (`console.log`).
- New settings come from environment variables, with a default, and go in the README table.
- Never commit `dist/`, `node_modules/` or `.env`.

## Keeping up with the API

The API lives in the separate, private `dga-archive-legacy` project, in `api/index.php`; its current description is at <https://digitalguitararchive.com/archive/api/openapi.json>.

- `COLLECTION_NAMES` is a copy of the names in that project's `data_functions.php`. A collection missing here cannot be used as a filter.
- The API ignores options it does not know, without an error. Check that a new option really filters before relying on it.
- Field names are case-sensitive: `local_ID` and `source_ID`, but `source_call`.
- A missing record is a 404, not an empty result.
- When search words or options change, update the tool descriptions too: they are all an assistant knows about searching.
