import type { ReactNode } from 'react';

export function Mark({ size = 32, flowing = false }: { size?: number; flowing?: boolean }) {
  return (
    <svg className="mark" width={size} height={size * 0.9} viewBox="12 18 104 92" aria-hidden="true">
      <path d="M47 36H64V64H81M47 92H64V64" fill="none" stroke="currentColor" strokeWidth="7" strokeLinejoin="round" />
      {flowing && (
        <path
          className="mark-pulse"
          d="M47 36H64V64H81M47 92H64V64H81"
          fill="none"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      )}
      <path d="M15 24H47V48H15ZM15 80H47V104H15ZM81 52H113V76H81Z" fill="currentColor" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <a className="wordmark" href="/" aria-label="FicsitOps home">
      <Mark size={34} />
      <span>
        FICSIT<b>OPS</b>
      </span>
    </a>
  );
}

export function EmptyPlan({ children }: { children: ReactNode }) {
  return (
    <div className="empty-plan">
      <Mark size={64} flowing />
      <p className="tagline">
        Less calculating. <b>More building.</b>
      </p>
      <p>Pick something to make, or add a target with a rate above zero.</p>
      {children}
    </div>
  );
}
