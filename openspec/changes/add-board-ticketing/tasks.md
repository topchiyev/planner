# Tasks

## 1. Board register and configuration

- [ ] 1.1 Add board settings, durable per-kind counters, optional card identity fields and partial compound indexes. Run Mongo initialization twice against existing cards and verify no backfill, global prefix constraint, or collision between Generic cards.
- [ ] 1.2 Implement authorized board configuration, prefix normalization and history preservation; update board API docs and test unauthorized updates, blank prefixes, two boards using `WS`, disable/re-enable, and retained cards already in Trash.

## 2. Card commands and references

- [ ] 2.1 Implement transactional server issuance shared by create and duplicate. On a replica set, test all four choices, independent boards and kinds, concurrent same-kind creates, rollback, restart, and 999→1000.
- [ ] 2.2 Extend REST create/duplicate inputs and authorized board/card/realtime payloads; document `ticketKind` and server-owned fields. Test missing, unknown and forged values, unnumbered legacy creates, allowed Generic-source copies with a fresh classification and post-commit events. Test Generic→tracked, tracked→Generic and tracked→other edits are rejected without card or counter changes.
- [ ] 2.3 Enforce card-level move/copy rules in shared commands. Test Generic moves and copies in both directions, ticketed same-board list moves, rejection of every ticketed copy (including same-board) and every ticketed cross-board move, including after disablement.
- [ ] 2.4 Cover list transfers, bulk placement and deletion paths. Test atomic rejection of mixed cross-board moves, allowed all-Generic transfers, normal Trash/restore/delete and container cleanup. Delete the last remaining ticket, restart, and verify issuance resumes at the next index.
- [ ] 2.5 Extend MCP create/duplicate schemas and record projections. Document and test ticketed move/copy refusal, Generic transfer permissions, idempotent creates and normal approved deletion without number reuse; confirm unapproved deletion is still denied.

## 3. Board experience

- [ ] 3.1 Add the localized toggle, prefix field, code preview and transfer rules and non-reuse explanation to board settings; browser-test access, validation, save and reload for a project manager and an ordinary member.
- [ ] 3.2 Make choosing a ticket kind the first step of every enabled-board create or allowed copy, including quick-add, keyboard and paste paths. Browser-test that Generic is explicit, consecutive creates reset the choice, and existing layout selection and disabled boards still work.
- [ ] 3.3 Render the committed code beside the title on card surfaces and in details; hide copy and cross-board move for ticketed sources only. Verify normal archive, Trash, restore and delete controls for authorized users of both kinds. Verify narrow/wide and light/dark views, keyboard access, and updates in a second session. Verify card details display classification read-only. Document immutable classification and board-local uniqueness for users.

## 4. Integration acceptance

- [ ] 4.1 Run the native build and server/client suites. With two boards sharing `WS`, create FR, CR, BG and Generic through browser, REST and MCP; verify stable codes after restart, card-specific transfer rules and permanently retired numbers after deletion, and unchanged behavior on an ordinary board.
