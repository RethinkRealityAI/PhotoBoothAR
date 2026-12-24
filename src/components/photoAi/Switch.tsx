/** The Photo AI switch: a 44 px target around a 28 px track. */
export default function Switch({ on, label, onChange, disabled = false }: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="group grid h-11 w-14 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)] disabled:opacity-45"
    >
      <span className={`relative block h-7 w-12 rounded-full transition-colors duration-200 ${on ? 'bg-[#5FD9A8]' : 'bg-white/20'}`}>
        <span className={`absolute left-1 top-1 h-5 w-5 rounded-full shadow-md transition-transform duration-200 ${on ? 'translate-x-5 bg-[#0B3B2C]' : 'bg-white/90'}`} />
      </span>
    </button>
  );
}
