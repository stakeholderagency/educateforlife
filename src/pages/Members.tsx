import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { motion } from 'framer-motion';
import { Search, MapPin, Rocket, GraduationCap, Heart, Briefcase, Users, Mail, CheckSquare, Merge, Send, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Enums } from '@/integrations/supabase/types';
import Navbar from '@/components/Navbar';
import LegacyInviteDialog from '@/components/LegacyInviteDialog';
import BulkInviteDialog, { type BulkRecipient } from '@/components/BulkInviteDialog';
import MergeMembersDialog from '@/components/MergeMembersDialog';
import DeleteMembersDialog from '@/components/DeleteMembersDialog';
import { MAX_MERGE, duplicateGroups, type MemberRef } from '@/lib/memberDuplicates';
import { emailStatusLabel, emailStatusTone } from '@/lib/memberEmails';

type MemberType = Enums<'member_type'>;

interface UnifiedMember {
  id: string;
  display_name: string | null;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  headline: string | null;
  bio: string | null;
  avatar_url: string | null;
  location_city: string | null;
  location_country: string | null;
  member_type: MemberType[] | null;
  skills: string[] | null;
  user_id: string | null;
  join_date: string | null;
  is_legacy: boolean;
  /** Signed up and onboarded on the platform (includes activated Legacy members). */
  is_active: boolean;
  /** Activated Legacy account (lifelong Legacy privileges). */
  is_legacy_member: boolean;
  /** Admins only, while merging or deleting: accounts the directory leaves out, and why. */
  not_listed?: string;
}

const typeIcons: Record<MemberType, typeof Rocket> = {
  entrepreneur: Rocket,
  academic: GraduationCap,
  learner: Heart,
  professional: Briefcase,
};

const typeLabels: Record<MemberType, string> = {
  entrepreneur: 'Entrepreneur',
  academic: 'Academic',
  learner: 'Lifelong Learner',
  professional: 'Professional',
};

const fromProfile = (p: any): UnifiedMember => ({
  id: p.id,
  display_name: p.display_name,
  full_name: p.full_name,
  first_name: p.first_name,
  last_name: p.last_name,
  headline: p.headline,
  bio: p.bio,
  avatar_url: p.avatar_url,
  location_city: p.location_city,
  location_country: p.location_country,
  member_type: p.member_type as MemberType[] | null,
  skills: p.skills,
  user_id: p.user_id,
  join_date: p.join_date,
  is_legacy: false,
  is_active: true,
  is_legacy_member: !!p.is_legacy_member,
});

const memberName = (p: UnifiedMember) =>
  p.display_name || p.full_name || `${p.first_name || ''} ${p.last_name || ''}`.trim();
const refOf = (p: UnifiedMember): MemberRef => (p.user_id ? `user:${p.user_id}` : `legacy:${p.id}`);

const Members = () => {
  const { user } = useAuth();
  const [members, setMembers] = useState<UnifiedMember[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [countryFilter, setCountryFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  // Admin only: latest open Legacy activation invite per legacy member.
  const [invitedAt, setInvitedAt] = useState<Record<string, string>>({});
  const [inviteFor, setInviteFor] = useState<string | null>(null);
  // Admin only: email status synced from Brevo (unsubscribes, bounces), per legacy member.
  const [emailBlock, setEmailBlock] = useState<Record<string, string>>({});
  // Admin only: email address per legacy member, and the latest email we sent them (status from Brevo).
  const [legacyEmail, setLegacyEmail] = useState<Record<string, string>>({});
  const [lastEmail, setLastEmail] = useState<Record<string, { subject: string; sent_at: string; status: string }>>({});
  // Admin only: pick members, then write one email to everyone selected.
  const [selectMode, setSelectMode] = useState(false);
  // Admin only: pick duplicates to merge, or records to delete.
  const [manageMode, setManageMode] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [notListed, setNotListed] = useState<UnifiedMember[]>([]);
  const [accountEmail, setAccountEmail] = useState<Record<string, string>>({});
  const [mergeOpen, setMergeOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [inviteFilter, setInviteFilter] = useState<string>('all');

  useEffect(() => {
    if (!isAdmin) { setInvitedAt({}); return; }
    supabase
      .from('legacy_invitations' as any)
      .select('legacy_member_id, sent_at')
      .is('accepted_at', null)
      .is('revoked_at', null)
      .then(({ data }) => {
        const map: Record<string, string> = {};
        ((data || []) as any[]).forEach((r) => {
          if (r.legacy_member_id && (!map[r.legacy_member_id] || r.sent_at > map[r.legacy_member_id])) {
            map[r.legacy_member_id] = r.sent_at;
          }
        });
        setInvitedAt(map);
      });
    supabase
      .from('email_contacts' as any)
      .select('legacy_member_id, unsubscribed_at, spam_reported_at, hard_bounced_at')
      .not('legacy_member_id', 'is', null)
      .then(({ data }) => {
        const map: Record<string, string> = {};
        ((data || []) as any[]).forEach((r) => {
          if (r.unsubscribed_at || r.spam_reported_at) map[r.legacy_member_id] = 'Unsubscribed from emails';
          else if (r.hard_bounced_at) map[r.legacy_member_id] = 'Email address bounced';
        });
        setEmailBlock(map);
      });
    // Admins can read legacy_members (RLS "Admins can manage legacy members"); 641+ rows, so page through.
    (async () => {
      const map: Record<string, string> = {};
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase.from('legacy_members').select('id, email').range(from, from + 999);
        ((data || []) as any[]).forEach((r) => { if (r.email && String(r.email).trim()) map[r.id] = String(r.email).trim(); });
        if (!data || data.length < 1000) break;
      }
      setLegacyEmail(map);
    })();
    (async () => {
      const map: Record<string, { subject: string; sent_at: string; status: string }> = {};
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase
          .from('member_emails' as any)
          .select('legacy_member_id, subject, sent_at, status')
          .not('legacy_member_id', 'is', null)
          .order('sent_at', { ascending: false })
          .range(from, from + 999);
        ((data || []) as any[]).forEach((r) => { if (!map[r.legacy_member_id]) map[r.legacy_member_id] = r; });
        if (!data || data.length < 1000) break;
      }
      setLastEmail(map);
    })();
  }, [isAdmin, version]);

  // Login addresses and the accounts the directory leaves out: only needed for merging and deleting.
  useEffect(() => {
    if (!isAdmin || !manageMode) return;
    supabase.rpc('admin_member_emails').then(({ data }) => {
      setAccountEmail(Object.fromEntries((data || []).filter((r) => r.email).map((r) => [r.user_id, r.email!])));
    });
    supabase
      .from('public_profiles' as any)
      .select('*')
      .or('onboarding_completed.eq.false,directory_removed_at.not.is.null')
      .then(({ data }) => setNotListed(((data || []) as any[]).map((p) => ({
        ...fromProfile(p),
        is_active: false,
        not_listed: p.directory_removed_at ? 'Hidden from directory' : 'Signup not finished',
      }))));
  }, [isAdmin, manageMode, version]);

  useEffect(() => {
    if (!user) { setIsAdmin(false); return; }
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('role', 'admin')
      .maybeSingle()
      .then(({ data }) => setIsAdmin(!!data));
  }, [user]);

  useEffect(() => {
    const fetchMembers = async () => {
      const [profilesRes, legacyRes] = await Promise.all([
        supabase
          .from('public_profiles' as any)
          .select('*')
          .eq('onboarding_completed', true)
          .order('created_at', { ascending: false }),
        supabase
          .from('public_legacy_members' as any)
          .select('id, first_name, last_name, display_name, headline, bio, avatar_url, location_city, location_country, member_type, join_date, referral_count')
          .order('join_date', { ascending: true }),
      ]);

      const profilesData = (profilesRes.data || []) as any[];

      // Removed members are hidden by the view, except for admins and the member themselves.
      const profileMembers: UnifiedMember[] = profilesData.filter((p: any) => !p.directory_removed_at).map(fromProfile);

      const legacyMembers: UnifiedMember[] = (legacyRes.data || []).map((l: any) => ({
        id: l.id,
        display_name: l.display_name,
        full_name: null,
        first_name: l.first_name,
        last_name: l.last_name,
        headline: l.headline,
        bio: l.bio,
        avatar_url: l.avatar_url,
        location_city: l.location_city,
        location_country: l.location_country,
        member_type: null,
        skills: null,
        user_id: null,
        join_date: l.join_date,
        is_legacy: true,
        is_active: false,
        is_legacy_member: false,
      }));

      setMembers([...profileMembers, ...legacyMembers]);
      setLoading(false);
    };
    fetchMembers();
  }, [version]);

  const countries = Array.from(
    new Set(members.map((m) => m.location_country).filter(Boolean) as string[])
  ).sort();

  const emailOf = (p: UnifiedMember) => (p.user_id ? accountEmail[p.user_id] : legacyEmail[p.id]);
  const everyone = manageMode ? [...members, ...notListed] : members;
  // Same name (in any order, ignoring accents and capitals) or same email address.
  const groups = manageMode ? duplicateGroups(everyone.map((p) => ({ id: p.id, name: memberName(p), email: emailOf(p) }))) : {};

  const filtered = everyone.filter((p) => {
    if (manageMode && duplicatesOnly && groups[p.id] === undefined) return false;
    const name = p.display_name || p.full_name || `${p.first_name || ''} ${p.last_name || ''}`.trim();
    const matchesSearch =
      !search ||
      name.toLowerCase().includes(search.toLowerCase()) ||
      (p.headline || '').toLowerCase().includes(search.toLowerCase()) ||
      (p.bio || '').toLowerCase().includes(search.toLowerCase()) ||
      (manageMode && (emailOf(p) || '').toLowerCase().includes(search.toLowerCase())) ||
      (p.skills || []).some((s) => s.toLowerCase().includes(search.toLowerCase()));
    const matchesType = typeFilter === 'all' || (p.member_type && p.member_type.includes(typeFilter as MemberType));
    const matchesCountry = countryFilter === 'all' || p.location_country === countryFilter;
    const matchesInvite =
      !isAdmin || inviteFilter === 'all' ||
      (inviteFilter === 'not_invited' && p.is_legacy && !invitedAt[p.id] && !lastEmail[p.id] && !emailBlock[p.id]) ||
      (inviteFilter === 'invited' && p.is_legacy && (!!invitedAt[p.id] || !!lastEmail[p.id]) && !emailBlock[p.id]) ||
      (inviteFilter === 'problem' && p.is_legacy && (!!emailBlock[p.id] || ['hard_bounce', 'invalid_email', 'blocked', 'spam', 'soft_bounce'].includes(lastEmail[p.id]?.status))) ||
      (inviteFilter === 'active' && p.is_active);
    return matchesSearch && matchesType && matchesCountry && matchesInvite;
  });
  // Keep the records of one person next to each other.
  if (manageMode && duplicatesOnly) filtered.sort((a, b) => groups[a.id] - groups[b.id]);

  const picked = manageMode
    ? everyone.filter((p) => selected.has(p.id)).map((p) => ({ ref: refOf(p), name: memberName(p) || emailOf(p) || 'No name', email: emailOf(p) }))
    : [];
  const pickedDone = () => { setSelected(new Set()); setVersion((v) => v + 1); };

  // Who can get a Legacy invite: legacy rows with an email that has not unsubscribed or bounced.
  const canInvite = (p: UnifiedMember) => p.is_legacy && !!legacyEmail[p.id] && !emailBlock[p.id];
  const selectableShown = filtered.filter(canInvite);
  const toggle = (id: string) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const bulkRecipients: BulkRecipient[] = members
    .filter((p) => selected.has(p.id) && canInvite(p))
    .map((p) => ({
      id: p.id,
      name: p.display_name || `${p.first_name || ''} ${p.last_name || ''}`.trim() || legacyEmail[p.id],
      first_name: p.first_name,
      email: legacyEmail[p.id],
      invitedAt: invitedAt[p.id] || lastEmail[p.id]?.sent_at,
    }));

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="max-w-6xl mx-auto px-6 pt-28 pb-16">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <div className="flex items-center gap-3 mb-2">
            <Users className="w-8 h-8 text-primary" />
            <h1 className="font-display text-3xl font-bold text-foreground">Community Members</h1>
          </div>
          <p className="text-muted-foreground mb-8">
            Discover and connect with {members.length} members of our global community.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 mb-8">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by name, headline, or bio..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Members</SelectItem>
                {Object.entries(typeLabels).map(([val, label]) => (
                  <SelectItem key={val} value={val}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={countryFilter} onValueChange={setCountryFilter}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="All countries" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Countries</SelectItem>
                {countries.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isAdmin && (
              <Select value={inviteFilter} onValueChange={setInviteFilter}>
                <SelectTrigger className="w-56">
                  <SelectValue placeholder="Invite status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any invite status</SelectItem>
                  <SelectItem value="not_invited">Legacy, not invited yet</SelectItem>
                  <SelectItem value="invited">Legacy, invited, not active</SelectItem>
                  <SelectItem value="problem">Bounced, blocked or unsubscribed</SelectItem>
                  <SelectItem value="active">Active on the platform</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-3 mb-6 -mt-4 text-sm">
              {manageMode ? (
                <>
                  <span className="text-foreground font-medium">{selected.size} selected</span>
                  {selected.size > 0 && (
                    <button type="button" className="text-muted-foreground hover:underline" onClick={() => setSelected(new Set())}>
                      Clear
                    </button>
                  )}
                  <Button variant="hero" size="sm" disabled={picked.length < 2 || picked.length > MAX_MERGE} onClick={() => setMergeOpen(true)}>
                    <Merge className="w-4 h-4 mr-2" /> Merge
                  </Button>
                  <Button variant="outline" size="sm" disabled={picked.length === 0} onClick={() => setDeleteOpen(true)}>
                    <Trash2 className="w-4 h-4 mr-2" /> Delete
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setManageMode(false); setDuplicatesOnly(false); setSelected(new Set()); }}>
                    <X className="w-4 h-4 mr-1" /> Done
                  </Button>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-primary" checked={duplicatesOnly} onChange={(e) => setDuplicatesOnly(e.target.checked)} />
                    Show possible duplicates only
                  </label>
                  <span className="text-xs text-muted-foreground w-full">
                    Pick 2 to {MAX_MERGE} records of the same person to merge, or any records to delete. Possible duplicates have the same name or email address.
                  </span>
                </>
              ) : !selectMode ? (
                <>
                <Button variant="outline" size="sm" onClick={() => setSelectMode(true)}>
                  <CheckSquare className="w-4 h-4 mr-2" /> Select members to email
                </Button>
                <Button variant="outline" size="sm" onClick={() => setManageMode(true)}>
                  <Merge className="w-4 h-4 mr-2" /> Merge or delete members
                </Button>
                </>
              ) : (
                <>
                  <span className="text-foreground font-medium">{selected.size} selected</span>
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => setSelected((s) => new Set([...s, ...selectableShown.map((p) => p.id)]))}
                  >
                    Select all {selectableShown.length} shown
                  </button>
                  {selected.size > 0 && (
                    <button type="button" className="text-muted-foreground hover:underline" onClick={() => setSelected(new Set())}>
                      Clear
                    </button>
                  )}
                  <Button variant="hero" size="sm" disabled={bulkRecipients.length === 0} onClick={() => setBulkOpen(true)}>
                    <Send className="w-4 h-4 mr-2" /> Write email to {bulkRecipients.length}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setSelectMode(false); setSelected(new Set()); }}>
                    <X className="w-4 h-4 mr-1" /> Done
                  </Button>
                  <span className="text-xs text-muted-foreground w-full">
                    Only Legacy members who have not activated, with an email that has not bounced or unsubscribed, can be selected.
                  </span>
                </>
              )}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="bg-card border border-border rounded-xl p-6 animate-pulse h-48" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <Users className="w-12 h-12 mx-auto mb-4 opacity-40" />
              <p>No members found matching your criteria.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((p, i) => {
                const memberTypes = p.member_type || [];
                const anonymise = p.is_legacy && !isAdmin;
                const fullName = p.display_name || p.full_name || `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Community Member';
                const initialsRaw = ((p.first_name?.[0] || '') + (p.last_name?.[0] || '')) || fullName.replace(/[^A-Za-z]/g, '').slice(0, 2);
                const anonInitials = initialsRaw.toUpperCase().split('').join('.') + (initialsRaw ? '.' : '');
                const name = anonymise ? (anonInitials || 'Anonymous Member') : fullName;
                const initials = (anonymise ? initialsRaw : fullName).slice(0, 2).toUpperCase();
                const avatarSrc = anonymise ? undefined : (p.avatar_url || '/default-avatar.svg');
                const cardContent = (
                  <div className="block bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors group">
                    <div className="flex items-start gap-4">
                      <Avatar className="w-12 h-12 border border-primary/20">
                        {avatarSrc && <AvatarImage src={avatarSrc} />}
                        <AvatarFallback className="font-display text-sm bg-primary/20 text-primary">{initials || '?'}</AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-display font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                            {name}
                          </h3>
                          {p.is_legacy && (
                            <Badge variant="outline" className="text-[9px] shrink-0 text-muted-foreground" title="Legacy member who has not activated their account yet">
                              Legacy · not yet active
                            </Badge>
                          )}
                          {p.is_legacy_member && (
                            <Badge className="text-[9px] shrink-0 bg-warm/15 text-warm border-warm/30 hover:bg-warm/15" title="Activated Legacy account">
                              Legacy
                            </Badge>
                          )}
                          {p.not_listed && <Badge variant="outline" className="text-[9px] shrink-0 text-muted-foreground">{p.not_listed}</Badge>}
                          {p.is_active && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-500 shrink-0" title="Active on the platform">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Active
                            </span>
                          )}
                        </div>
                        {(p.headline || p.bio) && !anonymise && (
                          <p className="text-sm text-muted-foreground truncate mt-0.5">{p.headline || p.bio}</p>
                        )}
                        {manageMode && (
                          <p className="text-xs text-foreground/80 truncate mt-1">{emailOf(p) || 'No email address'}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-muted-foreground">
                          {memberTypes.map((mt) => {
                            const TypeIcon = typeIcons[mt];
                            return (
                              <span key={mt} className="flex items-center gap-1">
                                <TypeIcon className="w-3 h-3" /> {typeLabels[mt]}
                              </span>
                            );
                          })}
                          {(p.location_city || p.location_country) && (
                            <span className="flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {[p.location_city, p.location_country].filter(Boolean).join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {p.skills && p.skills.length > 0 && !anonymise && (
                      <div className="flex flex-wrap gap-1 mt-3">
                        {p.skills.slice(0, 4).map((s, j) => (
                          <Badge key={j} variant="secondary" className="text-[10px]">{s}</Badge>
                        ))}
                        {p.skills.length > 4 && (
                          <Badge variant="secondary" className="text-[10px]">+{p.skills.length - 4}</Badge>
                        )}
                      </div>
                    )}
                  </div>
                );

                return (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i * 0.02, 0.5) }}
                  >
                    {selectMode || manageMode ? (
                      manageMode || canInvite(p) ? (
                        <div
                          role="checkbox"
                          tabIndex={0}
                          aria-checked={selected.has(p.id)}
                          aria-label={name}
                          onClick={() => toggle(p.id)}
                          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(p.id); } }}
                          className={`relative block w-full text-left rounded-xl cursor-pointer ${selected.has(p.id) ? 'ring-2 ring-primary' : ''}`}
                        >
                          <input
                            type="checkbox"
                            readOnly
                            tabIndex={-1}
                            checked={selected.has(p.id)}
                            className="absolute top-3 right-3 w-4 h-4 accent-primary pointer-events-none"
                          />
                          {cardContent}
                        </div>
                      ) : (
                        <div className="opacity-50">{cardContent}</div>
                      )
                    ) : p.user_id ? (
                      <Link to={`/members/${p.user_id}`}>{cardContent}</Link>
                    ) : p.is_legacy ? (
                      <Link to={`/members/legacy/${p.id}`}>{cardContent}</Link>
                    ) : (
                      cardContent
                    )}
                    {isAdmin && p.is_legacy && emailBlock[p.id] && (
                      <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground px-1">
                        <Mail className="w-3.5 h-3.5" /> {emailBlock[p.id]}
                        {emailBlock[p.id].startsWith('Email') && (
                          <button type="button" onClick={() => setInviteFor(p.id)} className="text-primary hover:underline ml-1">
                            Try again
                          </button>
                        )}
                      </p>
                    )}
                    {isAdmin && p.is_legacy && !emailBlock[p.id] && (lastEmail[p.id] || invitedAt[p.id]) && (
                      <p className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-xs px-1">
                        <Mail className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="text-muted-foreground">
                          Invited {new Date(lastEmail[p.id]?.sent_at || invitedAt[p.id]).toLocaleDateString()}
                        </span>
                        {lastEmail[p.id] && (
                          <span className={emailStatusTone(lastEmail[p.id].status)}>
                            · {emailStatusLabel[lastEmail[p.id].status] ?? lastEmail[p.id].status}
                          </span>
                        )}
                        {!selectMode && !manageMode && (
                          <button type="button" onClick={() => setInviteFor(p.id)} className="text-primary hover:underline ml-1">
                            Resend
                          </button>
                        )}
                      </p>
                    )}
                    {isAdmin && p.is_legacy && !emailBlock[p.id] && !lastEmail[p.id] && !invitedAt[p.id] && !selectMode && !manageMode && (
                      <button
                        type="button"
                        onClick={() => setInviteFor(p.id)}
                        className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-primary hover:underline px-1"
                      >
                        <Mail className="w-3.5 h-3.5" /> Invite to activate Legacy account
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}
        </motion.div>
      </div>
      {isAdmin && (
        <LegacyInviteDialog
          legacyId={inviteFor}
          open={!!inviteFor}
          onOpenChange={(o) => { if (!o) setInviteFor(null); }}
          onSent={(id, sentAt) => {
            setInvitedAt((m) => ({ ...m, [id]: sentAt }));
            setLastEmail((m) => ({ ...m, [id]: { subject: '', sent_at: sentAt, status: 'sent' } }));
          }}
        />
      )}
      {isAdmin && <MergeMembersDialog members={picked} open={mergeOpen} onOpenChange={setMergeOpen} onMerged={pickedDone} />}
      {isAdmin && <DeleteMembersDialog members={picked} open={deleteOpen} onOpenChange={setDeleteOpen} onDeleted={pickedDone} />}
      {isAdmin && (
        <BulkInviteDialog
          recipients={bulkRecipients}
          open={bulkOpen}
          onOpenChange={setBulkOpen}
          onSent={(sent) => {
            setInvitedAt((m) => ({ ...m, ...Object.fromEntries(sent.map((x) => [x.id, x.sentAt])) }));
            setLastEmail((m) => ({ ...m, ...Object.fromEntries(sent.map((x) => [x.id, { subject: '', sent_at: x.sentAt, status: 'sent' }])) }));
            setSelected((s) => { const next = new Set(s); sent.forEach((x) => next.delete(x.id)); return next; });
          }}
        />
      )}
    </div>
  );
};

export default Members;
