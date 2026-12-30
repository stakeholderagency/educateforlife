import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Award } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** What a Legacy member sees instead of a Seeds balance: on the Hub, the Me page and their own profile. */
const LegacyStatus = ({ className = '', children }: { className?: string; children?: ReactNode }) => (
  <section aria-label="Legacy status" className={`rounded-xl border border-warm/30 bg-warm/5 p-4 ${className}`}>
    <div className="flex items-center gap-3">
      <Award className="h-9 w-9 shrink-0 text-warm" aria-hidden />
      <p className="font-display text-2xl font-bold leading-tight text-warm">Legacy member</p>
    </div>
    <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
      Your Legacy status gives you free access to all community activities and Builders Path B, for life. You don't need
      Seeds, so you don't collect them. You are still very welcome to host a session or help in other ways. The status is
      yours alone: people you invite join as new members.
    </p>
    {children}
    <Button asChild size="sm" variant="outline" className="mt-3 w-full sm:w-auto">
      <Link to="/profile/setup#contribute">Offer to host or help</Link>
    </Button>
  </section>
);

export default LegacyStatus;
