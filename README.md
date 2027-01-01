# Digital Guitar Archive MCP Server

This MCP (Model Context Protocol) server provides AI assistants with tools to search, browse, and retrieve records from the Digital Guitar Archive.

The server is pre-configured to connect to the Digital Guitar Archive API at `https://digitalguitararchive.com/archive/api`.

## Features

### Tools

- **search_guitar_archive** — Search for records by words, fields, collection or digital availability, with sorting and pagination
- **browse_by_source** — Browse records from a specific source library (RISM sigla), with the same collection, digital and sort options
- **get_record_details** — Get full bibliographic details for a specific record by ID
- **list_sources** — List all source libraries (RISM sigla) with record counts and location info
- **list_collections** — List known collections by Local ID with human-readable collection names (some collections are private holdings or journals, not RISM library sigla)

### Prompts

- **research_library_collection** — Guided workflow to research guitar repertoire from a specific library or collection

### Resources

- **archive://record/{id}** — Direct access to a single archive record by ID

## Configuration

| Environment Variable | Description | Default |
|----------------------|-------------|---------|
| `API_URL` | Base URL of the Digital Guitar Archive API | `https://digitalguitararchive.com/archive/api` |
| `REQUEST_TIMEOUT_MS` | Timeout for API requests in milliseconds | `15000` |

## Prerequisites

- Node.js 18+ (with native fetch support)
- npm

## Installation

```bash
cd mcp
npm install
npm run build
```

## Claude Desktop Configuration

Claude Desktop launches the MCP server automatically. Add the following to your configuration file:

**macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`  
**Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
    "mcpServers": {
        "guitar-archive": {
            "command": "node",
            "args": ["/path/to/mcp/dist/mcp-server.js"]
        }
    }
}
```

Replace `/path/to/mcp/` with the absolute path to your `mcp` folder.

### With Custom Environment Variables

```json
{
    "mcpServers": {
        "guitar-archive": {
            "command": "node",
            "args": ["/path/to/mcp/dist/mcp-server.js"],
            "env": {
                "REQUEST_TIMEOUT_MS": "30000"
            }
        }
    }
}
```

After updating the configuration, **restart Claude Desktop** for the changes to take effect.

## Development

To test the server manually:

```bash
npx ts-node src/mcp-server.ts
```

Note: When running with stdio transport, the server communicates via stdin/stdout and won't produce visible output. The server acts as a proxy to the live production API.

## Collections vs. Sources

The `Source` field is a RISM library sigla, but not every collection lives in a library — some are private holdings or journals. The `Local ID` field carries the actual collection identifier, resolved to a readable name via `list_collections` and shown as `Collection` in `get_record_details` (and appended to the source in search/browse results when present).

## Searching

`q`, `title`, `author` and `publisher` take the same search words as the website:

| Search | Finds |
|---|---|
| `sor studies` | both words, in any order |
| `sor OR carulli` | either word |
| `giuliani NOT sonata` or `giuliani -sonata` | the first word without the second |
| `"grande sonate"` | the exact phrase |
| `giul*` | words beginning with giul |

AND, OR and NOT count only in capitals. These options narrow or order the results:

- `collection`: a Local ID from `list_collections`, such as `boije`
- `digital`: `true` for only records with a digital file
- `sort`: `id` (default), `author`, `title` or `source`

`collection`, `digital` and `sort` need version 2.1.0 of the API; an older API ignores them and returns unfiltered results.

## Pagination

Search and browse tools support pagination via `limit` (max 100) and `offset` (0-based). The result summary indicates the range of records returned out of the total matching set.

## Rate limits

The archive limits how many requests can be made in a short time, to protect the site from bots. Over the limit, calls fail with `429 Too Many Requests`; wait about a minute and try again. The server does not retry by itself.

The server tells AI assistants about this in its instructions and in the error message. To stay under the limit:

- make calls one at a time, not in parallel
- use one precise search, or a higher `limit` (up to 100), instead of many small searches
- get details only for the records you need

`list_collections` does not call the API, so it does not count.

## License

ISC
