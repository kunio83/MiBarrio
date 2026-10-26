import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

// Messages from MemberApp shown inside the open sheet, so feedback is not hidden behind it.
export const FeedbackContext = createContext('');

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const feedback = useContext(FeedbackContext);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    const el = dialog.current;
    return () => { el?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={dialog} className="modal" aria-labelledby={titleId} onCancel={e => { e.preventDefault(); onClose(); }}>
    <div className="modal-inner"><div className="modal-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={22} /></button></div>{feedback && <p className="notice compact" role="status">{feedback}</p>}{children}</div>
  </dialog>;
}
