import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Field';
import { cx } from '@/lib/format';
import type { ImportResult, PersonOption } from '@/hooks/usePortfolio';

/** Import a Trading 212 history export into one member's portfolio. */
export function ImportTradesModal({ open, onClose, owners, defaultOwner, onImport }: {
  open: boolean; onClose: () => void;
  owners: PersonOption[];           // the members; empty hides the choice
  defaultOwner?: string;
  onImport: (file: File, owner?: string) => Promise<ImportResult>;
}) {
  const [owner, setOwner] = useState(defaultOwner);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setOwner(defaultOwner); setResult(null); } }, [open, defaultOwner]);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try { setResult(await onImport(f, owner)); } catch { setResult({ ok: false, message: 'That file couldn’t be read.' }); }
    setBusy(false);
  }

  return (
    <Modal open={open} onClose={onClose} title="Import from Trading 212">
      <div className="space-y-4">
        <p className="text-sm text-white/60">
          In Trading 212 open <span className="text-white/85">History → Export</span>, choose the whole period you’ve been investing,
          keep every column ticked and download the CSV. Buys, sells, dividends and interest come in; importing the same file again only adds what’s new.
        </p>
        {owners.length > 1 && (
          <div>
            <Label>Whose account is this?</Label>
            <div className="flex rounded-xl bg-white/5 border border-white/10 p-0.5 w-fit" role="group" aria-label="Account owner">
              {owners.map((o) => (
                <button key={o.id} onClick={() => setOwner(o.id)} aria-pressed={owner === o.id}
                  className={cx('rounded-lg px-3 py-1.5 text-sm transition', owner === o.id ? 'bg-white/10 text-white font-medium' : 'text-white/55 hover:text-white')}>{o.label}</button>
              ))}
            </div>
          </div>
        )}
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Trading 212 CSV file" onChange={pick} />
        {result && (
          <div role="status" className={cx('rounded-xl px-4 py-2.5 text-sm border', result.ok ? 'bg-income/10 border-income/25 text-income' : 'bg-expense/10 border-expense/25 text-expense')}>
            {result.message}
          </div>
        )}
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy || (owners.length > 1 && !owner)} onClick={() => fileRef.current?.click()}>
            <Upload size={16} /> {busy ? 'Importing…' : result?.ok ? 'Import another file' : 'Choose CSV file'}
          </Button>
          {result?.ok && <Button variant="ghost" onClick={onClose}>Done</Button>}
        </div>
      </div>
    </Modal>
  );
}
