# Trades are stored on their holding

A holding used to be three typed-in numbers (units, invested, current value), so the app could not tell when shares were bought or sold, what a sale earned, or what dividends came in. That is exactly what the tax summary needs. Holdings imported from a broker now carry their trades: buys, sells, dividends, splits and interest on cash. Units and the invested amount are calculated from those trades with the average-cost method (`src/lib/portfolio.ts`), and stored on the holding as before, so the dashboard, net worth and the widget keep reading the same fields.

The trades are a JSON array on the holding's row (`investments.trades`), the same way savings pots keep their movements and goals their contributions. An imported trade's id comes from the broker (`t212-<id>`, or a hash of the row when the export gives no ID), so importing the same file twice adds nothing. Each holding belongs to one member (`owner`). A broker import goes into the importing member's portfolio and takes over a matching holding that hasn't been assigned to anyone yet.

## Considered Options

- **A separate `investment_trades` table:** The cleaner ledger, and easier to query from an edge function. But the outbox sends writes in order and stops at the first failure, so a deploy that runs before the migration would block every later write. `loadFromCloud` also replaces local data with what the cloud returns, so trades would vanish on reload. A new column instead falls back through `OPTIONAL_COLS`: an unmigrated database saves the holding without its trades.
- **Keep holdings as typed-in totals and import only the totals:** Simplest, but it can't produce realized gains, dividends or the per-sale cost the Romanian declaration needs.

## Consequences

A holding with trades can't have its units or invested amount edited by hand. They come from the trades, and its value keeps the last known price per share. A holding whose shares were all sold stays, hidden from the list, because the tax summary needs its history.

A Trading 212 account can hold several currencies at once: US shares are bought in USD while their dividends are paid out in RON. Each trade therefore keeps its own currency, and a holding stays in the currency its shares were paid in. Account-level rows that belong to no instrument (interest on cash) go on a per-member, per-currency "Trading 212 cash (RON)" holding, whose balance is entered by hand. Deposits and withdrawals aren't imported yet. Re-importing later adds them once they're supported, because import is idempotent.

If the history ever outgrows a JSON column (thousands of trades on one holding), moving trades to their own table is a data migration. The app code only touches them through `src/lib/portfolio.ts` and `src/lib/tax.ts`.
