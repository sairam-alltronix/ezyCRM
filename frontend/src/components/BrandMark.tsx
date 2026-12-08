/** Compact E-Flow mark, designed to stay clear in browser tabs and mobile headers. */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 104 104"
      className={className}
      role="img"
      aria-label="EzyCRM E-Flow icon"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width="104" height="104" rx="24" fill="#ed1c2e" />
      <path d="M31 25v54M31 25h38M31 52h27M31 79h38" fill="none" stroke="white" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="70" cy="25" r="6" fill="white" />
      <circle cx="59" cy="52" r="6" fill="white" />
      <circle cx="70" cy="79" r="6" fill="white" />
    </svg>
  );
}
