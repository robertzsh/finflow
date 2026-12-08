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
