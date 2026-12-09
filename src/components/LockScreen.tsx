import { useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, Fingerprint, Delete } from 'lucide-react';
import { useStore } from '@/store/useStore';

export function LockScreen() {
  const { unlock, unlockWithBiometric, settings } = useStore();
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  // Show exactly as many dots as the PIN the user actually set.
  const pinLength = settings.pin?.length || 4;

  function press(n: string) {
    const next = (pin + n).slice(0, pinLength);
    setPin(next); setError(false);
    if (next.length === pinLength && settings.pin && next === settings.pin) unlock(next);
  }
  function submit() { if (!unlock(pin)) { setError(true); setPin(''); } }
  // Opens only if the device's authenticator verifies the user; a cancel or failure leaves it locked.
  async function biometric() { if (!(await unlockWithBiometric())) setError(true); }

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center p-6">
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        className="glass rounded-3xl p-8 w-full max-w-xs text-center">
        <div className="mx-auto mb-4 rounded-2xl bg-gradient-to-br from-[#e0b15a] to-[#c88a50] p-3 w-fit"><Lock size={22} className="text-white" /></div>
        <h1 className="font-bold text-lg">Welcome back, {settings.name}</h1>
        <p className="text-xs text-white/50 mb-5">Enter your PIN to unlock</p>
        <div className="flex justify-center gap-2 mb-5">
          {Array.from({ length: pinLength }).map((_, i) => (
            <span key={i} className={`w-3 h-3 rounded-full border ${i < pin.length ? 'bg-blue-400 border-blue-400' : 'border-white/30'} ${error ? 'border-expense' : ''}`} />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
            <button key={n} onClick={() => press(n)} className="rounded-xl bg-white/5 hover:bg-white/10 py-3 text-lg font-semibold">{n}</button>
          ))}
          {settings.biometric && settings.biometricCredId
            ? <button onClick={biometric} aria-label="Unlock with biometrics" className="rounded-xl bg-white/5 hover:bg-white/10 py-3 flex items-center justify-center"><Fingerprint size={20} /></button>
            : <span />}
          <button onClick={() => press('0')} className="rounded-xl bg-white/5 hover:bg-white/10 py-3 text-lg font-semibold">0</button>
          <button onClick={() => setPin(pin.slice(0, -1))} className="rounded-xl bg-white/5 hover:bg-white/10 py-3 flex items-center justify-center"><Delete size={18} /></button>
        </div>
        <button onClick={submit} className="mt-4 w-full rounded-xl bg-gradient-to-r from-[#e0b15a] to-[#c88a50] py-2.5 text-sm font-semibold">Unlock</button>
      </motion.div>
    </div>
  );
}
