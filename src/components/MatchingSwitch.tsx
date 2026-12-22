/** On/off switch for being suggested to fellow members. */
const MatchingSwitch = ({ on, saving, onChange }: { on: boolean; saving: boolean; onChange: (next: boolean) => void }) => (
  <button type="button" role="switch" aria-checked={on} aria-label="Match me with fellow members" disabled={saving}
    onClick={() => onChange(!on)}
    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-primary' : 'bg-muted-foreground/60'}`}>
    <span className={`inline-block h-5 w-5 rounded-full bg-background shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
  </button>
);

export default MatchingSwitch;
