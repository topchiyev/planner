# Discovery knowledge and Findings downloads

## Reading and writing Findings

Open **Findings** (`tab=knowledge`) for the live Markdown report. Choose **Start Findings** for a blank report or **Edit** to revise it. **Insert evidence at cursor** links a question, decision or answer. Follow a link in the rendered report to inspect the evidence. If the record changed, expand **Version history** and use **Load more** until you reach the last version at or before the document revision. Missing evidence is not replaced with a newer answer.

- **Download → Markdown** or **PDF** exports the saved Findings, not shared notes or unsaved edits.
- **More → Shared notes** opens the separate notebook. In either document, **More → Version history** toggles its attributed revisions. **More → History** opens the workspace journal, oldest first, including file changes and removals. **Load more** continues the authorized read. An access or workspace refresh restarts the list.
- **More → Sources** opens [reference files](discovery-files.md). **More → Snapshots** lists named milestones. Choose **Capture snapshot** and enter a name, reason and summary. **Read snapshot** shows the captured revision, notes, files and discussion. Use **Download** there for that milestone's Findings. **Back to snapshots** returns to the list; **Current revision** returns to live Findings.
- In the snapshot list, choose another snapshot or **Current revision** under **Compare with**, then **Compare**. Expand changes for before and after details. Nothing is restored or overwritten.

Members can edit both documents and capture snapshots in Draft and Active. Completed still permits Findings and snapshots, but not notes or source changes. Archived and nonmember views, including managers who haven't joined, are read-only here. Save before leaving. A brief reconnect can recover pending document text in the same authorized session, not across reloads. If the revision changed, copy your edits before cancelling and reconcile against the current text.

## Shared content and history

`saveDocument` addresses exactly one `notes` or `findings` document per Discovery. Send `{type, text}` and the current expected Discovery revision. Text is shared with everyone who can read the investigation, including historical readers. Never paste secrets or private card data. Keep assumptions and questions for human review separate from decisions; for example, record the conflicting answer IDs and revisions in notes, then link the accepted evidence in the question conclusion. Markdown can include stable evidence references such as `[answer 42](#answer-42)` and the relevant revision in the label. References are author-supplied text, not permission to resolve an arbitrary record or URL. Changes preserve the document ID. On conflict, refresh and reconcile before resubmitting.

`snapshot` requires a title, reason and summary. The pointer captures the head **before** the snapshot event. Read and export it by snapshot ID, never by client-supplied document content. History selects the final ordinal per entity at or before that head, including removals. The project display name, member display names and permissions are current. Only historical card IDs still present in the caller's permitted current links can be presented; no historical card payload is retained. Personal drafts are not part of this journal.

Comparison pages default to 50 changes (maximum 100). Pass `next` back as `after` for the same account, Discovery and snapshot pair. The signed continuation pins a live target to its initial revision; permissions are rechecked on every request. Counts cover all currently visible differences by change category and `total`, not just the page. A changed record appears once, with both versions where applicable. Naming a snapshot and advancing the head are not content differences. Comparison scans version pointers for both sides, then hydrates the requested details. Derived coverage does not create extra question edits.

### Reading participant descriptions

Member pages and snapshots show the plain-text `roleDescription` saved in that Discovery at the requested revision. An absent field means blank, including on older memberships. Display names still come from current accounts. Descriptions do not change permissions or respondent coverage.

In History and incremental changes, a `member` event with `memberChange: "roleDescription"` is an edit, not an invitation. `entityId` and `record.id` identify the participant; the event's `userId` and `channel` identify the editor and origin. For example, when a nonmember manager clears Alex’s description via MCP, even a poll containing only that event shows the manager’s ID, `mcp`, and Alex’s record without `roleDescription`. A removal instead has a null record.

Comparisons count a changed description once as `updated`. Clearing back to the original blank leaves no difference, but both edits remain in history. Leaving and rejoining starts blank and counts as `replaced` even if the same text is entered again.

### Reading respondent history

Topic and question history retain selections, publication source and clarification requests with the original actor, revision and ordinal. The clarification reason is on the question; `clarification.revision` is the exclusive baseline for a new answer to `clarification.promptVersion`. A topic default change produces a topic event, not an edit to each inheriting draft. Refresh those drafts after a change. Member history uses the public user ID, including on removal.

Snapshots resolve draft defaults, membership and submitted answers at the captured head. Historical `available` means that the selected membership was still present, **not** that the account was active then or is active now. Historical `pending` describes an unresolved request at that head under this membership-only rule; reading it never creates live work. Historical members have no account eligibility flag and snapshots have no preview token. Display names can change; identify people by ID.

For example, capture Alex's reply while Sam still owes an answer and clarification. Sam's next submission can satisfy both live requests, but the snapshot still shows one of two primary replies and no clarification from Sam. If Sam leaves and rejoins, comparison across the change shows one `replaced` membership even with identical names. An unchanged original selection becomes unavailable in the later snapshot. A reply submitted before departure still counts for its original slot, even if subsequently revised. A first submission or clarification after rejoining cannot satisfy that old slot. To request work from the new membership, explicitly select it again.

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
