/** The Seeds currency icon: an amber seed sprouting two teal leaves. */
const SeedsIcon = ({ className = 'h-5 w-5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" strokeLinecap="round">
    <path d="M12 8.4v3" stroke="#2bc4b0" strokeWidth="1.8" />
    <path d="M12 8.8C11.6 5.4 9 3.2 5.1 3.4c.2 3.7 3 5.8 6.9 5.4z" fill="#2bc4b0" />
    <path d="M12 7.8c.4-2.9 2.8-4.8 6.4-4.6-.2 3.2-2.7 5-6.4 4.6z" fill="#5fe0cd" />
    <path d="M12 22.6C8.6 21 6.2 18 6.2 15.1c0-2.7 2.5-4.5 5.8-4.5s5.8 1.8 5.8 4.5c0 2.9-2.4 5.9-5.8 7.5z" fill="#f0b43c" />
    <path d="M12 12.4c-.9 3.1-.9 6.2 0 9.4" stroke="#b87a14" strokeWidth="1.3" />
    <path d="M8.5 14.6c.3-1.1 1-1.8 2-2.1" stroke="#ffe2a3" strokeWidth="1.2" />
  </svg>
);

export default SeedsIcon;
