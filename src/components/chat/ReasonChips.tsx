/** Why someone is suggested: always shown, never hidden behind a score. */
const ReasonChips = ({ reasons, max = 3 }: { reasons: string[]; max?: number }) => (
  <div className="flex flex-wrap gap-1">
    {reasons.slice(0, max).map((r) => (
      <span key={r} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] leading-5 text-primary">{r}</span>
    ))}
  </div>
);

export default ReasonChips;
