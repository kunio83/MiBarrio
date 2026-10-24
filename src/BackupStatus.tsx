import { useEffect, useState } from 'react';
import { DatabaseBackup } from 'lucide-react';
import { api } from './api';

type Readiness = { backup?: { configured: boolean; last: { at: string; bytes: number } | null } };
// Nightly off-site copies are taken by the owner's VPS. A copy older than 36 hours means a night failed.
export function BackupStatus() {
  const [backup, setBackup] = useState<Readiness['backup'] | null>(null), [error, setError] = useState('');
  useEffect(() => { void api<Readiness>('/admin/readiness').then(r => setBackup(r.backup ?? null)).catch(e => setError((e as Error).message)); }, []);
  if (error || !backup) return null;
  const last = backup.last, hours = last ? (Date.now() - Date.parse(last.at)) / 3600000 : Infinity, ok = backup.configured && hours <= 36;
  return <div className={`info-card tone-${ok ? 'green' : 'red'}`}><span className="tile-icon"><DatabaseBackup size={24} /></span><div>
    <strong>{ok ? 'Copia de seguridad al día' : 'Revisá las copias de seguridad'}</strong>
    <span>{!backup.configured ? 'Las copias automáticas no están configuradas.' : last ? `Última copia: ${new Date(last.at).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${Math.max(1, Math.round(last.bytes / 1024))} KB` : 'Todavía no se hizo ninguna copia.'}</span>
  </div></div>;
}
