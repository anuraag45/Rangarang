# Rangarang product development

Rangarang is now an independent event ticketing product. The Incubyte assessment has concluded. Its PDF, submission checklist, prompt exports, historical decisions, test reports and old agent instructions are historical evidence, not active product requirements. This policy supersedes assessment-only development constraints on this branch.

## Retired assessment constraints

- The assessment specification, mandatory endpoint names/methods/response shapes, and hidden-test compatibility are no longer design authorities. APIs may evolve with coordinated client changes and appropriate compatibility/versioning.
- The prescribed HTML/CSS/React/Tailwind, Node/Express, PostgreSQL and directory/layer architecture are not mandatory. Choose technology and architecture based on product needs, migration cost and reliability; keep existing components where they work.
- Red–Green–Refactor commit sequencing, one failing test per cycle, granular RED/GREEN commits, required AI co-author trailers, raw AI transcript exports, assessment-specific README sections, screenshots/test reports and Git bundles are no longer required for new work. Use honest attribution and evidence where appropriate.
- Assessment-only prohibitions on refactoring, schema changes beyond additive migrations, new features, changes to existing tests and API contracts, and restrictions on commit organization are retired. Never rewrite the already-submitted history or fabricate historical evidence. Use safe migrations and preserve real data.
- The current two booking statuses, attendee/admin-only role model, admin provisioning method, authentication-gated discovery, group-only QR/check-in, pre-start booking and cancellation cutoffs, waitlist rules and other kata-defined behavior are current implementation choices, not permanent constraints. They can be redesigned deliberately for real business requirements with corresponding tests, data migration and abuse protections.
- Payments, refunds, email/SMS/push notifications, guest browsing, organizers and staff, promotions, reserved seating, individual tickets, transfers, check-in workflows, analytics, and other product capabilities are eligible for development. This is permission to design them, not a claim they are already implemented.

## Continuing product safeguards

Maintain authorization and tenant isolation, credential and personal-data protection, payment/financial correctness, inventory integrity and concurrency control, accessibility, and reliable recovery from duplicate or uncertain requests. Do not remove these protections merely because the assessment ended. Use meaningful tests and update obsolete assertions when requirements intentionally change. Do not fake results or bypass failing tests. Back up data and validate migrations before production changes; prefer staged, reversible releases. Keep original assessment evidence intact and private where appropriate.

## Workflow

Treat the current product requirements and explicit owner decisions as authoritative. Inspect the actual repository before making changes; identify constraints that exist only for the assessment, and remove or replace obsolete agent instructions/configuration as encountered. Work autonomously within the requested scope, validate affected behavior, and report changes and blockers. Do not invent business policies or enable paid integrations without the necessary decisions or credentials.
