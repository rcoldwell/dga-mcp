import "dotenv/config";
import { FastMCP } from "fastmcp";
import { z } from "zod";

const apiUrl = process.env.API_URL || "https://digitalguitararchive.com/archive/api";
const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS || "15000", 10);

const mcp = new FastMCP({
    name: "GuitarArchiveAPI",
    version: "1.3.0",
    instructions:
        "Searches the Digital Guitar Archive, a catalogue of guitar music in libraries and private collections. " +
        "The archive limits how many requests can be made in a short time. Make calls one at a time, not in parallel. " +
        "Prefer one precise search (OR, NOT, phrases, filters) or a higher limit (up to 100) to many small ones, " +
        "and ask for record details only for the records that matter. " +
        "If a call fails because of too many requests, wait about a minute before trying again; do not retry at once."
});

class ApiError extends Error {
    constructor(readonly status: number, statusText: string) {
        super(
            status === 429
                ? "429 Too Many Requests. The archive limits how often it can be called. " +
                      "Wait about a minute before calling any tool of this server again, then make fewer calls, one at a time."
                : `${status} ${statusText}`
        );
    }
}

// Helper to call the API with a configurable timeout
async function apiCall(endpoint: string): Promise<any> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const response = await fetch(`${apiUrl}${endpoint}`, { signal: controller.signal });
        if (!response.ok) {
            throw new ApiError(response.status, response.statusText);
        }
        return response.json();
    } finally {
        clearTimeout(timeoutId);
    }
}

// Mapping of Local ID values to human-readable collection names.
// The "Source" field is a RISM library sigla, but many collections are not
// libraries (private holdings, journals). The "Local ID" column carries the
// actual collection identifier; this map resolves it to a readable name.
const COLLECTION_NAMES: Record<string, string> = {
    etude: "The Etude - music journal 1930-1943 (text)",
    ribs: "Rischel & Birket-Smith - Royal Library of Denmark",
    fvg: "Freie Vereinigung - Augsburg State Library",
    krick_colo: "Krick - University of Colorado, Boulder",
    krick_wash: "Krick - Washington University",
    nakano: "Nakano - Doshisha University",
    boije: "Boije - Music Library of Sweden",
    hudleston: "Hudleston - Royal Irish Academy of Music",
    loc_nation: "Music for the Nation - Library of Congress",
    loc_edison: "Historic Sheet Music - Library of Congress",
    levy: "Levy - Johns Hopkins University",
    gam: "Gitarristisches Archiv - Munich State Library",
    gfa: "GFA Archive - Guitar Foundation of America",
    ricca: "Luigi Ricca - Comune di Codogno",
    Ricordi: "Catalogo Numerico Ricordi",
    seville: "Seville - Conservatorio Superior de Música Manuel Castillo",
    sparr: "Kenneth Sparr - Private Collection",
    swingle: "Mary Belle Swingle - Yale University",
    coldwell: "Vorhauer Collection",
    "Walter-Wiedemann": "Gitarristische Sammlung Fritz Walter und Gabriele Wiedemann",
    scheit: "Scheit Archive"
};

// Filters shared by the search and browse tools. Values the API does not know
// would be ignored or find nothing, so only known ones are accepted.
const filterParameters = {
    collection: z
        .enum(Object.keys(COLLECTION_NAMES) as [string, ...string[]])
        .optional()
        .describe("Only records in this collection, by Local ID (see list_collections), e.g. boije"),
    digital: z
        .boolean()
        .optional()
        .describe("Set to true for only records with a digital file (a scan or other file to open)"),
    sort: z
        .enum(["id", "author", "title", "source"])
        .optional()
        .describe("Order of the results (default id)")
};

function appendFilters(
    params: URLSearchParams,
    args: { collection?: string; digital?: boolean; sort?: string }
): void {
    if (args.collection) params.append("collection", args.collection);
    if (args.digital) params.append("digital", "1");
    if (args.sort) params.append("sort", args.sort);
}

// Resolve a Local ID to a human-readable collection name.
// Returns null when the Local ID is empty or unknown. Matching falls back to
// case-insensitive, since DB values may vary in case.
function resolveCollectionName(localId: unknown): string | null {
    if (localId === null || localId === undefined) return null;
    const key = String(localId).trim();
    if (key === "") return null;
    if (COLLECTION_NAMES[key]) return COLLECTION_NAMES[key];
    const lower = key.toLowerCase();
    for (const [k, v] of Object.entries(COLLECTION_NAMES)) {
        if (k.toLowerCase() === lower) return v;
    }
    return null;
}

// Helper to format a list of search/browse results
function formatRecordList(data: any, offset: number): string {
    const total = data.total ?? 0;
    const results = data.results ?? [];

    if (results.length === 0) {
        return total === 0
            ? "No records found matching criteria."
            : `No records returned for offset ${offset} (total: ${total}).`;
    }

    const showingFrom = offset + 1;
    const showingTo = Math.min(offset + results.length, total);

    const output = [`Found ${total} records (showing ${showingFrom}–${showingTo}):`];
    for (const r of results) {
        const source = r.source || "unknown";
        const collection = resolveCollectionName(r.local_ID);
        const suffix = collection ? ` — ${collection}` : "";
        output.push(
            `- [ID: ${r.id}] ${r.title} by ${r.author} (${r.publish_date || "n.d."}) [${source}${suffix}]`
        );
    }

    return output.join("\n");
}

// Tool: Search the archive
mcp.addTool({
    name: "search_guitar_archive",
    description:
        "Search the Digital Guitar Archive for records by words, fields, collection or digital availability, with sorting and pagination. " +
        "In q, title, author and publisher every word must match, in any order; accents and letter case make no difference. " +
        'Use OR for either word (sor OR carulli), NOT or a leading minus to leave a word out (giuliani NOT sonata), ' +
        'double quotes for an exact phrase ("grande sonate"), and a trailing * for words beginning with something (giul*). ' +
        "AND, OR and NOT count only in capitals. There are no parentheses. At most 10 terms are used. " +
        "Different parameters are combined, so each one narrows the results. " +
        "Requests are rate limited: prefer one search with a higher limit to many small ones.",
    parameters: z.object({
        q: z.string().optional().describe("Words to find anywhere in the record, e.g. giuliani NOT sonata"),
        title: z.string().optional().describe("Words to find in the title; takes the same operators as q"),
        author: z.string().optional().describe("Words to find in the author; takes the same operators as q"),
        source: z.string().optional().describe("Filter by source/library (RISM sigla, e.g. US:Wc)"),
        publisher: z.string().optional().describe("Words to find in the publisher; takes the same operators as q"),
        ...filterParameters,
        limit: z
            .number()
            .min(1)
            .max(100)
            .default(10)
            .describe("Max results to return (default 10, max 100)"),
        offset: z.number().min(0).default(0).describe("Offset for pagination (default 0)")
    }),
    execute: async (args) => {
        const params = new URLSearchParams();
        if (args.q) params.append("q", args.q);
        if (args.title) params.append("title", args.title);
        if (args.author) params.append("author", args.author);
        if (args.source) params.append("source", args.source);
        if (args.publisher) params.append("publisher", args.publisher);
        appendFilters(params, args);
        params.append("limit", String(args.limit));
        params.append("offset", String(args.offset));

        try {
            const data = await apiCall(`/search?${params.toString()}`);
            return formatRecordList(data, args.offset);
        } catch (error) {
            throw new Error(`API error: ${error instanceof Error ? error.message : error}`);
        }
    }
});

// Tool: Browse records by source library
mcp.addTool({
    name: "browse_by_source",
    description:
        "Browse records from a specific source library by its RISM sigla, optionally only one collection or only records with a digital file. Supports sorting and pagination.",
    parameters: z.object({
        source: z.string().describe("RISM sigla of the source library (e.g. US:Wc)"),
        ...filterParameters,
        limit: z
            .number()
            .min(1)
            .max(100)
            .default(10)
            .describe("Max results to return (default 10, max 100)"),
        offset: z.number().min(0).default(0).describe("Offset for pagination (default 0)")
    }),
    execute: async (args) => {
        const params = new URLSearchParams();
        params.append("source", args.source);
        appendFilters(params, args);
        params.append("limit", String(args.limit));
        params.append("offset", String(args.offset));

        try {
            const data = await apiCall(`/search?${params.toString()}`);
            return formatRecordList(data, args.offset);
        } catch (error) {
            throw new Error(`API error: ${error instanceof Error ? error.message : error}`);
        }
    }
});

// Tool: Get full details for a specific record
mcp.addTool({
    name: "get_record_details",
    description: "Get full bibliographic details for a specific record by its ID. Requests are rate limited: look up only the records that matter, one at a time.",
    parameters: z.object({
        record_id: z.number().describe("The ID of the record to retrieve")
    }),
    execute: async (args) => {
        try {
            const r = await apiCall(`/record/${args.record_id}`);

            const fields: [string, any][] = [
                ["ID", r.id],
                ["Title", r.title],
                ["Other Title", r.other_title],
                ["Author", r.author],
                ["Other Author", r.other_author],
                ["Publisher", r.publisher],
                ["Publish Location", r.publish_location],
                ["Date", r.publish_date],
                ["Opus", r.opus],
                ["Pages", r.pages],
                ["Format", r.format],
                ["Instruments", r.instruments],
                ["Language", r.language],
                ["Contents", r.contents],
                ["Plate Number", r.plate_number],
                ["ISBN", r.ISBN],
                ["Printer", r.printer],
                ["Printer Location", r.printer_location],
                ["Edition", r.edition],
                ["Series Title", r.series_title],
                ["Series Number", r.series_number],
                ["Volume Title", r.volume_title],
                ["Volume Number", r.volume_number],
                ["Source", r.source],
                ["Source ID", r.source_ID],
                ["Source Call", r.source_call],
                ["Local ID", r.local_ID],
                ["Collection", resolveCollectionName(r.local_ID)],
                ["Source Notes 1", r.source_notes1],
                ["Source Notes 2", r.source_notes2],
                ["Source Notes 3", r.source_notes3],
                ["Local Notes", r.local_notes],
                ["Digital File", r.digital_file],
                ["Images Thumb", r.images_thumb],
                ["Images Full", r.images_full],
                ["Audio File", r.audio_file],
                ["Timestamp", r.timestamp]
            ];

            const details = fields
                .filter(([, val]) => val !== null && val !== undefined && String(val).trim() !== "")
                .map(([label, val]) => `${label}: ${val}`);

            return details.join("\n");
        } catch (error) {
            if (error instanceof ApiError && error.status === 404) {
                return `Record ID ${args.record_id} not found.`;
            }
            throw new Error(`API error: ${error instanceof Error ? error.message : error}`);
        }
    }
});

// Tool: List all sources/libraries
mcp.addTool({
    name: "list_sources",
    description:
        "Get a list of all source libraries (RISM sigla) in the archive with record counts and location info",
    parameters: z.object({}),
    execute: async () => {
        try {
            const data = await apiCall("/sources");

            if (!data.sources || data.sources.length === 0) {
                return "No sources found.";
            }

            const output = [`Found ${data.total} sources:`];
            for (const r of data.sources) {
                const location = r.name ? `${r.name}, ${r.country}` : "Unknown location";
                output.push(`- ${r.source}: ${location} (${r.record_count} records)`);
            }

            return output.join("\n");
        } catch (error) {
            throw new Error(`API error: ${error instanceof Error ? error.message : error}`);
        }
    }
});

// Tool: List known collections (Local ID → collection name)
mcp.addTool({
    name: "list_collections",
    description:
        "List the known collections in the archive, mapping each Local ID to its human-readable collection name and institution. Use a Local ID as the collection filter when searching or browsing, or to interpret the Local ID field in record details: many collections are private holdings or journals rather than RISM library sigla, so the Source field alone does not identify them.",
    parameters: z.object({}),
    execute: async () => {
        const entries = Object.entries(COLLECTION_NAMES);
        const output = [`Found ${entries.length} known collections:`];
        for (const [id, name] of entries) {
            output.push(`- ${id}: ${name}`);
        }
        return output.join("\n");
    }
});

// Prompt: Guided research workflow
mcp.addPrompt({
    name: "research_library_collection",
    description:
        "Guided workflow to research guitar repertoire from a specific library or collection",
    arguments: [
        {
            name: "library",
            description: "RISM sigla or library name to research (leave empty to explore all sources)",
            required: false
        }
    ],
    load: async (args) => {
        const libraryHint = args.library ? ` from ${args.library}` : "";
        return {
            messages: [
                {
                    role: "user",
                    content: {
                        type: "text",
                        text: `I'd like to research guitar archive materials${libraryHint}. Please start by listing available sources if needed, then help me browse or search the collection.`
                    }
                }
            ]
        };
    }
});

// Resource template: Direct record access by URI
mcp.addResourceTemplate({
    name: "archive_record",
    uriTemplate: "archive://record/{id}",
    arguments: [{ name: "id", description: "Record ID", required: true }],
    mimeType: "application/json",
    description: "Direct access to a single archive record by ID",
    load: async (args) => {
        const record = await apiCall(`/record/${args.id}`);
        return {
            text: JSON.stringify(record, null, 2),
            mimeType: "application/json"
        };
    }
});

mcp.start({
    transportType: "stdio"
});
