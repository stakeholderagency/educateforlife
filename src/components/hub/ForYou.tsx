import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

export type ForYouLink = { to: string; title: string; why: string; warm?: boolean };

/** Links picked from the member's profile and what they are working on. */
const ForYou = ({ links }: { links: ForYouLink[] }) => (
  <section aria-label="For you" className="rounded-2xl border border-border bg-card p-5">
    <h2 className="font-display text-lg font-semibold">For you</h2>
    <p className="mb-3 text-sm text-muted-foreground">Picked from your profile and what you are working on.</p>
    <div>
      {links.map((l) => {
        const inner = (
          <>
            <span className={`h-2 w-2 shrink-0 rounded-full ${l.warm ? 'bg-accent' : 'bg-primary'}`} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium group-hover:text-primary">{l.title}</span>
              <span className="block text-sm text-muted-foreground">{l.why}</span>
            </span>
            <ArrowRight className="w-4 h-4 shrink-0 text-primary" />
          </>
        );
        const cls = 'group flex items-center gap-3 border-t border-border/70 py-3';
        return l.to.startsWith('#')
          ? <a key={l.title} href={l.to} className={cls}>{inner}</a>
          : <Link key={l.title} to={l.to} className={cls}>{inner}</Link>;
      })}
    </div>
  </section>
);

export default ForYou;
