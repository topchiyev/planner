# Discovery questions and review

## Find the next question

Open **Review**. The outline (the **Questions** sheet on phones) selects one question. Switching between Review and Answer keeps a live question selected. Use the filter below the prompt to choose a queue, then **Next in queue** to work through it in outline order. The outline remains available for jumps outside the filter.

- **Needs review** counts flagged live questions, not disagreements or the number of people answering. A new or revised response after resolution flags the question without replacing its conclusion.
- **Outstanding** includes unresolved live questions and flagged live questions, counting each once.
- **All** includes shared unpublished and obsolete questions. Individual state filters are also available. A live child of a retired parent still counts toward progress.

A refresh can leave the selected question outside a queue. Check the message below the filter; choosing another queue does not change any question's status.

## Prepare and publish

Members can prepare questions in Draft and Active Discoveries. Use **+ (Add or publish questions)** → **Add topic** for a title and optional introduction. Choose a topic and **Add question**, or select a parent and use **+ → Add follow-up**. Choose free text, Yes/No, single choice or multiple choice. Enter one distinct choice per line.

A **Shared, unpublished** question is visible to Discovery readers. It isn't a private answer draft and doesn't appear in Answer. Choosing respondents does not change who can read the question or who can volunteer an answer.

Under **Who should answer?**, choose **Everyone** (an open invitation) or **Selected members** (1–100 active Discovery members). A new topic starts with Everyone. New questions and follow-ups start with **Use topic default**, regardless of the parent question's audience. Changing the topic default or moving a branch changes the audience of inheriting drafts only. An explicit Everyone or selected list overrides the default. Older questions without a setting remain open to Everyone unless you change them.

### Example: ask Alex seven registration questions

1. In Draft, select Alex on each of the seven existing questions, or set Alex as the Registration topic default and check that all seven use it. Preparing questions sends no alerts. Only a manager can activate the Discovery.
2. Once Active, open **+ → Publish shared questions** or **Publish questions** on an unpublished question. Select the seven drafts, including any unpublished ancestors (up to 100 drafts at once). Check the names on each row before choosing **Publish selected**. If Alex is the only respondent and someone else publishes, Alex receives one notification for seven questions; other readers receive none. No one receives their own alert.
3. If the Discovery or eligible members changed, refresh and check the new preview before retrying. An unavailable selection blocks publication of the whole group. Correct the topic default or override the affected drafts. A returning member who left and rejoined must be selected again.

Publication fixes the audience. To correct an unavailable respondent or change responsibility on a live, unresolved question, use **… → Change respondents**. Select active members or explicitly choose Everyone. Only newly selected members without a current answer get assignment alerts. This preserves wording, replies and any separate clarification request. Reopening retains the audience; changing the wording requires fresh answers. Completed and Archived interviews are read-only.

## Decide from evidence

1. Compare the current answers under **Evidence**. To ask for clarification instead of resolving, open **… (Question and topic actions)** → **Request clarification**, give a reason and optionally select who should clarify. Only a later shared answer or revision by each requested member satisfies their request. A mention or comment does not count. A new request replaces the previous round; leave recipients unset for an undirected clarification. You can decide with partial coverage.
2. Select the answers to cite. Choose **Resolve**, enter a conclusion and reason, then **Save decision**. A selection refers to the exact revision shown. If an answer changes before saving, the selection becomes invalid. Read the updated answer, then reselect it or remove the changed citations. The written decision stays in place. If the question itself changed, check the latest wording and decision before acknowledging the change.
3. Open a citation beneath a conclusion to inspect the person, excerpt, revision and complete original response. Older evidence loads from authorized history, not from today's answer. A missing contributor name or unavailable revision is labeled rather than replaced by an identifier or a newer quote.
4. To reaffirm or supersede the decision, select current evidence, choose **Reaffirm or revise conclusion**, retain or change the text and provide a fresh reason. Alternatively, **… → Reopen unchanged question** keeps the current responses. Finish or cancel pending decision edits before requesting another status change.
5. **… → Question history** shows prompt versions, options, placement, status, reasons, decisions and citations with actor, channel and time. Use **Load more** for later events and **Inspect cited answer** for older evidence.

## Change direction without losing evidence

Try this entirely in Review with an Active Discovery. Before a major change, consider capturing a named snapshot.

1. Suppose pricing changes from per-event to subscription, but a resolved exemptions question still applies. Create and publish the subscription question.
2. Select exemptions and use **… → Move subtree**. Choose the destination topic and the new parent (or **Top level**). Save to append the branch. Verify the follow-ups and conclusion remain. A move preserves identity, wording and answers.
3. Use Tab and Enter or Space on the up/down arrows in **…** to adjust the question among its siblings. The topic selector in that menu provides **Edit topic** and separate topic arrows. No dragging is required.
4. On the old pricing question, choose **… → Mark obsolete**. Record a reason and select the subscription question as the replacement. Leave **Also retire all published descendants** unchecked to retire only the parent. Open the **Obsolete** filter and follow the replacement back to the new question in Review.
5. On a published question, choose **… → Edit question** to change wording, type or options. Confirm reopening with new wording. Verify the earlier decision remains in **Question history**, while only answers for the new prompt version count as current evidence.

## Integration checks

`Questions.jsx` uses the shell's `workspace.selected`, `tree` and `navigate`, the Discovery provider's authorized projections and commands, and `useLeaveGuard` for pending decisions and editor changes. `review.js` validates selected answer IDs and revisions before `transition`. The provider also supplies the expected Discovery revision. `ReviewHistory.jsx` reads `GET /api/discoveries/:id` with `view=history`, `kind=question` or `kind=answer`, `entityId`, `throughRevision` and an optional `after` cursor. A new authorized read invalidates loaded history.

From `client/`, run `npm test -- --runInBand src/components/discovery/{tree,review}.test.js` and `node --test src/components/discovery/Review.browser.mjs`. The isolated Chromium fixture records commands; it does not deliver notifications. In the integrated workspace, repeat the pricing example at phone and desktop widths. Revise a cited answer as another member, inspect both versions, and verify the review flag clears after an explicit decision. Check that a retained nonmember reader can inspect history without contribution controls.
