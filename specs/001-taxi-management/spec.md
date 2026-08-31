# Feature Specification: Taxi Management Module

**Feature Branch**: `001-taxi-management`

**Created**: 2026-08-31

**Status**: Draft

**Input**: User description: "Taxi Management module for TotalTaxi, a modular HR platform. Base the specification on the source material already in this repo: the TotalEnergies 'Taxi Usage Policy 160626.pdf' (CR-PROC-MU-RH-12 v3) and the existing docs, docs/taxi-management-module-spec.md (data model, workflow, business rules derived from the policy) and docs/ui-ux-design-requirements.md (UI/UX requirements by role and screen). Generate the project's baseline specification from these."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Employee books and tracks a taxi (Priority: P1)

An employee who is not eligible for a company vehicle or transport allowance needs a company-arranged taxi — for authorised overtime, a night shift, an off-site appointment, a company event, an airport transfer, or being sent home for medical/compassionate reasons. They fill in a digital booking form stating the reason, journey, and timing; their manager (N+1) approves it; the employee books the taxi and later marks the trip complete.

**Why this priority**: This is the core, highest-volume path (six of the eight policy reasons) and is what directly replaces the current paper "Taxi Booking Form." Without it, nothing else in this feature has a reason to exist.

**Independent Test**: Can be fully tested by an employee submitting a request under any of reasons A–F, having it approved by their manager, booking it, and completing it — delivering a working digital replacement for the paper process end to end, with no dependency on the other stories.

**Acceptance Scenarios**:

1. **Given** an employee without a company vehicle who stays past 16:30 with at least 2 hours of authorised overtime, **When** they submit a taxi request with reason "Overtime" and confirm that alternative transport has been exhausted, **Then** the request is routed to their manager for approval and cannot be booked until approved.
2. **Given** an employee is sent home due to ill health, **When** they submit a taxi request with reason "Medical," **Then** the request does not require the alternatives-exhausted confirmation, reflecting the urgency of the situation.
3. **Given** an approved request, **When** the employee records the taxi's contact number to confirm the booking, and later marks the trip as completed, **Then** the request's status reflects Approved → Booked → Completed, and a full record of who did what and when is retained.
4. **Given** two employees each submit an overtime taxi request to the same locality with overlapping pick-up times, **When** the second request is submitted, **Then** the first is surfaced as a possible shared ride rather than silently ignored or auto-merged.
5. **Given** a request is submitted after the applicable policy deadline (e.g. after 15:00 the same day for weekday overtime), **When** it is submitted, **Then** it is still accepted but clearly marked as a late booking.

---

### User Story 2 - ManCom authorises emergency and exceptional taxi use (Priority: P2)

During a major incident, or under exceptional circumstances not covered by the standard reasons, an employee needs a ManCom member's direct authorisation — for emergency work, this includes being cleared to attend work at all, separately from being cleared to book the taxi.

**Why this priority**: These cases are rarer than Story 1 but carry the highest compliance sensitivity — a major-incident response with no clear authorisation trail is a real organisational risk. It builds directly on Story 1's request/approval mechanics, extending them with a stricter approver and, for emergencies, an extra authorisation step.

**Independent Test**: Can be tested by submitting a request with reason "Emergency Work" or "Exceptional Case" and confirming it is blocked from ManCom-level approval until routed to an actual ManCom member — and, for emergency work, that a second, separate "cleared to attend work" authorisation is required before the booking approval can proceed.

**Acceptance Scenarios**:

1. **Given** a request with reason "Emergency Work," **When** the employee submits it, **Then** the system requires a ManCom member's clearance to attend work, and only then allows a (separate) ManCom approval to book the taxi.
2. **Given** a request with reason "Exceptional Case," **When** the employee submits it, **Then** it may only be approved by a ManCom member, not by the employee's regular N+1 manager.
3. **Given** an employee's resolved approver for a ManCom-only reason is not actually a ManCom member, **When** the request is submitted, **Then** the system does not allow that approver to approve it.

---

### User Story 3 - HR reconciles vendor invoices and recovers personal-use costs (Priority: P3)

Once a month, HR receives a detailed usage report and invoice from the taxi vendor. HR needs to confirm that billed trips correspond to authorised requests, investigate anything that doesn't, and — where an employee is found to have used the service for personal benefit — recover the cost and track repeat abuse for disciplinary follow-up.

**Why this priority**: This is the compliance/cost-control backstop for the policy ("Taxi Monitoring" and "Taxi for Personal Use" sections) and is meaningful on its own once Stories 1–2 have produced a body of requests to reconcile against — it does not block employees or managers from using the booking flow.

**Independent Test**: Can be tested by importing a vendor invoice/report, confirming that trips matching an existing booked/completed request are automatically identified, that unmatched or disputed lines are left for manual review, and that flagging a trip as personal use produces a recoverable charge against the right employee.

**Acceptance Scenarios**:

1. **Given** a monthly vendor invoice/report has been received, **When** HR imports it, **Then** each billed trip is automatically matched to a booked/completed request wherever the date and route are unambiguous, and left unmatched otherwise.
2. **Given** a completed trip is found to have been used for personal benefit, **When** HR confirms it as personal use with an amount and a recovery method, **Then** a recoverable charge is created against the employee, requiring documented employee consent if recovery is via salary deduction.
3. **Given** an employee already has one confirmed personal-use charge in the past 12 months, **When** a second is confirmed, **Then** it is flagged for disciplinary follow-up, matching the policy's "repeated abuse" provision.

---

### Edge Cases

- What happens when an employee has no manager (N+1) on file to approve their request? The system must block submission with a clear message rather than leaving the request unrouted.
- What happens when a ManCom-only reason (Emergency Work, Exceptional Case) has no resolvable ManCom approver? The system must not silently fall back to a non-ManCom approver.
- What happens when a vendor invoice line cannot be confidently matched to any request, or matches more than one? It must be left for manual HR review, never auto-assigned on a guess.
- What happens when an employee wants to cancel a request they submitted? Cancellation is only allowed before the request is approved; once approved/booked, only the monitoring/reject path applies.
- What happens when waiting-time charges are incurred because an employee wasn't ready for a booked taxi? This must be visible during reconciliation, since it ties back to a cost the employee is responsible for avoiding.
- What happens when a late booking is submitted for a genuinely urgent reason? It must still be accepted (never hard-blocked) but visibly flagged, since Story 2's emergency path exists precisely for urgent, after-the-fact-authorised situations.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST restrict taxi requests to the eight policy-defined reasons (Overtime, Night Shift, Appointment, Company Event, Airport Transfer, Medical, Emergency Work, Exceptional Case), each with its own eligibility rule.
- **FR-002**: System MUST require the employee to confirm that all alternative transport options have been exhausted before submitting a request, except when the reason is Medical/compassionate, where this confirmation is not required.
- **FR-003**: System MUST route each request to the employee's manager (N+1) for approval by default, and specifically to a ManCom member when the reason is Emergency Work or Exceptional Case.
- **FR-004**: System MUST require, for Emergency Work requests only, two distinct ManCom authorisations in sequence: clearance to attend work, followed by a separate approval to book the taxi.
- **FR-005**: System MUST evaluate every submission against the policy's booking-timing rules (same-day cut-off for weekday overtime/night shift; multi-day lead time for weekend/holiday airport transfers; prior-working-day cut-off for weekend/holiday overtime) and clearly flag submissions that miss the applicable deadline, without blocking them.
- **FR-006**: System MUST track each request through its full lifecycle — submitted, approved or rejected, booked, completed — and support an employee cancelling a request before it is approved.
- **FR-007**: System MUST retain a complete, unchangeable record of who took each action on a request and when, so that it can serve as the compliance record the paper form's signatures previously provided.
- **FR-008**: System MUST identify other pending overtime requests heading to the same locality within a similar time window and present them as possible shared-ride candidates, without automatically combining them.
- **FR-009**: System MUST support importing the taxi vendor's periodic invoice/usage report and automatically matching billed trips to booked or completed requests by date and route, leaving anything ambiguous for manual review.
- **FR-010**: System MUST allow HR to flag a request for review and, upon confirming personal use, create a recoverable charge against the employee, requiring documented employee consent when the recovery method is a salary deduction.
- **FR-011**: System MUST detect when an employee has more than one confirmed personal-use charge within a trailing 12-month period and flag this for disciplinary follow-up.
- **FR-012**: System MUST present the booking form with the same information the paper form (Appendix 1) captures: employee identity, position and department, declaration, reason, journey (from/to), date, pick-up time, taxi contact number, and who booked and who authorised the request.
- **FR-013**: System MUST keep the notice "taxi services are strictly for business use only, personal use is prohibited" visibly present on the booking form at all times.
- **FR-014**: System MUST make the count of requests awaiting a given approver's decision visible to that approver, and make a request's full action history visible to the employee, their approver, and HR.

### Key Entities *(include if feature involves data)*

- **Employee**: A person who can request or approve taxi use — represented with their role in the org chart (their manager), whether they sit on ManCom, and whether they already have a company vehicle or transport allowance (which determines their base eligibility).
- **Taxi Booking Request**: The digital equivalent of the paper form — who requested it, the reason, the journey and timing, its current status, who approved it (if anyone), and any late-booking or personal-use flags.
- **Action History**: The ordered record of everything that happened to a request — submitted, approved, rejected, booked, completed, flagged, cleared — with who did it and when.
- **Vendor Invoice / Invoice Line**: The periodic billing record from the taxi vendor, broken down into individual trips, each either matched to a request, left unmatched, or disputed.
- **Personal-Use Charge**: A cost recovered from an employee following a confirmed instance of personal use, including how it is being recovered and whether it represents repeat behaviour.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An employee can complete and submit a compliant taxi booking request in under 3 minutes.
- **SC-002**: Every submitted request reaches a valid, resolvable approver — zero requests are left unrouted for lack of an identifiable manager or ManCom approver.
- **SC-003**: For any completed trip, the full approval and action history can be retrieved in seconds, with no reliance on paper records or personal recollection.
- **SC-004**: At month-end reconciliation, at least 90% of vendor invoice lines are automatically matched to a request, reducing the trips HR must manually investigate to under 10%.
- **SC-005**: Every case of an employee's second confirmed personal-use charge within 12 months is automatically surfaced for disciplinary review, with no manual cross-referencing of past charges required.
- **SC-006**: Late bookings (submitted after their applicable policy deadline) are visible to reviewers with zero manual timestamp comparison.

## Assumptions

- Employee organisational data (each employee's manager, ManCom membership, and existing company-vehicle/transport-allowance eligibility) is available and reasonably accurate; this feature consumes that data rather than building the organisation-management capability itself.
- Real employee authentication/login is provided by the platform's shared identity capability; this feature assumes every action can already be attributed to a known, logged-in employee.
- The taxi vendor's monthly usage report/invoice is available in a structured, importable form at least once a month; a purely paper-only vendor invoice is out of scope for automatic matching.
- Notification delivery to employees, managers, and HR (e.g. email, chat) is handled by a shared notification capability; this feature only needs to determine who should be notified at each step, not how the notification is delivered.
- Recovering a personal-use charge via salary deduction hands off to the organisation's existing payroll process; this feature does not process payroll itself.
- "Reasonable" time window and locality matching for shared-ride suggestions and invoice-line matching follow ordinary common-sense proximity (e.g. same named destination, pick-up times within about an hour) rather than a precisely defined geofence or clock tolerance.
