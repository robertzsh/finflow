// A small Trading 212 history export: deposit, buys in USD and EUR, a dividend with US
// withholding, a sale, interest on cash and a currency conversion. Account currency EUR.
const HEADER = ['Action', 'Time', 'ISIN', 'Ticker', 'Name', 'Notes', 'ID', 'No. of shares', 'Price / share', 'Currency (Price / share)',
  'Exchange rate', 'Result', 'Currency (Result)', 'Total', 'Currency (Total)', 'Withholding tax', 'Currency (Withholding tax)'];
const csv = (rows: Record<string, string>[]) =>
  [HEADER.join(','), ...rows.map((r) => HEADER.map((h) => (r[h] ?? '').includes(',') ? `"${r[h]}"` : (r[h] ?? '')).join(','))].join('\n');

const AAPL = { ISIN: 'US0378331005', Ticker: 'AAPL', Name: 'Apple Inc' };
const VWCE = { ISIN: 'IE00BK5BQT80', Ticker: 'VWCE', Name: 'Vanguard FTSE All-World UCITS ETF (Acc)' };
export const T212_SAMPLE = csv([
  { Action: 'Deposit', Time: '2025-01-02 09:00:00', ID: 'dep1', Total: '1000.00', 'Currency (Total)': 'EUR' },
  { Action: 'Market buy', Time: '2025-01-03 15:30:00', ...AAPL, ID: 'EOF1', 'No. of shares': '2', 'Price / share': '200.00', 'Currency (Price / share)': 'USD', Total: '390.00', 'Currency (Total)': 'EUR' },
  { Action: 'Market buy', Time: '2025-02-03 15:30:00', ...VWCE, ID: 'EOF2', 'No. of shares': '3', 'Price / share': '120.00', 'Currency (Price / share)': 'EUR', Total: '360.00', 'Currency (Total)': 'EUR' },
  { Action: 'Limit buy', Time: '2025-03-03 15:30:00', ...AAPL, ID: 'EOF3', 'No. of shares': '1', 'Price / share': '220.00', 'Currency (Price / share)': 'USD', Total: '210.00', 'Currency (Total)': 'EUR' },
  { Action: 'Dividend (Dividend)', Time: '2025-05-15 10:00:00', ...AAPL, 'No. of shares': '3', 'Price / share': '0.25', 'Currency (Price / share)': 'USD', Total: '0.62', 'Currency (Total)': 'EUR', 'Withholding tax': '0.11', 'Currency (Withholding tax)': 'USD' },
  { Action: 'Market sell', Time: '2025-06-10 15:30:00', ...AAPL, ID: 'EOF4', 'No. of shares': '1', 'Price / share': '250.00', 'Currency (Price / share)': 'USD', Result: '30.00', 'Currency (Result)': 'EUR', Total: '227.00', 'Currency (Total)': 'EUR' },
  { Action: 'Interest on cash', Time: '2025-06-30 00:00:00', ID: 'int1', Total: '1.20', 'Currency (Total)': 'EUR' },
  { Action: 'Currency conversion', Time: '2025-07-01 00:00:00', ID: 'cc1', Total: '10.00', 'Currency (Total)': 'EUR' },
]);

// The current export from a multi-currency account (RON + USD): "Time (UTC)" with an offset,
// US shares bought and sold in USD, their dividends paid out in RON, interest in both
// currencies, and a dividend on shares bought before the file starts. Values are made up.
const HEADER_2026 = ['Action', 'Time (UTC)', 'ISIN', 'Ticker', 'Name', 'Notes', 'ID', 'No. of shares', 'Price / share', 'Currency (Price / share)',
  'Exchange rate', 'Result', 'Currency (Result)', 'Total', 'Currency (Total)', 'Withholding tax', 'Currency (Withholding tax)',
  'Currency conversion from amount', 'Currency (Currency conversion from amount)', 'Currency conversion to amount',
  'Currency (Currency conversion to amount)', 'Currency conversion fee', 'Currency (Currency conversion fee)'];
const csv2026 = (rows: Record<string, string>[]) =>
  [HEADER_2026.join(','), ...rows.map((r) => HEADER_2026.map((h) => r[h] ?? '').join(','))].join('\n');
const MSFT = { ISIN: 'US5949181045', Ticker: 'MSFT', Name: 'Microsoft' };
const NVDA = { ISIN: 'US67066G1040', Ticker: 'NVDA', Name: 'NVIDIA' };
export const T212_MULTI_CURRENCY = csv2026([
  { Action: 'Interest on cash', 'Time (UTC)': '2026-01-01 02:02:27+00:00', ID: 'ic1', Total: '0.85', 'Currency (Total)': 'RON' },
  { Action: 'Dividend (Dividend)', 'Time (UTC)': '2026-01-02 13:07:32+00:00', ...MSFT, 'No. of shares': '4', 'Price / share': '0.83', 'Currency (Price / share)': 'USD', 'Exchange rate': '0.23', Total: '12.30', 'Currency (Total)': 'RON', 'Withholding tax': '0.33', 'Currency (Withholding tax)': 'USD' },
  { Action: 'Deposit', 'Time (UTC)': '2026-01-08 09:30:11+00:00', ID: 'dp1', Total: '1000.00', 'Currency (Total)': 'RON' },
  { Action: 'Currency conversion', 'Time (UTC)': '2026-01-14 18:00:05+00:00', ID: 'cc1', Total: '-0.36', 'Currency (Total)': 'USD', 'Currency conversion from amount': '1041.92', 'Currency (Currency conversion from amount)': 'RON', 'Currency conversion to amount': '238.36', 'Currency (Currency conversion to amount)': 'USD', 'Currency conversion fee': '-0.36', 'Currency (Currency conversion fee)': 'USD' },
  { Action: 'Market buy', 'Time (UTC)': '2026-01-14 18:00:56+00:00', ...NVDA, ID: 'EOF10', 'No. of shares': '2', 'Price / share': '110.00', 'Currency (Price / share)': 'USD', 'Exchange rate': '1.00', Total: '220.33', 'Currency (Total)': 'USD' },
  { Action: 'Interest on cash', 'Time (UTC)': '2026-02-01 02:00:00+00:00', ID: 'ic2', Total: '0.12', 'Currency (Total)': 'USD' },
  { Action: 'Dividend adjustment', 'Time (UTC)': '2026-04-06 15:45:08+00:00', ID: 'da1', Total: '0.40', 'Currency (Total)': 'RON' },
  { Action: 'Market sell', 'Time (UTC)': '2026-12-31 22:30:00+00:00', ...NVDA, ID: 'EOF11', 'No. of shares': '1', 'Price / share': '150.00', 'Currency (Price / share)': 'USD', 'Exchange rate': '1.00', Result: '39.84', 'Currency (Result)': 'USD', Total: '149.85', 'Currency (Total)': 'USD' },
]);
