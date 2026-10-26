import { useState } from 'react';
import { ChevronRight, DoorOpen, Search } from 'lucide-react';
import type { House, Member } from '../shared/types';
import { api } from './api';
import { MemberHouse, MemberPin } from './Enrollment';
import { Modal } from './Modal';

const roleName: Record<Member['role'], string> = { resident: 'Vecino', porter: 'Portería', manager: 'Administración del barrio', admin: 'Administración' };
const group = (m: Member) => m.role === 'resident' ? `Casa ${m.house}` : m.role === 'admin' ? 'Administración de MiBarrio' : roleName[m.role];
const order = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

// Accounts grouped by house with a search box: compact rows, and every change (house, PIN, deactivate,
// delete) inside the person's sheet, so a long list never puts destructive buttons one tap away.
export function MemberAdmin({ members, houses, userId, disabled, perform, onSaved }: { members: Member[]; houses: House[]; userId: string; disabled: boolean; perform: (fn: () => Promise<unknown>, success?: string) => Promise<boolean>; onSaved: () => Promise<unknown> }) {
  const [query, setQuery] = useState(''), [open, setOpen] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = members.filter(m => !q || `${m.name} ${group(m)} ${m.house}`.toLowerCase().includes(q));
  const groups = [...new Set(shown.map(group))].sort((a, b) => Number(a.startsWith('Casa')) - Number(b.startsWith('Casa')) || order(a, b));
  const person = members.find(m => m.id === open);
  return <section className="member-admin">
    <h2 className="group-title">Cuentas · {members.length}</h2>
    <label className="search-field"><Search size={20} /><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar nombre o casa" aria-label="Buscar cuenta por nombre o casa" /></label>
    {!shown.length && <p className="muted">No hay cuentas que coincidan.</p>}
    {groups.map(g => <div key={g} className="member-group"><h3>{g}</h3><div className="surface member-rows">
      {shown.filter(m => group(m) === g).map(m => <button key={m.id} className="member-row" onClick={() => setOpen(m.id)}>
        <span className={`avatar small ${m.role === 'porter' ? 'porter' : ''}`}>{m.role === 'porter' ? <DoorOpen size={15} /> : m.name.split(' ').slice(0, 2).map(s => s[0]).join('')}</span>
        <span><strong>{m.name}</strong>{m.id === userId && <small>Vos</small>}</span><ChevronRight size={20} />
      </button>)}
    </div></div>)}
    {person && <Modal title={person.name} onClose={() => setOpen(null)}>
      <p className="sheet-lead">{roleName[person.role]}{person.role === 'resident' ? ` · Casa ${person.house}` : ''}</p>
      {person.role === 'resident' && <MemberHouse member={person} houses={houses} disabled={disabled} onSaved={onSaved} />}
      {person.id !== userId && <MemberPin member={person} disabled={disabled} />}
      {person.id !== userId && <div className="danger-zone">
        <h3>Quitar acceso</h3>
        <button className="button subtle full danger-text" disabled={disabled} onClick={() => { if (confirm(`¿Dar de baja a ${person.name}? Se cierran sus sesiones y deja de recibir alarmas. Su historial se conserva.`)) void perform(() => api(`/admin/members/${person.id}`, 'PATCH', { active: false }), 'Cuenta dada de baja.').then(ok => { if (ok) setOpen(null); }); }}>Dar de baja</button>
        {person.role !== 'admin' && <button className="text-button danger-text" disabled={disabled} onClick={() => { if (confirm(`¿Borrar la cuenta de ${person.name}? Se elimina por completo y su correo puede volver a inscribirse. Solo es posible si no tiene historial.`)) void perform(() => api(`/admin/members/${person.id}`, 'DELETE'), 'Cuenta borrada.').then(ok => { if (ok) setOpen(null); }); }}>Borrar cuenta por completo</button>}
      </div>}
    </Modal>}
  </section>;
}
