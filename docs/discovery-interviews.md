# Discovery interviews

The shared command service checks membership, lifecycle and the expected Discovery revision. It runs each command (including a whole batch or branch) in one transaction. Prepare topics and question drafts before activation; publish and conduct interviews only while Active. A shared question draft is visible to collaborators in authoring mode. An **answer draft** is private to one signed-in member and is never part of a shared record.

## State changes

| From | Command | Result |
| --- | --- | --- |
| New | `saveQuestion` | Draft, `promptVersion: 1`. Editing a draft does not publish it. |
| Draft | `publish {questionIds}` | Open. Every draft ancestor must also be selected. No implicit publication of parents, children or siblings. |
| Open | `answer` | Answered. Additional answers do not resolve a question. |
| Any live state | `transition` to `clarification` | Requires a reason. Subsequent answers leave the request open for explicit review. |
| Any live state | `transition` to `resolved` | Requires written `conclusion.text` and nonempty `conclusion.evidence`, each `{answerId, revision}` citing a distinct current answer to this prompt. Reaffirming or replacing a resolution also requires a reason. Clears review. |
| Resolved | New or revised answer | Still Resolved, `needsReview: true`. The conclusion and original citations remain unchanged. Review the cited versions in answer history before deciding again. |
| Answered, Clarification or Resolved | `transition` to `open` with reason | Reopens unchanged wording. Returns Answered when current responses exist, otherwise Open. Clears the current conclusion and review flag, not history. |
| Any live state | `saveQuestion` changing prompt, type or ordered options | Requires `reopen: true`. Increments `promptVersion`, starts Open with no current conclusion. Earlier answers, wording and decisions remain historical evidence. |
| Any live state | `transition` to `obsolete` with reason | Terminal. Keeps the conclusion. Optional `replacementId` must point to a live question outside the retiring set. `branch: true` also retires live descendants, never publishes drafts or rewrites earlier retirements. |

Live means Open, Answered, Clarification or Resolved. Draft and Obsolete are excluded from progress. Review is a flag within Resolved, not an additional question. Run `progress(questions)` on all questions in scope, or on those for a single topic, not on just one page or once per respondent.

## Who is expected to answer?

A topic's `defaultRespondents` is `{mode: 'everyone'}` or `{mode: 'selected', userIds: [...]}`. New drafts normally have `respondents: {mode: 'topic'}`. Their `effectiveRespondents` follows the current topic, not the parent question. Publication fixes the selection and records the originating topic ID and revision in `respondentSource` when inherited. A missing stored selection means Everyone, including on old drafts. Everyone has no per-member denominator. Changing respondents does not change who can read or volunteer an answer.

Use the workspace's `members` (`id`, `name`, `eligible`) for selection, not the project directory. Keep the live `eligibilityToken` and Discovery revision with a publication or assignment preview. Refresh and review again after a conflict. For `setRespondents` send `questionId`, `respondents` and the preview token. Only send the mode and, for selected mode, 1–100 distinct eligible user IDs in the selection. Never echo `unavailableUserIds`, source, effective selections or coverage. Published questions require a concrete choice and must be unresolved.

Workspace, question pages and shared record pages expose `coverage.expected` and `coverage.clarification`. Each named slot contains `userId`, `answered`, `available` and `pending`. Count answered slots against **all** expected slots, including unavailable ones. For personal work take the union of pending user IDs on that question; a person can owe both an answer and clarification but has one task. Only unresolved published questions in Active can have pending slots. Completion suspends work; reopening recomputes it. Missing or inactive members are unavailable, not automatic successes. Rejoining does not revive an old request; explicitly reselect the person to count their current submission.

Example: Alex and Sam are expected. A volunteer replies: the question becomes Answered at **0 of 2**. Alex submits twice and Sam saves privately: **1 of 2**. Sam submits a conflicting reply: **2 of 2**, still not resolved. Transition to `clarification` with a reason and `clarificationUserIds: [samId]`. Only Sam is pending. Only Sam's later shared submission for this wording satisfies that round; a comment does not. The state remains Needs clarification until a decision. A new round replaces the previous one; retargeting the primary audience does not. Reopening unchanged wording reuses current answers, while new wording needs new answers.

## Changing direction

When replacing a pricing model, first publish its replacement. Move reusable follow-ups to the new parent using `moveQuestion {questionId, topicId, parentId, position}`. Omit `parentId` on a move to make it a root. Descendants travel with the question, preserving IDs, prompt versions, answers and decisions. A move cannot create a cycle, cross investigations or put a published item under a draft. Retire the old question with a reason and replacement link; set `branch: true` only if all remaining live descendants should leave progress. Otherwise live children stay reachable by their original parent IDs. Resolve or revisit dependent questions separately.

`questionPage({discovery}, query)` is an internal helper for the scoped read transaction. Filter by `topicId`, `parentId` (`null` for roots) and `filter` (`all`, `interview`, `outstanding`, `unanswered`, `review` or a state). Interview returns live questions only; outstanding includes unresolved and flagged decisions. Order is position then ID. Pass `next` back as `after` with unchanged filters; refresh after a tree edit. Limit defaults to 50, maximum 100. Use authoring/history reads for retired context.

## Resume a private answer

Only a signed-in browser session can use `GET /api/discoveries/:id/drafts`. Each page checks current membership and Active status. The only query parameters are optional `limit` (1–100, default 50) and `after` (the previous page's last question ID). For example, a page with `limit=2` might return `{"items":["101","107"],"next":"107"}`. Continue with `after=107` until `next` is absent.

These are the caller's saved question IDs in ascending ID order, not outline order. Consumed counters are excluded. Intersect all pages with the live outline, then use `GET /api/discoveries/:id/drafts/:questionId` for the first match in outline order. An explicit question link takes priority. A draft can change between reads or refer to older wording; check the current prompt and submitted answer before sharing.

The lookup is not cached and returns no answer text, file references or versions. API keys and MCP cannot access it, even for the same account. Private saves and lookups do not change shared progress, history, notifications, snapshots or exports.

## Contributions

- Submit `questionId`, `promptVersion` and either free `text`, valid `choices`, or a written `alternative`. Single and Yes/No accept one value (`yes` or `no` for the latter); multiple accepts distinct values. Explanations and up to 20 files are optional. A member revises their own response for this prompt version; another member's answer is a separate record.
- Browser draft PUT uses `{version: 0, content, baseAnswerRevision}` initially, then the returned version. Use the submitted answer revision you actually saw (zero for no answer). An independent submission does not rebase your private draft: compare the changes before explicitly updating the baseline. A consumed draft leaves only a private counter so an old tab cannot overwrite a later draft. Include `promptVersion` in content. Drafts may be incomplete. On conflict, fetch the draft and current question before reconciling; an earlier draft can still be read after a wording change. Submit explicit answer fields, not a pointer to a draft. Only a browser submission with a matching `draftVersion` and prompt version consumes it in the same transaction. MCP cannot consume a browser draft.
- Comments belong to answers, not the question tree. Only the author edits; the author or a project manager can remove. Removal leaves the attributable version history intact. Mention only current members.
- `publish` accepts 1–100 distinct IDs and returns the published records. `batch` accepts 1–20 question operations, counting each published ID, and returns results in input order. Use a single publication group for mutually dependent drafts. Publication alerts are grouped per recipient. Reopening targets eligible selected respondents, or prior answerers for Everyone. Ordinary answers do not notify the whole workspace.
