import { Store, now } from './store.js';

// One-time cleanup of pilot/test activity before opening MiBarrio to the neighborhood. Railway volume file
// access needs SSH keys, and replacing the live database file risks corruption, so the reset runs inside the
// server at startup. It is triggered by MIBARRIO_RESET_ACTIVITY=<label>; the label is stored in app_secrets
// and the same label never runs twice, even across restarts.
//
// Kept: members, sessions, push devices with a live session, email preferences, contacts, houses, the
// neighborhood configuration, app secrets (QR key) and the backup log.
// Removed: incidents with audio/location/events, visits, invitations, notices, sirens, registration
// requests, push and email queues, audit log and login lockouts.
const CHILDREN_FIRST = [
  'incident_audio', 'incident_events', 'participants', 'tracking_points', 'tracking', 'email_jobs', 'outbox',
  'push_deliveries', 'push_events', 'incidents', 'visit_events', 'visits', 'notice_answers', 'notice_reads', 'notice_recipients',
  'neighborhood_notices', 'invitations', 'registration_requests', 'sirens', 'audit', 'login_limits', 'pin_codes', 'email_send_budget',
];
export function resetActivity(store: Store, label: string | undefined) {
  if (!label) return null;
  const key = 'reset_activity:' + label;
  if (store.get('SELECT name FROM app_secrets WHERE name=?', key)) return null;
  const existing = new Set(store.all("SELECT name FROM sqlite_master WHERE type='table'").map(r => String(r.name)));
  const removed: Record<string, number> = {};
  store.transaction(() => {
    for (const table of CHILDREN_FIRST) if (existing.has(table)) removed[table] = Number(store.run(`DELETE FROM "${table}"`).changes);
    removed.push_devices_without_session = Number(store.run('DELETE FROM push_devices WHERE session_hash NOT IN (SELECT token_hash FROM sessions WHERE expires_at>?)', now()).changes);
    store.run('INSERT INTO app_secrets (name,value) VALUES (?,?)', key, now());
  });
  store.db.exec('VACUUM');
  return removed;
}
