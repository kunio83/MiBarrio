import { DatabaseSync } from 'node:sqlite';
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { House, Incident, Member, Position, Siren, Visit } from '../shared/types.js';
import { visitState } from '../shared/visits.js';
export const SESSION_DAYS = 365;
const SESSION_MS = SESSION_DAYS * 86400000, SESSION_RENEW_MS = 3600000;
const sessionExpiry = () => new Date(Date.now() + SESSION_MS).toISOString();

export const now = () => new Date().toISOString();
export const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');
export function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function passwordMatches(password: string, hash: string) {
  const [salt, expected] = hash.split(':');
  const result = scryptSync(password, salt, 64);
  return timingSafeEqual(result, Buffer.from(expected, 'hex'));
}

type Row = Record<string, unknown>;
export class Store {
  notificationsEnabled = false;
  emailEnabled = false;
  readonly db: DatabaseSync;
  constructor(path: string, demo = false) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, house TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('resident','porter','manager','admin')),
        email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS contacts (
        member_id TEXT NOT NULL REFERENCES members(id), contact_id TEXT NOT NULL REFERENCES members(id),
        PRIMARY KEY(member_id, contact_id)
      );
      CREATE TABLE IF NOT EXISTS invitations (
        token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, house TEXT NOT NULL, role TEXT NOT NULL,
        expires_at TEXT NOT NULL, used_at TEXT, created_by TEXT NOT NULL REFERENCES members(id)
      );
      CREATE TABLE IF NOT EXISTS incidents (
        id TEXT PRIMARY KEY, creator_id TEXT NOT NULL REFERENCES members(id),
        kind TEXT NOT NULL CHECK(kind IN ('panic','alert')),
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','claimed','resolved','cancelled')),
        note TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        claimed_by TEXT REFERENCES members(id), request_key TEXT NOT NULL,
        request_hash TEXT NOT NULL, position_json TEXT, position_received_at TEXT,
        UNIQUE(creator_id, request_key)
      );
      CREATE TABLE IF NOT EXISTS participants (
        incident_id TEXT NOT NULL REFERENCES incidents(id), member_id TEXT NOT NULL REFERENCES members(id),
        acknowledged_at TEXT, PRIMARY KEY(incident_id, member_id)
      );
      CREATE TABLE IF NOT EXISTS incident_events (
        id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id),
        actor_id TEXT NOT NULL REFERENCES members(id), action TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS incident_audio (
        id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id),
        request_key TEXT NOT NULL, request_hash TEXT NOT NULL, created_at TEXT NOT NULL,
        duration_ms INTEGER NOT NULL, bytes INTEGER NOT NULL, data_base64 TEXT NOT NULL,
        UNIQUE(incident_id, request_key)
      );
      CREATE TABLE IF NOT EXISTS tracking (
        id TEXT PRIMARY KEY, incident_id TEXT NOT NULL UNIQUE REFERENCES incidents(id),
        expires_at TEXT NOT NULL, stopped_at TEXT
      );
      CREATE TABLE IF NOT EXISTS tracking_points (
        id TEXT PRIMARY KEY, tracking_id TEXT NOT NULL REFERENCES tracking(id),
        position_json TEXT NOT NULL, received_at TEXT NOT NULL, measured_at TEXT NOT NULL,
        UNIQUE(tracking_id, measured_at)
      );
      CREATE TABLE IF NOT EXISTS outbox (
        id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id),
        recipient_id TEXT NOT NULL REFERENCES members(id), event TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'local_only', created_at TEXT NOT NULL,
        UNIQUE(incident_id, recipient_id, event)
      );
      CREATE TABLE IF NOT EXISTS sirens (
        id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), label TEXT NOT NULL,
        model TEXT NOT NULL, community_opt_in INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'unverified', created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit (
        id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES members(id), action TEXT NOT NULL,
        subject_id TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS participants_member ON participants(member_id, incident_id);
      CREATE INDEX IF NOT EXISTS incidents_created ON incidents(created_at);
      CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
      CREATE TABLE IF NOT EXISTS login_limits (
        account_hash TEXT PRIMARY KEY, failed INTEGER NOT NULL, reset_at INTEGER NOT NULL,
        blocked_until INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS houses (
        code TEXT PRIMARY KEY, label TEXT NOT NULL, lat REAL, lng REAL,
        CHECK ((lat IS NULL AND lng IS NULL) OR (lat IS NOT NULL AND lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180))
      );
      CREATE TABLE IF NOT EXISTS neighborhood (
        id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, location TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS visits (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL REFERENCES members(id), house TEXT NOT NULL,
        guest_name TEXT NOT NULL, plate TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
        created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','entered','exited','cancelled')),
        token_hash TEXT NOT NULL UNIQUE, pass_nonce TEXT NOT NULL, request_key TEXT NOT NULL, request_hash TEXT NOT NULL,
        entered_at TEXT, entered_by TEXT REFERENCES members(id), entry_key TEXT,
        exited_at TEXT, exited_by TEXT REFERENCES members(id), exit_key TEXT,
        UNIQUE(host_id,request_key)
      );
      CREATE TABLE IF NOT EXISTS visit_events (
        id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id),
        actor_id TEXT NOT NULL REFERENCES members(id), action TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS visits_host ON visits(host_id,created_at,id);
      CREATE INDEX IF NOT EXISTS visits_status ON visits(status,ends_at);
      CREATE TABLE IF NOT EXISTS push_devices (
        id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), session_hash TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('web','android')), address_json TEXT NOT NULL,
        address_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS push_events (
        id TEXT PRIMARY KEY, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL REFERENCES members(id), event TEXT NOT NULL, device_id TEXT,
        created_at TEXT NOT NULL, expires_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        UNIQUE(subject_type,subject_id,recipient_id,event)
      );
      CREATE TABLE IF NOT EXISTS push_deliveries (
        id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES push_events(id), device_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT NOT NULL, lease_until TEXT, last_code TEXT,
        UNIQUE(event_id,device_id)
      );
      CREATE INDEX IF NOT EXISTS push_pending ON push_events(status,expires_at);
      CREATE TABLE IF NOT EXISTS email_preferences (
        member_id TEXT PRIMARY KEY REFERENCES members(id), email TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS email_jobs (
        id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id), recipient_id TEXT NOT NULL REFERENCES members(id),
        created_at TEXT NOT NULL, expires_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT NOT NULL, lease_until TEXT, last_code TEXT,
        UNIQUE(incident_id,recipient_id)
      );
      CREATE TABLE IF NOT EXISTS email_send_budget (id TEXT PRIMARY KEY, reserved_at TEXT NOT NULL);
    `);
    // Databases created before the manager role keep the old CHECK constraint. SQLite cannot alter a
    // CHECK, so rebuild the table with identical columns and data (foreign keys off during the swap).
    if (!String(this.get("SELECT sql FROM sqlite_master WHERE type='table' AND name='members'")?.sql ?? '').includes("'manager'")) {
      this.db.exec('PRAGMA foreign_keys = OFF');
      try {
        this.db.exec(`BEGIN IMMEDIATE;
          CREATE TABLE members_new (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, house TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('resident','porter','manager','admin')),
            email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 1
          );
          INSERT INTO members_new (id,name,house,role,email,password_hash,active) SELECT id,name,house,role,email,password_hash,active FROM members;
          DROP TABLE members;
          ALTER TABLE members_new RENAME TO members;
          COMMIT;`);
      } catch (error) { this.db.exec('ROLLBACK'); throw error; }
      finally { this.db.exec('PRAGMA foreign_keys = ON'); }
      if (this.all('PRAGMA foreign_key_check').length) throw Error('La migración de roles dejó referencias inválidas.');
    }
    if (!this.all('PRAGMA table_info(incidents)').some(r => r.name === 'audience')) {
      this.db.exec("ALTER TABLE incidents ADD COLUMN audience TEXT NOT NULL DEFAULT 'private' CHECK(audience IN ('private','community'))");
    }
    this.db.exec(`CREATE TABLE IF NOT EXISTS registration_requests (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, house TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      created_at TEXT NOT NULL, reviewed_at TEXT, reviewed_by TEXT REFERENCES members(id), request_key TEXT NOT NULL UNIQUE
    ); CREATE INDEX IF NOT EXISTS registrations_status ON registration_requests(status,created_at);`);
    if (!this.all('PRAGMA table_info(incidents)').some(r => r.name === 'household')) this.db.exec('ALTER TABLE incidents ADD COLUMN household INTEGER NOT NULL DEFAULT 0');
    if (!this.all('PRAGMA table_info(incidents)').some(r => r.name === 'creator_house')) { this.db.exec('ALTER TABLE incidents ADD COLUMN creator_house TEXT'); this.db.exec('UPDATE incidents SET creator_house=(SELECT house FROM members WHERE members.id=incidents.creator_id)'); }
    this.db.exec(`CREATE TABLE IF NOT EXISTS neighborhood_notices(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('porter','community','report')),category TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,house TEXT,author_id TEXT NOT NULL REFERENCES members(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','doing','resolved','archived')),lat REAL,lng REAL,photo_base64 TEXT,request_key TEXT NOT NULL,request_hash TEXT NOT NULL,updated_by TEXT REFERENCES members(id),UNIQUE(author_id,request_key));
    CREATE TABLE IF NOT EXISTS notice_recipients(notice_id TEXT NOT NULL REFERENCES neighborhood_notices(id),member_id TEXT NOT NULL REFERENCES members(id),PRIMARY KEY(notice_id,member_id));
    CREATE TABLE IF NOT EXISTS notice_reads(notice_id TEXT NOT NULL REFERENCES neighborhood_notices(id),member_id TEXT NOT NULL REFERENCES members(id),created_at TEXT NOT NULL,PRIMARY KEY(notice_id,member_id));
    CREATE INDEX IF NOT EXISTS notice_kind_created ON neighborhood_notices(kind,created_at,id);
    CREATE TABLE IF NOT EXISTS notice_answers(notice_id TEXT PRIMARY KEY REFERENCES neighborhood_notices(id),member_id TEXT NOT NULL REFERENCES members(id),answer TEXT NOT NULL CHECK(answer IN ('allow','deny')),created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pin_codes(account_hash TEXT PRIMARY KEY,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL,sent_at INTEGER NOT NULL,day TEXT NOT NULL,sent_today INTEGER NOT NULL);`);
    const neighborhoodColumns = this.all('PRAGMA table_info(neighborhood)');
    for (const [column, type] of [['center_lat', 'REAL'], ['center_lng', 'REAL'], ['expected_houses', 'INTEGER']] as const) {
      if (!neighborhoodColumns.some(r => r.name === column)) this.db.exec(`ALTER TABLE neighborhood ADD COLUMN ${column} ${type}`);
    }
    if (!this.get("SELECT name FROM app_secrets WHERE name='visit_pass'")) {
      if (this.get('SELECT id FROM visits LIMIT 1')) throw new Error('Falta la clave de pases de visitas. Restaurá un backup completo.');
      this.run('INSERT INTO app_secrets VALUES (?,?)', 'visit_pass', randomBytes(32).toString('hex'));
    }
    // Preserve explicit opt-outs while removing the old verification workflow.
    if (this.all('PRAGMA table_info(email_preferences)').some(r => r.name === 'verified_at')) {
      this.transaction(() => this.db.exec(`
        ALTER TABLE email_preferences RENAME TO email_preferences_legacy;
        CREATE TABLE email_preferences (
          member_id TEXT PRIMARY KEY REFERENCES members(id), email TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1
        );
        INSERT INTO email_preferences (member_id,email,enabled)
          SELECT member_id,email,CASE WHEN enabled=0 AND verified_at IS NOT NULL THEN 0 ELSE 1 END
          FROM email_preferences_legacy;
        DROP TABLE email_preferences_legacy;
      `));
    }
    if (demo) this.seed();
  }
  get(sql: string, ...params: (string | number | null)[]) { return this.db.prepare(sql).get(...params) as Row | undefined; }
  all(sql: string, ...params: (string | number | null)[]) { return this.db.prepare(sql).all(...params) as Row[]; }
  run(sql: string, ...params: (string | number | null)[]) { return this.db.prepare(sql).run(...params); }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  member(id: string): Member | null {
    const r = this.get('SELECT id,name,house,role,active FROM members WHERE id=?', id);
    return r ? this.toMember(r) : null;
  }
  toMember(r: Row): Member {
    return { id: String(r.id), name: String(r.name), house: String(r.house), role: r.role as Member['role'], active: Boolean(r.active) };
  }
  members() { return this.all('SELECT id,name,house,role,active FROM members WHERE active=1 ORDER BY role DESC,name').map(r => this.toMember(r)); }
  houses(): House[] { return this.all('SELECT * FROM houses ORDER BY code COLLATE NOCASE').map(r => ({ code: String(r.code), label: String(r.label), lat: r.lat === null ? null : Number(r.lat), lng: r.lng === null ? null : Number(r.lng) })); }
  visitPass(id: string, nonce: string): string {
    const secret = this.get("SELECT value FROM app_secrets WHERE name='visit_pass'")!;
    return createHmac('sha256', Buffer.from(String(secret.value), 'hex')).update(`${id}:${nonce}`).digest('base64url');
  }
  visit(id: string): Visit {
    const r = this.get('SELECT * FROM visits WHERE id=?', id)!;
    const host = this.member(String(r.host_id))!;
    return { id, host, house: String(r.house), guestName: String(r.guest_name), plate: String(r.plate), startsAt: String(r.starts_at), endsAt: String(r.ends_at), createdAt: String(r.created_at),
      state: visitState(String(r.status), String(r.starts_at), String(r.ends_at), host.active),
      enteredAt: r.entered_at ? String(r.entered_at) : null, enteredBy: r.entered_by ? this.member(String(r.entered_by)) : null,
      exitedAt: r.exited_at ? String(r.exited_at) : null, exitedBy: r.exited_by ? this.member(String(r.exited_by)) : null,
      events: this.all('SELECT e.action,e.created_at,m.name FROM visit_events e JOIN members m ON m.id=e.actor_id WHERE e.visit_id=? ORDER BY e.created_at,e.id', id).map(e => ({ action: String(e.action), actor: String(e.name), createdAt: String(e.created_at) })) };
  }
  visitEvent(id: string, actor: string, action: string) {
    this.run('INSERT INTO visit_events VALUES (?,?,?,?,?)', randomUUID(), id, actor, action, now());
    if (!this.notificationsEnabled) return;
    const v = this.get('SELECT host_id FROM visits WHERE id=?', id)!;
    const recipients = ['created','cancelled'].includes(action) ? this.all("SELECT id FROM members WHERE active=1 AND role IN ('porter','admin')") : [{ id: v.host_id }];
    for (const recipient of recipients) this.notify('visit', id, String(recipient.id), action);
  }
  notify(type: string, id: string, recipient: string, event: string, device: string | null = null) {
    if (!this.notificationsEnabled) return;
    this.run('INSERT OR IGNORE INTO push_events (id,subject_type,subject_id,recipient_id,event,device_id,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)', randomUUID(), type, id, recipient, event, device, now(), new Date(Date.now() + 300000).toISOString());
  }
  session(token: string) {
    const row = this.get('SELECT member_id FROM sessions WHERE token_hash=? AND expires_at>?', tokenHash(token), now());
    if (!row) return null;
    const user = this.member(String(row.member_id));
    return user?.active ? user : null;
  }
  createSession(id: string) {
    const token = randomBytes(32).toString('base64url');
    this.run('DELETE FROM sessions WHERE expires_at<?', now());
    this.run('INSERT INTO sessions VALUES (?,?,?)', tokenHash(token), id, sessionExpiry());
    return token;
  }
  // Sliding session: every use pushes the expiry a full SESSION_DAYS ahead (at most once per hour per
  // session). Push delivery requires a live session, so a fixed expiry silently stopped panic alerts.
  // Logout and deactivation still delete sessions immediately.
  renewSession(token: string) {
    if (!token) return false;
    const target = Date.now() + SESSION_MS;
    return Number(this.run('UPDATE sessions SET expires_at=? WHERE token_hash=? AND expires_at>? AND expires_at<?', new Date(target).toISOString(), tokenHash(token), now(), new Date(target - SESSION_RENEW_MS).toISOString()).changes) > 0;
  }
  // Startup migration: sessions created under the old 7-day rule get the new lifetime, so phones that
  // are not opened before then keep receiving alerts.
  extendLiveSessions() {
    return Number(this.run('UPDATE sessions SET expires_at=? WHERE expires_at>? AND expires_at<?', sessionExpiry(), now(), new Date(Date.now() + SESSION_MS - SESSION_RENEW_MS).toISOString()).changes);
  }
  canRead(id: string, user: Member) {
    return !!this.get('SELECT i.id FROM incidents i WHERE i.id=? AND (i.creator_id=? OR EXISTS (SELECT 1 FROM participants p WHERE p.incident_id=i.id AND p.member_id=?))', id, user.id, user.id);
  }
  incident(id: string): Incident {
    const r = this.get('SELECT * FROM incidents WHERE id=?', id)!;
    const trackingRow = this.get('SELECT * FROM tracking WHERE incident_id=?', id);
    const live = trackingRow && !trackingRow.stopped_at && String(trackingRow.expires_at) > now();
    const latest = live ? this.get('SELECT position_json,received_at FROM tracking_points WHERE tracking_id=? ORDER BY measured_at DESC LIMIT 1', String(trackingRow.id)) : null;
    return {
      id, kind: r.kind as Incident['kind'], audience: r.kind === 'panic' || r.audience === 'community' ? 'community' : r.household ? 'house' : 'private', status: r.status as Incident['status'],
      creator: { ...this.member(String(r.creator_id))!, house: r.creator_house == null ? this.member(String(r.creator_id))!.house : String(r.creator_house) }, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
      note: String(r.note), claimedBy: r.claimed_by ? this.member(String(r.claimed_by)) : null,
      audioMessages: this.all('SELECT id,created_at,duration_ms,bytes FROM incident_audio WHERE incident_id=? ORDER BY created_at,id', id).map(a => ({ id: String(a.id), createdAt: String(a.created_at), durationMs: Number(a.duration_ms), bytes: Number(a.bytes), mime: 'audio/mpeg' as const })),
      recipients: this.all('SELECT m.* FROM members m JOIN participants p ON p.member_id=m.id WHERE p.incident_id=?', id).map(m => this.toMember(m)),
      acknowledgedBy: this.all('SELECT member_id FROM participants WHERE incident_id=? AND acknowledged_at IS NOT NULL', id).map(p => String(p.member_id)),
      position: latest ? JSON.parse(String(latest.position_json)) as Position : r.position_json ? JSON.parse(String(r.position_json)) as Position : null,
      positionReceivedAt: latest ? String(latest.received_at) : r.position_received_at ? String(r.position_received_at) : null,
      tracking: trackingRow ? { id: String(trackingRow.id), expiresAt: String(trackingRow.expires_at), stoppedAt: trackingRow.stopped_at ? String(trackingRow.stopped_at) : null } : null,
      events: this.all('SELECT e.*,m.name FROM incident_events e JOIN members m ON m.id=e.actor_id WHERE incident_id=? ORDER BY created_at,id', id)
        .map(e => ({ id: String(e.id), action: String(e.action), actor: String(e.name), createdAt: String(e.created_at) })),
    };
  }
  incidents(user: Member) {
    // Never evict an active alarm when newer history fills the 100-item archive window.
    return this.all(`SELECT id FROM (
      SELECT i.id,i.created_at,i.status FROM incidents i WHERE (i.creator_id=? OR EXISTS (SELECT 1 FROM participants p WHERE p.incident_id=i.id AND p.member_id=?)) AND i.status IN ('open','claimed')
      UNION ALL
      SELECT id,created_at,status FROM (
        SELECT i.id,i.created_at,i.status FROM incidents i WHERE (i.creator_id=? OR EXISTS (SELECT 1 FROM participants p WHERE p.incident_id=i.id AND p.member_id=?)) AND i.status IN ('resolved','cancelled') ORDER BY i.created_at DESC,i.id DESC LIMIT 100
      )
    ) ORDER BY CASE WHEN status IN ('open','claimed') THEN 0 ELSE 1 END,created_at DESC,id DESC`, user.id, user.id, user.id, user.id)
      .map(r => this.incident(String(r.id)));
  }
  event(id: string, actor: string, action: string) {
    this.run('INSERT INTO incident_events VALUES (?,?,?,?,?)', randomUUID(), id, actor, action, now());
    this.run('UPDATE incidents SET updated_at=? WHERE id=?', now(), id);
  }
  audit(actor: string, action: string, subject: string) { this.run('INSERT INTO audit VALUES (?,?,?,?,?)', randomUUID(), actor, action, subject, now()); }
  queue(id: string, event: string) {
    for (const r of this.all('SELECT p.member_id FROM participants p JOIN members m ON m.id=p.member_id WHERE p.incident_id=? AND m.active=1', id)) {
      this.run('INSERT OR IGNORE INTO outbox VALUES (?,?,?,?,?,?)', randomUUID(), id, String(r.member_id), event, this.notificationsEnabled ? 'queued' : 'local_only', now());
      this.notify('incident', id, String(r.member_id), event);
      if (event === 'created' && this.emailEnabled && this.get('SELECT m.id FROM members m LEFT JOIN email_preferences p ON p.member_id=m.id WHERE m.id=? AND m.active=1 AND COALESCE(p.enabled,1)=1 AND (p.member_id IS NULL OR p.email=m.email)', String(r.member_id))) {
        const time = now();
        this.run('INSERT OR IGNORE INTO email_jobs (id,incident_id,recipient_id,created_at,expires_at,next_attempt_at) VALUES (?,?,?,?,?,?)', randomUUID(), id, String(r.member_id), time, new Date(Date.now() + 300000).toISOString(), time);
      }
    }
    if (event !== 'created') { const creator = this.get('SELECT creator_id FROM incidents WHERE id=?', id); if (creator) this.notify('incident', id, String(creator.creator_id), event); }
  }
  sirens(user: Member): Siren[] {
    return this.all('SELECT * FROM sirens WHERE owner_id=? ORDER BY created_at', user.id).map(r => ({ id: String(r.id), label: String(r.label), model: String(r.model), communityOptIn: Boolean(r.community_opt_in), status: 'unverified' }));
  }
  seed() {
    if (this.get('SELECT id FROM members LIMIT 1')) return;
    const people = [
      ['demo-maria', 'María Fernández', '12', 'resident'],
      ['demo-martin', 'Martín López', '18', 'resident'],
      ['demo-clara', 'Clara Suárez', '24', 'resident'],
      ['demo-porteria', 'Portería · Turno de prueba', 'Acceso', 'porter'],
      ['demo-admin', 'Administración', 'Comisión', 'admin'],
    ];
    this.transaction(() => {
      for (const [id, name, house, role] of people) {
        this.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', id!, name!, house!, role!, `${id}@example.invalid`, passwordHash(randomBytes(32).toString('hex')));
      }
      this.run('INSERT INTO contacts VALUES (?,?)', 'demo-maria', 'demo-martin');
      this.run('INSERT INTO contacts VALUES (?,?)', 'demo-maria', 'demo-clara');
    });
  }
  close() { this.db.close(); }
}
