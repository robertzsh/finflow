# FinFlow

Personal finances for one household of exactly two people: what they earn, spend, save and invest, and who paid for what.

## Language

### People

**Household**:
The two people who share one set of books. There is only ever one, with exactly two members.
_Avoid_: Family, team, account

**Member**:
One of the two people in the household.
_Avoid_: User, profile, partner

**Payer**:
Who a transaction belongs to: one member, or Split. It is about who paid, not who typed the transaction in.
_Avoid_: Created by, entered by, owner

**Split**:
A payer meaning the amount belongs half to each member.
_Avoid_: Everyone, shared, joint

**Settle-up**:
How much one member owes the other once each member's spending is compared with their fair half.
_Avoid_: Balance, debt

### Money in and out

**Transaction**:
A single expense or income with a date, an amount, a category and a payer.
_Avoid_: Entry, record, payment

**Transfer**:
Money moving between the household's own bank accounts. It is neither spending nor income.
_Avoid_: Internal payment, top-up

**Card repayment**:
Paying off a credit card from another account. It is a transfer; the card purchases themselves are the expenses.
_Avoid_: Card de credit expense

**Category**:
What a transaction was for, such as Groceries or Rent. A sub-category narrows a category, such as a specific store under Groceries.
_Avoid_: Tag, type

**Standing income**:
A member's fixed monthly income (Salary and Bonuri). It appears once per member per month without being entered by hand.
_Avoid_: Recurring income

**Bonuri**:
Monthly meal vouchers received as part of pay.
_Avoid_: Vouchers, tickets

**Recurring bill**:
An expense that repeats on a schedule, such as rent, a subscription or a utility.
_Avoid_: Subscription (when meaning all bills), standing order

**Variable bill**:
A recurring bill whose amount changes each time, so it has to be confirmed before it is posted.
_Avoid_: Estimated bill

**Auto-posted transaction**:
A transaction the app created from a recurring bill once its date passed.
_Avoid_: Generated transaction, copy

### Accounts and imports

**Bank account**:
A real account at ING, BRD or Revolut. It belongs to one member or is joint, and its transactions default to that payer (a joint account's to Split).
_Avoid_: Card, wallet

**Statement import**:
Bringing a bank account's exported statement into FinFlow, where each row is reviewed before it is saved.
_Avoid_: Sync, upload

**Suggested match**:
A statement row that looks like a transaction already entered by hand (same amount, a few days apart, similar merchant). A member confirms or rejects it; it is never merged silently.
_Avoid_: Duplicate, auto-merge

### Investing

**Portfolio**:
A member's holdings. The household's portfolio is both members' together.
_Avoid_: Account, wallet

**Holding**:
One thing a member invests in and tracks the value of: a stock, an ETF, crypto, a pension, a deposit, or cash at a broker. It belongs to one member; one not yet assigned shows as Unassigned.
_Avoid_: Position, asset, investment (for one item)

**Trade**:
One line of a holding's history at the broker: a buy, a sell, a dividend, a split, or interest on cash. A holding with trades takes its units and invested amount from them.
_Avoid_: Order, transaction (a transaction is household spending or income)

**Broker import**:
Bringing a broker's history export (Trading 212) into one member's portfolio. Importing the same file again adds only the trades that are new.
_Avoid_: Sync, upload

**Sold position**:
A holding whose trades have sold every share. It is hidden from the list but kept for the tax summary.
_Avoid_: Closed, archived

**Tax summary**:
An estimate of one member's Romanian tax on a year's investment income (capital gains, dividends, interest), to prepare Declarația Unică.
_Avoid_: Tax report, tax return

### Planning

**Base currency**:
The currency all totals are shown in: RON (lei).
_Avoid_: Default currency, home currency

**Exchange rate**:
How many lei one unit of a foreign currency is worth, on a given day.
_Avoid_: FX, conversion

**Opening balance**:
A member's money on hand at the point FinFlow starts counting.
_Avoid_: Starting balance, initial amount

**Budget**:
A monthly spending limit for one category.
_Avoid_: Cap, allowance

**Goal**:
Something the household is saving toward, with a target amount.
_Avoid_: Savings pot, target

**Contribution**:
Money added toward a goal on a given day.
_Avoid_: Deposit, payment

**Planned event**:
Something with a date the household wants to see coming: an appointment, a loan installment, a car deadline. It may repeat, may end on a date, and may carry an expected cost.
_Avoid_: Appointment (when meaning all of them), task, to-do

**Schedule**:
Everything dated that lies ahead, month by month: planned events, the next occurrences of recurring bills, and standing income.
_Avoid_: Agenda, timeline, upcoming list

**Event reminder**:
A phone notification sent a set number of days before a planned event. Different from the daily reminder, which only nudges a member to log spending.
_Avoid_: Alert, alarm

**Monthly review**:
A look back at one finished month: what came in, what went out, how budgets went and who owes whom.
_Avoid_: Report, statement
