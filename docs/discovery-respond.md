# Responding to a Discovery

Open **Interview** from the Discovery, or follow an inbox link (`?tab=interview&questionId=…`). You don't need access to a linked board. A Discovery member can respond while the Discovery is active. A full project reader without membership can read shared answers but cannot contribute. Completed and archived interviews are read-only.

## Answer one question at a time

- Read the topic, parent questions, current prompt and discussion. You can see other answers without submitting yours. A retired parent may still provide context for a live question. Draft questions aren't in the interview.
- Use **Previous**, **Next**, or **Go to question** to work in any order. **Skip to next unanswered** looks ahead for a question you haven't answered for its current wording. Skipping doesn't submit or change progress. There's no final questionnaire submission.
- Type a response, choose one or more options as indicated, or use **Write an alternative instead** (for example, “I’m not sure yet”). An alternative replaces your selection or text. Add an explanation and attach files as needed.
- Use Tab and Shift+Tab between controls, arrow keys in a choice group, Space for a checkbox and Enter on a button. Moving between questions focuses the new prompt. Wait for **Private draft saved** before leaving, switching tabs or changing devices. In-interview navigation and submission pause during unsaved changes.
- If saving fails, keep the page open. Retry after reconnecting. If another device has saved a different version, copy your local changes before choosing **Discard local changes and reload draft**. Reconcile against the loaded version. If the prompt changed, review the new wording before adapting your draft; select the options again. Refresh shared changes separately if submission fails.

## Authorship and files

Your browser draft and staged uploads are private to your signed-in account. They don't count as answers, trigger alerts or enter shared history, snapshots or exports. An MCP submission, even under the same account, is independent of your browser draft. Losing membership removes the private editor, even if you retain project read access.

**Submit answer** shares the response and its files with everyone allowed to read this Discovery, including readers without access to any linked card. Check the contents before submitting. Files open through authenticated Discovery downloads, not public links. A file name may appear as its identifier when its metadata is unavailable.

For your own current answer, change the response and choose **Submit revision**. Earlier submissions retain their original wording, options and file evidence in history. Detaching a file from a revision does not erase historical copies. Responses to a replaced prompt are separate from answers to the new wording. Answering a resolved question can flag it for review; it doesn't replace the conclusion.

Post a comment **under the relevant answer**. Select people under **Mention members** to notify them; plain text alone doesn't select a recipient. Only the author can edit a comment. The author or a project manager can remove it from the discussion, but removal remains in history. For a separately tracked follow-up, create a child question in the authoring view. Comments aren't private autosaved drafts: post them before navigating away.

## Notifications

Check Planner's bell for invitations, grouped publications, reopenings of questions you answered, mentions and comments on your answers. Publication groups summarize counts and topics. Follow the link to catch up; marking a displayed group read should leave later events unread. Ordinary submissions and private saves don't alert the group. You shouldn't receive alerts for your own actions or new member alerts after losing membership. Agent reads don't mark your inbox read.

## Integration walkthrough (synthetic accounts)

1. In an isolated active Discovery, use members A and B, plus C with neither membership nor full project read rights. Publish two questions together as A. Expect one publication group for B, none for A or C.
2. As B on a narrow screen, use the keyboard to save a partial answer with a file on question one. Skip ahead. On B's second device, verify the draft loads; submit question two first. A should see only the submitted answer, not the draft, staged file or a routine answer alert.
3. Edit the same draft on both devices. Expect the stale save to warn, not overwrite. Reconcile and submit. As A, download the file, comment and mention B. Check B's inbox and follow the question link. As B, revise the answer; verify the earlier file remains in history. Check A cannot edit B's answer and B cannot edit A's comment. Check manager removal preserves attribution in history.
4. As C, try direct workspace, draft and file URLs. Expect denial and no inbox entries. Remove B while the editor is open and verify private controls disappear. Recheck file access against B's remaining permissions.

Local component check from `client/`: `node --test src/components/discovery/Interview.browser.mjs` (requires the installed Playwright Chromium). It uses intercepted pages and an in-memory provider, not a running Planner server. The walkthrough above requires integrated authorization, file storage and inbox services.
