import { Download, FileJson, Image } from 'lucide-react';
import { useState } from 'react';

export type ImageView = { key: string; label: string };

export function ExportPanel({
  views,
  onPlanFile,
  onImages,
}: {
  views: readonly ImageView[];
  onPlanFile: () => void;
  onImages: (keys: string[]) => Promise<void>;
}) {
  const [picks, setChosen] = useState<ReadonlySet<string> | null>(null);
  const chosen = picks ?? new Set(views.slice(0, 1).map(({ key }) => key));
  const [state, setState] = useState<{ busy: boolean; message: string }>({ busy: false, message: '' });
  const picked = views.filter(({ key }) => chosen.has(key));
  async function images() {
    setState({ busy: true, message: `Drawing ${picked.length === 1 ? 'the picture' : `${picked.length} pictures`}…` });
    try {
      await onImages(picked.map(({ key }) => key));
      setState({ busy: false, message: `Saved ${picked.map(({ label }) => label).join(', ')}.` });
    } catch {
      setState({ busy: false, message: 'The picture could not be drawn. Try one view at a time, or zoom out first.' });
    }
  }
  return (
    <>
      <button className="button" popoverTarget="export-panel">
        <Download size={16} aria-hidden="true" />
        Export
      </button>
      <div id="export-panel" popover="auto" className="action-pop" role="dialog" aria-labelledby="export-heading">
        <h3 id="export-heading">Export</h3>
        <button
          className="button export-file"
          onClick={() => {
            onPlanFile();
            document.getElementById('export-panel')?.hidePopover();
          }}
        >
          <FileJson size={16} aria-hidden="true" />
          Plan file (.json)
        </button>
        <p className="card-note">Opens again with Import plan, here or on another device.</p>
        {views.length > 0 && (
          <>
            <fieldset className="export-views">
              <legend>Pictures of the plan</legend>
              {views.map(({ key, label }) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={chosen.has(key)}
                    onChange={(event) =>
                      setChosen(() => {
                        const next = new Set(chosen);
                        if (event.target.checked) next.add(key);
                        else next.delete(key);
                        return next;
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <button className="button" disabled={picked.length === 0 || state.busy} onClick={() => void images()}>
              <Image size={16} aria-hidden="true" />
              {picked.length > 1 ? `Save ${picked.length} pictures` : 'Save picture'}
            </button>
            <p className="card-note" aria-live="polite">
              {state.message || 'Each view is saved whole, as a PNG, however far it is zoomed.'}
            </p>
          </>
        )}
      </div>
    </>
  );
}
