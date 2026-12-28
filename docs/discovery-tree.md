# Discovery questions and review

## Prepare and publish

In **All questions**, add a topic with an optional introduction. Add a question at the topic level or use **Add follow-up** on a question. Choose free text, Yes/No, single choice or multiple choice. For choices, enter one distinct option per line. Question drafts are shared with Discovery readers, not private notes. They are not interview questions until published.

Only members can author questions. Draft workspaces allow preparation; in an Active workspace, select one or more drafts and choose **Publish selected**. Include unpublished parents in the same selection. The tree sends one publication command, parents first. Check the selection again after a shared revision changes. Completed and archived interviews are read-only.

Use Tab to reach a topic or question's up/down arrow and Enter or Space to reorder it among its siblings. **Move subtree** puts a question and all its descendants at the end of another sibling list. Select the destination topic and either **Top level** or a parent question, then adjust the order with the arrows. No dragging is required. Deep rows show the parent and level even when indentation is limited.

## Change direction without losing evidence

1. Before changing direction, consider capturing a named snapshot. For example, suppose pricing changes from per-event to subscription, but a resolved exemptions question still applies.
2. Create and publish the subscription question. On the exemptions question, use **Move subtree** to put it under the new parent. Verify that its follow-ups and conclusion are still present. A move does not rewrite a prompt or reopen a decision.
3. On the old pricing question, choose **Review status → Mark obsolete**. Record the reason and optionally select the published replacement. Leave **Also retire all descendants** unchecked to retire only the parent. Check it only if the entire remaining branch is obsolete.
4. Use **Show branch** to inspect the retired context, reason and replacement. Live children of a retired parent still count toward progress and appear in their respective status filters. Other conclusions remain in place. Use **Open in interview** on any live question to answer that question directly.

## Resolve and revisit

Filter **Show** by status to find outstanding work. **Needs review** is separate from status: an edited or late response can flag a resolved question without changing its conclusion. Use **Review status** to request clarification with a reason and optional member notifications, or to resolve with a written conclusion, reason and selected answer revisions. Each question counts once, regardless of the number of contributors.

Open an answer reference beneath a conclusion to inspect the cited revision, not the latest text. Use **Load more** if the cited revision is on a later page. **Question history** shows prompt versions, options, placement, status, reasons, decisions and their evidence with actor, channel and time. Compare those references with current answers before reaffirming or revising a conclusion. A revised answer is not automatically selected as evidence for the next decision.

**Reopen unchanged question** retains current responses. Editing a published prompt, type or options instead requires explicit confirmation to reopen with new wording; only submissions for the new prompt version count. If the Discovery changes during editing, copy any unsaved text, close the editor and review the latest state before retrying.

## Integration checks

`Questions.jsx` reads the provider's `topics`, `questions`, `answers` and `members` projections. The provider handles expected revisions and refreshes. The tree uses `saveTopic`, `saveQuestion`, `moveQuestion`, `publish` and `transition`. Reopening unchanged wording requests `state: 'open'`; the server determines the resulting status from current submissions. History uses `GET /api/discoveries/:id` with `view=history`, `kind=question` or `kind=answer`, `entityId` and optional `after`. Evidence matches both answer ID and revision.

From `client/`, run `npm test -- --runInBand src/components/discovery/tree.test.js`. For an integrated check, repeat the pricing example at 375px and desktop width with keyboard controls. Revise a cited answer as a second member, inspect both versions, then verify the review flag clears after an explicit decision. Confirm a nonmember reader can inspect history without seeing authoring controls.
