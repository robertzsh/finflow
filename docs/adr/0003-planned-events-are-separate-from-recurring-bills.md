# Planned events are separate from recurring bills

A recurring bill is inferred from the past: the newest transaction of a merchant that is flagged recurring becomes the template, and the engine projects it forward forever. That cannot describe a dentist appointment (no past transaction, no cost yet), a loan (it ends after a known number of installments) or the car's ITP (a date to remember, paid only once every year or two). Planned events are therefore their own entity, entered ahead of time, with their own repeat rule, end date, reminders and an optional expected cost. The Schedule page reads both sources side by side.

When a planned event with a cost comes due it becomes a transaction with a deterministic id (`pe-<event id>-<date>`), either by itself ("log automatically") or after a member confirms the amount. The recurring engine ignores transactions with that id prefix.

## Considered Options

- **Extend recurring bills with an end date and a "not paid yet" state:** Keeps one engine, but a template would then exist without any transaction behind it, which breaks the rule the auto-posting and "paid this month" logic rely on.
- **Keep appointments outside FinFlow, in the phone calendar:** No work, but the month's expected spending would keep missing the loan installment and the costed appointments, which is the reason for wanting a schedule.

## Consequences

There are two ways to make something repeat. A loan that was already logged as a recurring transaction and is then also added as a planned event shows up twice in the Schedule until the "Recurring" tick is removed from the old transaction.

The date math for planned events lives in `supabase/functions/_shared/plannedOccurrences.ts` and is imported by the app, because the reminder function has to agree with the app on which day an event falls. That file must stay free of imports.
