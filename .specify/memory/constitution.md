<!--
Sync Impact Report
- Version change: (unversioned template) → 1.0.0
- Rationale: First ratification. The template placeholders had never been filled;
  this establishes the initial governing document. Semantic version starts at 1.0.0.
- Modified principles: none (initial adoption)
- Added principles:
  - I. Policy Fidelity & Traceability
  - II. Standalone Module, Thin Seams
  - III. Append-Only Audit Trail (NON-NEGOTIABLE)
  - IV. Server-Authoritative Validation, Test-First
  - V. Role-Tailored, Token-Based UI
- Added sections:
  - Technology & Architecture Constraints
  - Development Workflow & Quality Gates
- Removed sections: none
- Templates / files reviewed for alignment:
  - .specify/templates/plan-template.md — Constitution Check gate references this file generically; no change needed
  - .specify/templates/spec-template.md — no constitution-specific tokens; OK
  - .specify/templates/tasks-template.md — no constitution-specific tokens; OK
- Deferred TODOs: none
-->

# TotalTaxi Constitution

TotalTaxi is the Taxi Management module for a modular HR platform. It digitises the
TotalEnergies Marketing Mauritius "Taxi Usage Policy" (CR-PROC-MU-RH-12, v3) — a
compliance-sensitive process that replaces a signed paper form. This constitution states
the non-negotiable rules that keep the module faithful to that policy, auditable, and
cleanly separable from the wider platform.

## Core Principles

### I. Policy Fidelity & Traceability

Every business rule MUST trace to a clause of the source policy (CR-PROC-MU-RH-12 v3) or
to a documented assumption in `specs/` when the policy is silent. Reason-code eligibility
preconditions, declaration requirements, booking deadlines, and approver routing MUST be
expressed as per-reason-code rule tables or data, never as scattered inline conditionals,
so a reviewer can compare the code to the policy row by row. Any intentional deviation
from the policy (including "accept but flag" behaviour such as late bookings) MUST be
called out in the spec and in code comments at the rule site.

Rationale: The module's value is that it is a trustworthy stand-in for a legal document;
rules that cannot be traced back to the policy cannot be defended in an audit or a
dispute.

### II. Standalone Module, Thin Seams

The module owns its own schema and MUST remain runnable on its own. It integrates with
the rest of the platform only through thin, injected ports: an authenticated
`CurrentUser` context, an Employee/Org data source (manager chain, ManCom flag,
vehicle/allowance eligibility), a notification port, and a payroll hand-off event for
salary-deduction recovery. This module MUST NOT implement authentication, organisation
management, or payroll processing itself. Each seam MUST keep the shape a shared platform
module would expose, so the local stub can later be swapped for the real service without
touching call sites.

Rationale: "Standalone now, pluggable later" only holds if the boundaries stay thin and
honest; business logic that leaks into a seam makes the eventual platform integration a
rewrite.

### III. Append-Only Audit Trail (NON-NEGOTIABLE)

Every request state transition and every authorisation action (submit, approve, reject,
clear-to-attend-work, book, complete, flag, confirm personal use, clear) MUST record an
immutable audit event capturing who acted, when, and the from→to change. Audit events are
never edited or deleted. Any operation that changes a request's status or its approval
state MUST write its audit event in the same transaction as the change, so the two can
never diverge.

Rationale: This trail is the digital replacement for the paper form's wet signatures and
is what HR and ManCom scrutiny will actually query; a gap or an editable entry destroys
its evidentiary value.

### IV. Server-Authoritative Validation, Test-First

All eligibility, declaration, booking-deadline, approver-resolution, sharing, and
personal-use rules MUST be enforced on the server against schema-validated (Zod) input.
Client-side hints and progressive disclosure improve UX but MUST NOT be the only place a
rule is checked. New or changed business rules MUST be delivered with automated tests
written before the implementation (Red-Green-Refactor). The enum value lists are the
single source of truth for valid reason codes, statuses, recovery methods, and match
statuses; no route or component may accept or emit a value outside them.

Rationale: A policy engine that trusts the client is not a policy engine; and rules this
consequential (they route approvals and create recoverable charges) need regression
protection from the first commit.

### V. Role-Tailored, Token-Based UI

Each screen MUST be designed for its role's real context: the booking form optimises for
speed and low cognitive load on a phone; HR Monitoring optimises for information density
and control on a desktop. UI components MUST consume shared theme tokens with semantic
roles (primary / error / success / warning / secondary, status colours) and MUST NOT
hardcode hex values or per-page style objects. Accessibility is baseline, not a later
pass: visible keyboard focus states on every interactive element, status conveyed by more
than colour alone, `aria` linkage between form fields and their errors, and WCAG AA
contrast. The notice "Taxi services are strictly for business use only. Personal use is
prohibited." MUST remain visibly present on the booking form at all times.

Rationale: The same app serves employees, managers, ManCom, and HR with opposite needs;
one generic look fails all of them, and retrofitting tokens or accessibility after the
component sprawl has set in is far more expensive than doing it once.

## Technology & Architecture Constraints

- **Client**: React 19 + TypeScript (strict) + Vite + MUI, routing via `react-router`.
  `oxlint` MUST pass and `tsc -b` MUST type-check clean before merge.
- **Server**: Node + Express + TypeScript + Prisma + Zod. The dev datasource is SQLite;
  enums are stored as strings whose values match their future Prisma-enum form so the
  datasource can move to Postgres / SQL Server without changing call sites.
- **Point-in-time data**: fields the paper form snapshots (position, department, and
  similar) are stored on the request at submission time, not live-joined.
- **Secrets**: never committed. `server/.env.example` MUST stay in sync with the
  variables the server actually reads.
- Introducing a new runtime dependency, framework, or datastore requires justification in
  the feature's plan against these constraints.

## Development Workflow & Quality Gates

- Features follow the Spec Kit flow: `/speckit-specify` → `/speckit-plan` →
  `/speckit-tasks` → `/speckit-implement`, with artefacts under `specs/<feature>/`.
- A spec MUST pass its quality checklist with no `[NEEDS CLARIFICATION]` markers before
  planning begins; unresolved unknowns are recorded under Assumptions with a reasonable
  default or escalated, not left implicit.
- Every pull request MUST: type-check and lint clean; include tests for new or changed
  business rules; preserve the audit trail (Principle III); and carry a reviewer
  confirmation that the change complies with these principles.
- Complexity that conflicts with a principle MUST be justified in the PR description, or
  the principle MUST be amended first. Unjustified violations block merge.

## Governance

This constitution supersedes other development practices for the TotalTaxi module. When a
practice and this document disagree, this document wins.

Amendments MUST be made by pull request that: states the rationale and the expected
impact; bumps the constitution version per semantic versioning — MAJOR for a
backward-incompatible governance or principle removal/redefinition, MINOR for a new or
materially expanded principle or section, PATCH for clarifications and wording; and
includes migration notes whenever an enforceable rule changes.

Compliance is reviewed at every pull request. Reviewers verify the principle checklist
above; anything that cannot be reconciled either gets an explicit, recorded justification
or is sent back. Runtime development guidance (templates, data model, business-rule
detail) lives in `.specify/templates/` and `docs/`, which must not contradict this
constitution.

**Version**: 1.0.0 | **Ratified**: 2026-08-31 | **Last Amended**: 2026-08-31
