// manager = the neighborhood's management company: receives panics and problem tickets, updates ticket
// status and publishes community notices. No access to users, houses, visits or private alerts.
export type Role = 'resident' | 'porter' | 'manager' | 'admin';
export type IncidentKind = 'panic' | 'alert';
export type IncidentStatus = 'open' | 'claimed' | 'resolved' | 'cancelled';
export interface Member { id: string; name: string; house: string; role: Role; active: boolean }
export interface Position { lat: number; lng: number; accuracy: number; measuredAt: string; source: 'device' }
export interface Tracking { id: string; expiresAt: string; stoppedAt: string | null }
export interface House { code: string; label: string; lat: number | null; lng: number | null }
export interface IncidentAudio { id: string; createdAt: string; durationMs: number; bytes: number; mime: 'audio/mpeg' }
export interface Incident {
  id: string; kind: IncidentKind; audience: 'community' | 'private' | 'house'; status: IncidentStatus; creator: Member;
  createdAt: string; updatedAt: string; note: string; claimedBy: Member | null;
  recipients: Member[]; acknowledgedBy: string[]; position: Position | null;
  positionReceivedAt: string | null; tracking: Tracking | null;
  events: { id: string; action: string; actor: string; createdAt: string }[];
  audioMessages?: IncidentAudio[];
}
export interface Siren { id: string; label: string; model: string; communityOptIn: boolean; status: 'unverified' }
export type VisitState = 'authorized' | 'scheduled' | 'expired' | 'cancelled' | 'inside' | 'exited' | 'unavailable';
export interface Visit {
  id: string; host: Member; house: string; guestName: string; plate: string;
  startsAt: string; endsAt: string; createdAt: string;
  state: VisitState; enteredAt: string | null; enteredBy: Member | null;
  exitedAt: string | null; exitedBy: Member | null;
  events: { action: string; actor: string; createdAt: string }[];
}
export interface VisitPage { items: Visit[]; nextCursor: string | null }
export interface GuestPass { state: VisitState; startsAt: string; endsAt: string }
export interface Bootstrap {
  user: Member; members: Member[]; contacts: string[]; incidents: Incident[]; sirens: Siren[]; houses: House[]; pendingVisits: number; unreadNotices: number; unreadByKind: { porter: number; community: number; report: number };
  config: { name: string; location: string; mapCenter: { lat: number; lng: number }; expectedHouses: number | null; demo: boolean; pushReady: boolean; hardwareReady: false; serviceMode: 'local-pilot' | 'online' };
}
