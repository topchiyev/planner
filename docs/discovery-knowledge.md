# Discovery knowledge and Findings downloads

## Shared content and history

`saveDocument` addresses exactly one `notes` or `findings` document per Discovery. Send `{type, text}` and the current expected Discovery revision. Text is shared with everyone who can read the investigation, including historical readers. Never paste secrets or private card data. Keep assumptions and questions for human review separate from decisions; for example, record the conflicting answer IDs and revisions in notes, then link the accepted evidence in the question conclusion. Markdown can include stable evidence references such as `[answer 42](#answer-42)` and the relevant revision in the label. References are author-supplied text, not permission to resolve an arbitrary record or URL. Changes preserve the document ID. On conflict, refresh and reconcile before resubmitting.

`snapshot` requires a title, reason and summary. The pointer captures the head **before** the snapshot event. Read and export it by snapshot ID, never by client-supplied document content. History selects the final ordinal per entity at or before that head, including removals. The project display name, member display names and permissions are current. Only historical card IDs still present in the caller's permitted current links can be presented; no historical card payload is retained. Personal drafts are not part of this journal.

Comparison pages default to 50 changes (maximum 100). Pass `next` back as `after` for the same account, Discovery and snapshot pair. The signed continuation pins a live target to its initial revision; permissions are rechecked on every request. Counts cover all currently visible differences by change category and `total`, not just the page. A changed record appears once, with both versions where applicable. Naming a snapshot and advancing the head are not content differences. The full historical projection is reconstructed for each side; detail pagination bounds the response, not the database work.

## Offline export

Use authenticated `GET /api/discoveries/:id/export?format=md|pdf` with optional `snapshotId`. No public artifact is created. Markdown is exactly the stored UTF-8 source, including line endings and trailing whitespace. PDF includes the Discovery title, project, Findings revision and UTC update date, plus page numbers. The filename revision identifies the requested workspace head. Missing Findings are not silently replaced by a live or empty report.

The native build's server `npm ci` installs these production packages from `server/package-lock.json`:

- `markdown-it` (MIT, `node_modules/markdown-it/LICENSE`) parses tokens without executing HTML.
- `pdfkit` (MIT, `node_modules/pdfkit/LICENSE`) shapes and embeds selectable text locally. No browser, printer, network converter or system fonts are required.
- `dejavu-fonts-ttf` supplies DejaVu Sans regular and bold, including Latin and Cyrillic. Retain the package and its `LICENSE` (Bitstream Vera and Arev notices, public-domain DejaVu changes) when distributing the server. Keep both TTF files unmodified. There is no system font fallback; unsupported scripts or emoji may lack glyphs.

Headings, ordered and unordered lists, code, tables and visible link destinations are supported. Inline styling is flattened. Image references render as alt text only; HTML and code are inert text. No external resources are fetched or PDF actions added. `unpdf` is a test-only PDF reader. From `server/`, run `./node_modules/.bin/mocha test/utils/discovery-pdf.test.js` to exercise searchable multipage output and failure cleanup.

Notes and Findings each accept up to 256 KiB UTF-8. Each server process admits two concurrent PDF workers without a queue (429 when busy). Each worker has a 128 MiB V8 old-generation limit and a 15-second deadline. Output is bounded to 150 pages, ten table columns and 8 MiB. On limit failure, simplify the report or download Markdown. Buffers are private to the request; workers terminate on success, error or timeout. Return downloads as private, non-cacheable attachments. As with all downloads, revocation cannot recall copies already saved.

## Retention and recovery

Archive is read-only, not deletion. Snapshots are pointers, not independent backups or restore operations. Keep the Discovery head, shared projections, complete version journal, snapshot records, file reference metadata and referenced immutable file bytes together. Do not prune an old version or release file bytes solely because the live reference changed. Back up MongoDB and the configured file store at a coordinated point; restore together in isolation and verify old and current downloads, permissions and reference counts before reopening access. Confirmed workspace deletion must remove dependent history and snapshot access and release owned file references without deleting linked cards or unrelated files. Existing backup copies remain subject to the operator's backup retention policy.
