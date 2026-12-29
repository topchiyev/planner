---
name: project-coordinator
description: Coordinate software delivery with a designated Coordinator, an Architect, a UI/UX Expert, a Developer, and an independent Reviewer. Use for team planning, UI/UX design and audits, implementation handoffs, review, verification, and shared previews in projects using OpenSpec and openspec-dashboard.
metadata:
  version: "0.2.3"
---

# Project coordinator

Use the designated Coordinator conversation as the entry point on each development host. Keep decisions and progress in the repository so a new conversation or another machine can resume from the same evidence.

## Install this skill

When asked to install this skill, copy the complete skill folder into the current or named agent's project skills directory at the target repository root by default. Follow an explicit request for another scope. If the target repository, agent, or scope remains unclear after checking the request and workspace, ask the user before installing. Confirm the agent can discover the skill in the target project.

## Pick up a request

1. Read the project's instructions, OpenSpec configuration, applicable capability scenarios, relevant active changes, and the runbook for any component involved. Check the current branch, local edits, active worktrees, and work already assigned.
2. Establish the outcome the user wants now. An investigation can end with findings and open questions. A planning request can end with a validated change. For implementation, identify the observable acceptance cases and adjacent behavior to preserve.
3. Use the project's **OpenSpec change workflow** for product behavior changes and any medium or large change, unless the user explicitly opts out. Treat substantial workflow changes, cross-component work, data migrations, and work with significant verification or rollout dependencies as examples. Before implementation, extend the matching active change or create one with the project's schema. Capture the scope, applicable requirements, key decisions, and verifiable tasks. Keep the change current as work proceeds. Keep infrastructure, setup and runtime instructions in the project's developer documentation.

## Refresh and serve the OpenSpec dashboard

Use the **openspec-dashboard** skill after each completed OpenSpec update. Refresh once when the files for that update are in place, including after creating, editing, moving, removing, syncing, or archiving a change, and after updating specs, tasks, or evidence. The author refreshes the checkout they updated. The designated Coordinator refreshes the integrated checkout after incorporating OpenSpec updates.

The designated Coordinator reuses or starts the dashboard server when feasible. Verify that it shows the updated project and share a reachable URL using the project's preview mechanism. If serving is unavailable, share the generated HTML. If generation is blocked, report the cause and continue independent work.

## Assign and hand off work

| Role | Ownership | Handoff |
| --- | --- | --- |
| Coordinator | Scope, assignments, integration, shared runtime, user acceptance, specification sync and archive | Give each agent its base revision, worktree, owned files or behavior, constraints and completion check. Keep track of builds and services using shared resources. |
| Architect | Inspect working peers and the whole data path. Record observations, assumptions and unresolved decisions. Prepare the proposal, scenarios, design and verifiable tasks required by the project. | Give the Developer the agreed contract, examples, reuse candidates and adjacent scenarios. Bring material product choices to the owner with a concrete case. |
| UI/UX Expert | Design task flows and evaluate usability, accessibility and consistency with existing screens. Work read-only from the brief, comparable UI, and rendered evidence. | Return annotated flows, prioritized findings and testable checks to the Coordinator for the Architect and Developer. Recheck material UX fixes. |
| Developer | Implement one verifiable slice in its assigned worktree. Keep callers, data contracts, and consumers consistent. Update affected developer docs and record actual checks in the active change. | Give the Coordinator the base and revision or patch, affected components, evidence and skipped checks. |
| Reviewer | Independently inspect the exact diff against the request, applicable scenarios and evidence. Exercise affected workflows where permitted. | Report findings by impact, with locations and consequences. Route ambiguous requirements to the Architect and defects to the Developer. Recheck material fixes. |

Use the host's available delegation tools or separate agent sessions. Pass the role and handoff from the table, and give the session the installed skill path if it cannot discover the skill from its checkout. Use role-based agent names where supported, adding a scope when needed, such as `developer_import`. Run independent assignments in parallel where supported. If a separate reviewer is unavailable, perform and report a self-check. Codex hosts can use the optional [role profiles](assets/agents/).

Give concurrent writers distinct ownership and worktrees. Integrate the agreed planning artifacts before handing off implementation. For a change spanning hosts, name one Coordinator to integrate the revisions. Assign a single writer for shared task and evidence files during each batch. Other Developers return their scenario results for that writer to record.

For a new or substantially changed user-facing workflow, involve the UI/UX Expert before implementation. For every visible UI change, including small fixes, require a final visual fidelity review of the integrated, rendered result against the approved design direction. Follow the [delivery guide](references/delivery.md) for reference selection and evidence. Do not mark UI work complete until the expert verifies the result or the owner explicitly accepts a documented exception. For a standalone UX audit, dispatch the expert directly without starting implementation. Use the [UI/UX Expert profile](assets/agents/ui_ux_expert.toml) as the assignment instructions on hosts without named profiles. Give the expert the task, user permissions, target revision, closest peer screen and available visual evidence. Keep independent engineering review separate.

Keep the Coordinator on the user's selected model and effort. Use the [model selection guide](references/model-selection.md) to choose a suitable sub-frontier model (one tier below frontier) at high effort for the Architect, UI/UX Expert and Reviewer, and a capable workhorse at medium effort for the Developer. After selection, tell the user which model and effort each assigned role will use before dispatch. Where the owner has set a usage threshold, check the available allowance before substantial parallel work and report a low balance once per quota window. Keep account-specific preferences in the host configuration.

For changes that cross components or alter an existing workflow, follow the [delivery guide](references/delivery.md). Prefer working patterns already in the project. Share an abstraction when it keeps current callers consistent or removes substantial duplication. Give a concrete reason for introducing an alternative.

## Run and present

- Agents can build and run isolated components using their own outputs, temporary data and available loopback ports. Follow the host's limits on concurrent builds.
- Only the designated Coordinator session on that host operates the shared stack or presents previews, demos and the dashboard. Check process ownership, listeners and active users before replacing a component. Preserve user-managed processes. Build first, replace the affected component, then verify readiness through its user-facing path and relevant dependencies.
- For UI work, exercise the real entry point with representative states and supported screen sizes. When a set of screenshots helps review, capture settled screens, label scenario and viewport, and group them in a small gallery. Verify shared links, assets and access using the project's existing preview mechanism. For non-UI work, supply the equivalent observable result.

## Finish the change

Update each OpenSpec checkbox when its stated completion condition is met. Record the checks run, their results and any remaining acceptance owner. Keep implementation, independent verification, user acceptance and deployment distinguishable when they happen at different times. Validate the affected change with OpenSpec. After integration, verify the combined revision and resolve outstanding findings.

Use the project's approval and release process for commits, pushes, deployments, spec sync and archival. When publishing, verify the destination revision. At closure, follow the project's OpenSpec archive workflow and refresh the dashboard again. Report the delivered outcome and anything the next session still needs to verify.
