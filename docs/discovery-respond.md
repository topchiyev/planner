# Responding to a Discovery

Open **Answer** or follow an inbox link (`?tab=interview&questionId=…`). You don't need access to a linked board. A Discovery member can respond while the Discovery is active. A project reader without membership can read shared answers but cannot contribute. Completed and archived interviews are read-only.

## Answer one question at a time

- An explicit link opens its question. Otherwise, Answer resumes private work first, even a draft on someone else's question. With no draft it opens your first pending direct request or clarification, then the first unresolved invitation to **Everyone** you haven't answered for its current wording. Each group follows outline order. Being caught up doesn't mean all questions are resolved.
- Read the topic, parent questions and prompt. A retired parent may provide context for a live question. Unpublished questions aren't in Answer. Expand the **answers and replies** count to read contributions, files and **Answer history** before responding.
- In the outline (**Questions** on small screens), choose **For me** for your requests, including answered ones, **Everyone** for open invitations or **All questions** to browse and volunteer. Use Tab to reach a filter and Space or Enter to select it. Changing filters or being removed as a respondent doesn't close your editor or submit anything. If your question falls outside the filter, choose **Show all questions** to return.
- **Previous** and **Next** follow the filtered outline. **Skip** and **Next unanswered** wrap once to find your next pending request or unanswered open invitation in that filter, never a request only for someone else. Sharing doesn't advance the editor. A personal clarification needs a new shared answer or revision after the request, even if you previously answered. Comments and private saves don't satisfy it.
- Type text, select the indicated choices, or choose **Other** or **Write an alternative instead**. An explanation and attachments are optional and aren't answers by themselves. Use Tab and Shift+Tab between controls, arrow keys in a radio group, Space for a checkbox and Enter on a button.

## What is saved?

Only the **active response** is autosaved and sent when you share. Switch back to recover the other input while editing this question. The explanation and attached files stay with either response. The inactive text or selection isn't part of the private save: another device won't see it. Sharing, discarding changes, leaving the editor, adapting to changed wording or losing access clears that temporary input.

Wait for **Private draft saved** before switching devices. Drafts and staged uploads are private to your signed-in account. They don't count as answers, trigger alerts or enter shared history, snapshots or exports. A brief disconnect can recover pending edits in the same open session after access is checked again. Reloading or closing the page can lose unacknowledged edits. Losing membership removes the private editor, even if you retain project read access.

If saving fails, keep the page open and choose **Retry** after reconnecting. Let uploads and saves finish before navigating. If another device saved a different version, copy your local edits before choosing **Discard local changes and reload draft**. A submission through MCP, even by the same account, doesn't replace a browser draft. Compare the updated answer before choosing **Keep my draft**. If the prompt changed, review the new wording before adapting the draft and select the options again. Refresh shared changes separately if sharing fails.

## Sharing and discussion

**Share answer** makes your response and its files visible to everyone allowed to read this Discovery, including readers without access to any linked card. Check the contents before sharing. Wait for **Answer shared**. You stay on the question; choose **Next unanswered** when ready, if available. There's no final questionnaire submission.

Choose **Revise your answer**, make changes and use **Share revision**. Earlier submissions retain their original wording, options and file evidence. Detaching a file from a revision does not erase historical copies. Files open through authenticated Discovery downloads, not public links. Responses to an earlier prompt are separate from answers to the new wording. Sharing on a resolved question can flag it for review without replacing the conclusion.

Use **Comment on this answer** under the relevant response. Select people under **Mention members** to notify them; plain text alone doesn't select a recipient. Only the author can edit a comment. The author or a project manager can remove it from discussion, but removal remains in history. For a separately tracked follow-up, create a child question in **Review**. Comments aren't private autosaved drafts: post them before navigating away.

## Notifications

Check Planner's bell for invitations, grouped publications, new assignments, clarification requests, reopenings, mentions and comments on your answers. Publication groups summarize counts and topics. Follow the link to catch up; marking a displayed group read should leave later events unread. Ordinary submissions and private saves don't alert the group. You shouldn't receive alerts for your own actions or new member alerts after losing membership. Agent reads don't mark your inbox read.

## Integration walkthrough (synthetic accounts)

1. In an isolated active Discovery, use members A and B, plus C with neither membership nor full project read rights. Publish two questions together as A. Expect one publication group for B, none for A or C.
2. As B on a narrow screen, use the keyboard to type a response on question one, switch to an alternative and attach a file. Wait for **Private draft saved**. On B's second device, verify the alternative and attachment resume but the inactive input does not. On the first device, skip ahead, accepting the loss of inactive input, and share question two first. A should see only the submitted answer, not the draft, staged file or a routine answer alert.
3. Return to question one on the first device. Edit the same draft on both devices. Expect the stale save to warn, not overwrite. Reconcile and submit. As A, download the file, comment and mention B. Check B's inbox and follow the question link. As B, revise the answer; verify the earlier file remains in history. Check A cannot edit B's answer and B cannot edit A's comment. Check manager removal preserves attribution in history.
4. As C, try direct workspace, draft and file URLs. Expect denial and no inbox entries. Remove B while the editor is open and verify private controls disappear. Recheck file access against B's remaining permissions.

Local component check from `client/`: `node --test src/components/discovery/Interview.browser.mjs` (requires the installed Playwright Chromium). It uses intercepted pages and an in-memory provider, not a running Planner server. The walkthrough above requires integrated authorization, file storage and inbox services.
