import { FileUp } from 'lucide-react';
import { useId, useState } from 'react';
import { readSave, SaveError, type SaveSummary } from './save-file';

export function SaveReader({ onRead }: { onRead: (save: SaveSummary) => string }) {
  const [status, setStatus] = useState<{ kind: 'reading' } | { kind: 'done' | 'error'; message: string } | null>(null);
  const id = useId();
  async function open(file: File) {
    setStatus({ kind: 'reading' });
    try {
      const save = await readSave(new Uint8Array(await file.arrayBuffer()));
      setStatus({ kind: 'done', message: onRead(save) });
    } catch (error) {
      setStatus({
        kind: 'error',
        message: error instanceof SaveError ? error.message : 'This save could not be read.',
      });
    }
  }
  return (
    <div className="save-reader">
      <label className="save-pick" htmlFor={id}>
        <FileUp size={16} aria-hidden="true" /> Read my save
        <input
          id={id}
          type="file"
          accept=".sav"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void open(file);
          }}
        />
      </label>
      <p className="card-note">
        Marks what you have unlocked and switches on the alternates you have. Saves are in{' '}
        <code>%LOCALAPPDATA%\FactoryGame\Saved\SaveGames</code>. The file is read on this device and not sent anywhere.
      </p>
      <p role="status" className={status?.kind === 'error' ? 'save-error' : 'card-note'}>
        {status?.kind === 'reading' ? 'Reading the save…' : status?.message}
      </p>
    </div>
  );
}
