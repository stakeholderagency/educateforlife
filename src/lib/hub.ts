/** Shared helpers for the activity hub (/hub). */

/** Privacy rule: First Name + Last Initial for signed-in members, as in the chat. */
export const shortName = (first?: string | null, last?: string | null, display?: string | null) => {
  if (first) return `${first}${last ? ` ${last[0]}.` : ''}`;
  return display || 'Community member';
};

export const initialsOf = (name: string) =>
  name.replace(/[^\p{L} ]/gu, '').split(' ').filter(Boolean).slice(0, 2)
    .map((w) => w[0].toUpperCase()).join('') || '?';

export const EVENT_KINDS = [
  { value: 'townhall', label: 'Townhall' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'workgroup', label: 'Work group' },
  { value: 'sprint', label: 'Sprint' },
  { value: 'other', label: 'Activity' },
] as const;

export const eventKindLabel = (kind: string) =>
  EVENT_KINDS.find((k) => k.value === kind)?.label ?? 'Activity';

/** "Thu 8 Jan · 18:00" in the member's own time zone. */
export const eventWhen = (iso: string) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
};

export const eventMonth = (iso: string) => new Date(iso).toLocaleDateString([], { month: 'short' });
export const eventDay = (iso: string) => String(new Date(iso).getDate());

/** True while an event is on (or, without an end, for two hours after it starts). */
export const isHappeningNow = (startsAt: string, endsAt: string | null) => {
  const now = Date.now();
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : start + 2 * 3600_000;
  return now >= start - 10 * 60_000 && now <= end;
};

export type HubEvent = {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  starts_at: string;
  ends_at: string | null;
  location_url: string | null;
  location_kind: 'townhall' | 'group' | 'link' | 'in_person';
  address: string | null;
  team_id: string | null;
  going: number;
  imGoing: boolean;
  myStatus: string | null;
};

export type WorkGroup = {
  id: string;
  name: string;
  description: string | null;
  join_mode: string;
  skills: string[];
  created_at: string;
  member_count: number;
  my_role: string | null;
  my_request: boolean;
  pending_requests: number;
};
