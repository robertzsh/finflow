import { useEffect, useRef, useState } from 'react';
import { Upload, Check, AlertTriangle } from 'lucide-react';
import { Modal } from '@/aura/components/ui/Modal';
import { Button } from '@/aura/components/ui/Button';
import { Label } from '@/aura/components/ui/Field';
import { Segmented } from '@/aura/components/ui/Segmented';
import { Callout } from '@/aura/components/ui/Callout';
import type { ImportResult, PersonOption } from '@/hooks/usePortfolio';

/** Import a Trading 212 history export into one member's portfolio. */
export function ImportTradesModal({ open, onClose, owners, defaultOwner, onImport }: {
  open: boolean; onClose: () => void;
  owners: PersonOption[];           // the members; empty hides the choice
  defaultOwner?: string;
  onImport: (file: File, owner?: string) => Promise<ImportResult>;
}) {
  const [owner, setOwner] = useState(defaultOwner ?? '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setOwner(defaultOwner ?? ''); setResult(null); } }, [open, defaultOwner]);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try { setResult(await onImport(f, owner || undefined)); } catch { setResult({ ok: false, message: 'That file couldn’t be read.' }); }
    setBusy(false);
  }

  return (
    <Modal open={open} onClose={onClose} title="Import from Trading 212">
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          In Trading 212 open <span className="text-ink font-medium">History → Export</span>, choose the whole period you’ve been investing,
          keep every column ticked and download the CSV. Buys, sells, dividends and interest come in; importing the same file again only adds what’s new.
        </p>
        {owners.length > 1 && (
          <div>
            <Label>Whose account is this?</Label>
            <Segmented ariaLabel="Account owner" value={owner} onChange={setOwner} options={owners.map((o) => ({ value: o.id, label: o.label }))} />
          </div>
        )}
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Trading 212 CSV file" onChange={pick} />
        {result && (
          <div role="status">
            <Callout tone={result.ok ? 'green' : 'red'} icon={result.ok ? <Check size={16} /> : <AlertTriangle size={16} />}>{result.message}</Callout>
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
