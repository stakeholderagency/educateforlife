/** Events: places, RSVPs, calendar links and repeats. */

export type Rsvp = 'going' | 'maybe' | 'no';

export const LOCATION_KINDS = [
  { value: 'townhall', label: 'Townhall room', hint: 'Members join the community video room.' },
  { value: 'group', label: 'A work group room', hint: "The group's own video room." },
  { value: 'link', label: 'Online link', hint: 'Zoom, Teams or another link.' },
  { value: 'in_person', label: 'In person', hint: 'Add an address.' },
] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number]['value'];

export type EventRow = {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  starts_at: string;
  ends_at: string | null;
  location_kind: LocationKind;
  location_url: string | null;
  address: string | null;
  team_id: string | null;
  capacity: number | null;
  guests_per_member: number;
  remind_1d: boolean;
  remind_2h: boolean;
  series_id: string | null;
  /** The Seeds activity the organiser requests, or null: no Seeds and no question. */
  seed_activity_id: string | null;
  created_by: string | null;
};

export const EVENT_SELECT =
  'id, title, description, kind, starts_at, ends_at, location_kind, location_url, address, team_id, capacity, guests_per_member, remind_1d, remind_2h, series_id, created_by, seed_activity_id';

/** Where the event happens, as a link inside the site or outside it. */
export const placeOf = (e: Pick<EventRow, 'location_kind' | 'location_url' | 'team_id' | 'address'>) => {
  switch (e.location_kind) {
    case 'link': return { label: 'Online link', href: e.location_url, external: true };
    case 'group': return { label: 'Group room', href: e.team_id ? `/teams/${e.team_id}/room` : null, external: false };
    case 'in_person': return { label: e.address ? `In person: ${e.address}` : 'In person', href: null, external: false };
    default: return { label: 'Townhall room', href: '/townhall', external: false };
  }
};

export const endOf = (e: Pick<EventRow, 'starts_at' | 'ends_at'>) =>
  e.ends_at ? new Date(e.ends_at) : new Date(new Date(e.starts_at).getTime() + 2 * 3600_000);

/** "Tue 5 January" and "18:00 to 19:30" in the viewer's own time zone. */
export const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'long' });
export const timeRange = (e: Pick<EventRow, 'starts_at' | 'ends_at'>) => {
  const t = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return e.ends_at ? `${t(new Date(e.starts_at))} to ${t(new Date(e.ends_at))}` : t(new Date(e.starts_at));
};
export const myTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' '); } catch { return 'your time zone'; }
};

// ---- calendar -----------------------------------------------------------------------
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

export const eventUrl = (id: string) => `${window.location.origin}/events/${id}`;

export function googleCalendarUrl(e: EventRow) {
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${icsDate(new Date(e.starts_at))}/${icsDate(endOf(e))}`,
    details: `${e.description ?? ''}\n\n${eventUrl(e.id)}`.trim(),
    location: e.location_kind === 'in_person' ? e.address ?? '' : eventUrl(e.id),
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

export function downloadIcs(e: EventRow) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Educatefor.Life//Hub//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.id}@educatefor.life`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(new Date(e.starts_at))}`,
    `DTEND:${icsDate(endOf(e))}`,
    `SUMMARY:${icsText(e.title)}`,
    `DESCRIPTION:${icsText(`${e.description ?? ''}\n\n${eventUrl(e.id)}`.trim())}`,
    `LOCATION:${icsText(e.location_kind === 'in_person' ? e.address ?? '' : eventUrl(e.id))}`,
    `URL:${eventUrl(e.id)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${e.title.replace(/[^\p{L}\p{N} -]/gu, '').trim().replace(/\s+/g, '-') || 'event'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- repeats ----------------------------------------------------------------------------
export const REPEATS = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'weekly', label: 'Weekly, for 12 weeks' },
  { value: 'monthly', label: 'Monthly on the same weekday, for 6 months' },
] as const;
export type Repeat = (typeof REPEATS)[number]['value'];

const ORD = ['first', 'second', 'third', 'fourth', 'last'];
export const monthlyLabel = (d: Date) => {
  const n = Math.ceil(d.getDate() / 7);
  return `Monthly on the ${ORD[Math.min(n, 5) - 1]} ${d.toLocaleDateString('en-GB', { weekday: 'long' })}, for 6 months`;
};

/** Start dates of a series, in local time (so 18:00 stays 18:00 across daylight saving). */
export function seriesStarts(first: Date, repeat: Repeat): Date[] {
  if (repeat === 'weekly') {
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(first); d.setDate(first.getDate() + 7 * i); return d;
    });
  }
  if (repeat === 'monthly') {
    const nth = Math.ceil(first.getDate() / 7); // 5 = last
    const weekday = first.getDay();
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(first.getFullYear(), first.getMonth() + i, 1, first.getHours(), first.getMinutes());
      if (nth >= 5) {
        const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, first.getHours(), first.getMinutes());
        last.setDate(last.getDate() - ((last.getDay() - weekday + 7) % 7));
        return last;
      }
      d.setDate(1 + ((weekday - d.getDay() + 7) % 7) + 7 * (nth - 1));
      return d;
    });
  }
  return [first];
}
