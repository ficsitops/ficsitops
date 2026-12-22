import { Check, Copy, Link2 } from 'lucide-react';
import { useRef, useState } from 'react';

export function SharePanel({ makeLink }: { makeLink: () => Promise<string> }) {
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState<'yes' | 'blocked' | null>(null);
  const field = useRef<HTMLInputElement>(null);
  async function copy(text = link) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      setCopied('blocked');
      field.current?.select();
    }
  }
  return (
    <>
      <button className="button" popoverTarget="share-panel">
        <Link2 size={16} aria-hidden="true" />
        Share
      </button>
      <div
        id="share-panel"
        popover="auto"
        className="action-pop"
        role="dialog"
        aria-labelledby="share-heading"
        onToggle={(event) => {
          if ((event as unknown as ToggleEvent).newState !== 'open') return;
          setCopied(null);
          void makeLink().then((made) => {
            setLink(made);
            void copy(made);
          });
        }}
      >
        <h3 id="share-heading">Share this plan</h3>
        <div className="share-row">
          <input
            ref={field}
            readOnly
            value={link}
            aria-label="Link to this plan"
            onFocus={(event) => event.target.select()}
          />
          <button className="button" onClick={() => void copy()} disabled={!link}>
            {copied === 'yes' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copied === 'yes' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p aria-live="polite" className="card-note">
          {copied === 'yes' && 'Copied to the clipboard. '}
          {copied === 'blocked' && 'This browser would not copy it, so the link is selected: copy it with Ctrl+C. '}
          {link && `${link.length} characters. `}
          The plan is inside the link, so nothing is uploaded. Build progress stays on this device.
        </p>
      </div>
    </>
  );
}
