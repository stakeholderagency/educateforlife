/**
 * Context-aware chat: shared types and rules. Nothing here calls an AI model.
 * Every suggestion comes from plain rules and the reasons the database returns.
 */
import type { PresentMember } from '@/hooks/useChatPresence';
import { isHappeningNow } from '@/lib/hub';

export type RoomKind = 'community' | 'event' | 'workgroup' | 'direct';

export type OverviewRoom = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  kind: string;
  sort_order: number;
  event_id: string | null;
  team_id: string | null;
  event_kind: string | null;
  event_location: string | null;
  starts_at: string | null;
  ends_at: string | null;
  i_am_going: boolean;
  other_user_id: string | null;
  other_name: string | null;
  other_avatar: string | null;
  last_message_at: string | null;
  last_read_at: string | null;
  unread: number;
  unread_mentions: number;
  unread_authors: string[];
  first_unread_id: string | null;
};

export type ChatMessage = {
  id: string;
  room_id: string;
  user_id: string;
  body: string;
  created_at: string;
  parent_id: string | null;
  kind: string;
  invite_id: string | null;
  mentions: string[];
  is_question: boolean;
  reply_count: number;
  last_reply_at: string | null;
};

export type Reaction = { message_id: string; user_id: string; emoji: string };

export type Match = {
  user_id: string;
  name: string;
  avatar_url: string | null;
  headline: string | null;
  score: number;
  reasons: string[];
};

export const REACTIONS = ['👍', '❤️', '🎉', '🙏', '💡', '😂'] as const;

/** Community values (Lazi, 2026-12-19). Thanks are given for one of them. */
export const COMMUNITY_VALUES = [
  'Generous with knowledge',
  'Lifts others up',
  'Listens deeply',
  'Builds together',
  'Shows up',
  'Brave and curious',
] as const;

/** "What I am here for" on the profile. Keys match the database check. */
export const HERE_FOR = [
  { value: 'learn', label: 'Learn new things' },
  { value: 'share_knowledge', label: 'Share what I know' },
  { value: 'mentor', label: 'Mentor someone' },
  { value: 'find_mentor', label: 'Find a mentor' },
  { value: 'collaborate', label: 'Collaborate with others' },
  { value: 'start_project', label: 'Start a project' },
  { value: 'join_project', label: 'Join a project' },
  { value: 'find_work', label: 'Find work' },
  { value: 'hire', label: 'Find people to hire' },
  { value: 'network', label: 'Grow my network' },
  { value: 'give_back', label: 'Give back' },
] as const;

export const hereForLabel = (v: string) => HERE_FOR.find((h) => h.value === v)?.label ?? v;

export const REPORT_REASONS = [
  { value: 'harassment', label: 'Harassment or unkindness' },
  { value: 'spam', label: 'Spam or selling' },
  { value: 'guidelines', label: 'Breaks the code of conduct' },
  { value: 'other', label: 'Something else' },
] as const;

/** Slash shortcuts in the message box. */
export const SLASH_COMMANDS = [
  { cmd: '/ask', label: 'Ask for help', hint: 'Post a question and see who could answer it' },
  { cmd: '/group', label: 'Start a work group', hint: 'Open the work group form' },
  { cmd: '/event', label: 'Propose an event', hint: 'Plan an activity, or share an idea for one' },
  { cmd: '/thank', label: 'Thank a member', hint: 'Say thank you for one of our values' },
] as const;
export type SlashCommand = (typeof SLASH_COMMANDS)[number]['cmd'];

/**
 * Personal moments stay human. The database refuses suggestions for these too;
 * the check here only keeps the screen quiet.
 */
export const SENSITIVE = /(burn.?out|struggl|grief|griev|depress|anxi|lonel|conflict|harass|abuse|suicid|self.?harm|illness|divorce|panic|lost my job)/i;

export const roomPath = (slug: string) => `/chat/${slug}`;

/** When an event room's event ends (or two hours after it starts). */
const endOf = (r: Pick<OverviewRoom, 'starts_at' | 'ends_at'>) =>
  r.ends_at ? new Date(r.ends_at).getTime() : new Date(r.starts_at ?? 0).getTime() + 2 * 3600_000;

export const isLiveEventRoom = (r: OverviewRoom) =>
  r.kind === 'event' && !!r.starts_at && isHappeningNow(r.starts_at, r.ends_at);

export const isTownhallRoom = (r: OverviewRoom) =>
  r.kind === 'event' && (r.event_kind === 'townhall' || r.event_location === 'townhall');

export type Featured = {
  room: OverviewRoom | null;
  /** An announcement can be featured instead of a room. */
  announcement?: { id: string; title: string; body: string } | null;
  label: string;
  why: string;
  tone: 'live' | 'soon' | 'group' | 'news' | 'calm';
};

/**
 * The one conversation that matters most right now, in this order:
 *  1. a Townhall (or other community event) that is live,
 *  2. an event you said you are going to that starts within 30 minutes,
 *  3. one of your work groups with new messages,
 *  4. a fresh announcement (last 48 hours),
 *  5. otherwise the General room.
 */
export const pickFeatured = (
  rooms: OverviewRoom[],
  opts: { townhallPeople?: PresentMember[]; announcement?: { id: string; title: string; body: string; created_at: string } | null } = {},
): Featured => {
  const now = Date.now();
  const live = rooms.filter(isLiveEventRoom).sort((a, b) => Number(isTownhallRoom(b)) - Number(isTownhallRoom(a)));
  if (live.length) {
    const r = live[0];
    const here = opts.townhallPeople?.length ?? 0;
    return {
      room: r,
      label: isTownhallRoom(r) ? 'Townhall live now' : 'Happening now',
      why: here ? `${here} ${here === 1 ? 'member is' : 'members are'} in the room` : 'Join the conversation while it happens',
      tone: 'live',
    };
  }
  const soon = rooms
    .filter((r) => r.kind === 'event' && r.i_am_going && r.starts_at)
    .filter((r) => {
      const start = new Date(r.starts_at as string).getTime();
      return start > now && start - now <= 30 * 60_000;
    })
    .sort((a, b) => (a.starts_at as string).localeCompare(b.starts_at as string));
  if (soon.length) {
    const mins = Math.max(1, Math.round((new Date(soon[0].starts_at as string).getTime() - now) / 60_000));
    return { room: soon[0], label: `Starts in ${mins} min`, why: 'You said you are going', tone: 'soon' };
  }
  const groups = rooms
    .filter((r) => r.kind === 'workgroup' && r.unread > 0)
    .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''));
  if (groups.length) {
    const g = groups[0];
    return { room: g, label: 'Your work group', why: `${g.unread} new ${g.unread === 1 ? 'message' : 'messages'}`, tone: 'group' };
  }
  const a = opts.announcement;
  if (a && now - new Date(a.created_at).getTime() < 48 * 3600_000) {
    return { room: null, announcement: a, label: 'New announcement', why: 'From a community leader', tone: 'news' };
  }
  const general = rooms.find((r) => r.slug === 'general') ?? rooms.find((r) => r.kind === 'community') ?? null;
  return { room: general, label: 'Community chat', why: 'Open conversation for everyone', tone: 'calm' };
};

/** Rooms grouped for the chat sidebar. Event rooms: live first, then by start. */
export const groupRooms = (rooms: OverviewRoom[]) => {
  const byStart = (a: OverviewRoom, b: OverviewRoom) => (a.starts_at ?? '').localeCompare(b.starts_at ?? '');
  const now = Date.now();
  return {
    community: rooms.filter((r) => r.kind === 'community'),
    events: rooms
      .filter((r) => r.kind === 'event' && endOf(r) > now - 24 * 3600_000)
      .sort((a, b) => Number(isLiveEventRoom(b)) - Number(isLiveEventRoom(a)) || byStart(a, b)),
    groups: rooms.filter((r) => r.kind === 'workgroup'),
    direct: rooms
      .filter((r) => r.kind === 'direct')
      .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? '')),
  };
};

export const roomTitle = (r: Pick<OverviewRoom, 'kind' | 'name' | 'other_name'>) =>
  r.kind === 'direct' ? r.other_name ?? 'Conversation' : r.name;

/** Finds the @word being typed at the cursor, if any. */
export const mentionAt = (text: string, cursor: number) => {
  const before = text.slice(0, cursor);
  const m = before.match(/(^|\s)@([\p{L}\p{M}'-]{0,30})$/u);
  return m ? { query: m[2], start: cursor - m[2].length - 1 } : null;
};

/**
 * A short, human opener for "Say hi", built from what two members have in common.
 * Plain templates: the member edits it before sending.
 */
export const sayHiOpener = (firstName: string, reasons: string[]) => {
  const r = reasons.find((x) => !x.startsWith('Active'));
  const hi = `Hi ${firstName}, welcome to Educatefor.Life!`;
  if (!r) return `${hi} What brought you here?`;
  if (r.startsWith('Shares your goal: ')) return `${hi} I see we share a goal: ${r.slice(18)}. Would you like to compare notes?`;
  if (r.startsWith('Also knows ')) return `${hi} I see you also work with ${r.slice(11)}. What are you working on at the moment?`;
  if (r.startsWith('Also into ')) return `${hi} I'm into ${r.slice(10)} too. How did you get into it?`;
  if (r.startsWith('Offers ')) return `${hi} I noticed you offer ${r.slice(7)}, which is something I'm looking for. Could we have a chat?`;
  if (r.startsWith('Looking for ')) return `${hi} I saw you're looking for ${r.slice(12).replace(/, which you offer$/, '')}. Happy to help if I can.`;
  if (r.startsWith('Near you')) return `${hi} Looks like we're neighbours. Fancy a coffee some time?`;
  return `${hi} What brought you here?`;
};

/** "How fellow members can best help me" (welcome questions). Keys match the database check. */
export const HELP_WAYS = [
  { value: 'chat', label: 'A chat about what I am working on' },
  { value: 'feedback', label: 'Honest feedback on my work or ideas' },
  { value: 'learning_buddy', label: 'A learning buddy for a skill' },
  { value: 'mentor', label: 'A mentor' },
  { value: 'work_group', label: 'A work group to build something with' },
  { value: 'workshops', label: 'Workshops and live sessions' },
  { value: 'introductions', label: 'Introductions to people I should meet' },
] as const;

export const helpWayLabel = (v: string) => HELP_WAYS.find((h) => h.value === v)?.label ?? v;

/** What a member reads when a connect invitation is refused (errors raised by send_chat_invite). */
export const connectErrorText = (message: string, first: string) => {
  if (/already connected/.test(message)) return `You are already connected with ${first}.`;
  if (/already invited/.test(message)) return `There is already an invitation waiting between you and ${first}. Open your chat to see it.`;
  if (/25 invitations/.test(message)) return 'You can send at most 25 invitations a day. Try again tomorrow.';
  if (/member not found/.test(message)) return `${first} can't receive invitations at the moment.`;
  if (/blocked/.test(message)) return `You can't connect with ${first}.`;
  return 'Could not send the invitation. Please try again.';
};
