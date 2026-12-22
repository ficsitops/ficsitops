import { useEffect, useRef, useState, type ReactNode } from 'react';
import { transition } from './motion';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  CircleHelp,
  Maximize2,
  SlidersHorizontal,
  WandSparkles,
  X,
  type LucideIcon,
} from 'lucide-react';

export type SetupStep = {
  id: string;
  title: string;
  icon: LucideIcon;
  ask: string;
  summary: string;
  wide?: boolean;
  wideBody?: ReactNode;
  help?: string;
  body: ReactNode;
};

export type SetupMode = 'guided' | 'all';
const MODE_KEY = 'ficsitops.setup';

function storedMode(): SetupMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'all' ? 'all' : 'guided';
  } catch {
    return 'guided';
  }
}

export function SetupPanel({ steps }: { steps: readonly SetupStep[] }) {
  const [mode, setMode] = useState<SetupMode>(storedMode);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const choose = (next: SetupMode) =>
    transition(() => {
      setMode(next);
      try {
        localStorage.setItem(MODE_KEY, next);
      } catch {
        // Without storage the choice lasts until the page closes.
      }
    });
  const [folded, setFolded] = useState(false);
  const go = (index: number) =>
    transition(() => {
      setActive(Math.max(0, Math.min(steps.length - 1, index)));
      setFolded(false);
    });
  const head = (index: number) => (index === current && !folded ? transition(() => setFolded(true)) : go(index));
  const current = Math.min(active, steps.length - 1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const wideStep = steps.find((step) => step.id === expanded);
  const bodyOf = (step: SetupStep) =>
    step.id === expanded ? (
      <p className="card-note">Open in the wider view.</p>
    ) : (
      <>
        {step.wide && (
          <button type="button" className="quiet open-wide" onClick={() => transition(() => setExpanded(step.id))}>
            <Maximize2 size={14} aria-hidden="true" />
            Open in a wider view
          </button>
        )}
        {step.body}
      </>
    );

  return (
    <div className="setup" data-mode={mode}>
      <div className="setup-head">
        <h2 id="setup-heading">Plan setup</h2>
        <div className="setup-mode" role="group" aria-label="Setup view">
          <button type="button" aria-pressed={mode === 'guided'} onClick={() => choose('guided')}>
            <WandSparkles size={14} aria-hidden="true" />
            Guided
          </button>
          <button type="button" aria-pressed={mode === 'all'} onClick={() => choose('all')}>
            <SlidersHorizontal size={14} aria-hidden="true" />
            All settings
          </button>
        </div>
      </div>
      {mode === 'guided' ? (
        <>
          <div className="setup-progress" style={{ '--done': (current + 1) / steps.length } as React.CSSProperties}>
            <span>
              Step {current + 1} of {steps.length}
            </span>
          </div>
          <ol className="steps">
            {steps.map((step, index) => {
              const Icon = step.icon;
              const open = index === current && !folded;
              return (
                <li
                  key={step.id}
                  className="step"
                  data-state={open ? 'open' : index < current ? 'done' : index === current ? 'folded' : 'next'}
                  style={{ viewTransitionName: `step-${step.id}` }}
                >
                  <button
                    type="button"
                    className="step-head"
                    aria-expanded={open}
                    aria-controls={`step-${step.id}`}
                    onClick={() => head(index)}
                  >
                    <span className="step-mark" aria-hidden="true">
                      {index < current ? <Check size={13} /> : index + 1}
                    </span>
                    <span className="step-title">
                      <Icon size={15} aria-hidden="true" />
                      {step.title}
                    </span>
                    <span className="step-summary">{step.summary}</span>
                  </button>
                  {open && (
                    <div className="step-body" id={`step-${step.id}`} role="region" aria-label={step.title}>
                      <p className="step-ask">{step.ask}</p>
                      {step.help && <p className="card-note step-help">{step.help}</p>}
                      {bodyOf(step)}
                      <div className="step-nav">
                        {index > 0 && (
                          <button type="button" className="quiet" onClick={() => go(index - 1)}>
                            <ChevronLeft size={15} aria-hidden="true" />
                            Back
                          </button>
                        )}
                        {index < steps.length - 1 ? (
                          <button type="button" className="primary" onClick={() => go(index + 1)}>
                            Next: {steps[index + 1].title}
                            <ArrowRight size={15} aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="step-done">
                            <Check size={15} aria-hidden="true" />
                            All set. Change anything above at any time.
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <div className="settings">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <details
                key={step.id}
                className="setting"
                open={!closed.has(step.id)}
                style={{ viewTransitionName: `step-${step.id}` }}
                onToggle={(event) => {
                  const isOpen = event.currentTarget.open;
                  setClosed((before) => {
                    if (isOpen !== before.has(step.id)) return before;
                    const next = new Set(before);
                    if (isOpen) next.delete(step.id);
                    else next.add(step.id);
                    return next;
                  });
                }}
              >
                <summary>
                  <span className="step-title">
                    <Icon size={15} aria-hidden="true" />
                    {step.title}
                  </span>
                  <span className="step-summary">{step.summary}</span>
                </summary>
                {step.help && (
                  <>
                    <button
                      type="button"
                      className="setting-help"
                      popoverTarget={`help-${step.id}`}
                      aria-label={`About ${step.title}`}
                    >
                      <CircleHelp size={15} aria-hidden="true" />
                    </button>
                    <p id={`help-${step.id}`} popover="auto" className="help-pop">
                      {step.help}
                    </p>
                  </>
                )}
                <div className="setting-body">{bodyOf(step)}</div>
              </details>
            );
          })}
        </div>
      )}
      {wideStep && <WideEditor step={wideStep} onClose={() => transition(() => setExpanded(null))} />}
    </div>
  );
}

function WideEditor({ step, onClose }: { step: SetupStep; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  const Icon = step.icon;
  return (
    <dialog
      ref={dialog}
      className="wide-editor"
      aria-labelledby={`wide-${step.id}`}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header>
        <h2 id={`wide-${step.id}`}>
          <Icon size={18} aria-hidden="true" />
          {step.title}
          <span className="step-summary">{step.summary}</span>
        </h2>
        <button type="button" className="quiet" onClick={onClose}>
          <X size={15} aria-hidden="true" />
          Done
        </button>
      </header>
      <p className="step-ask">{step.ask}</p>
      {step.help && <p className="card-note">{step.help}</p>}
      <div className="wide-body">{step.wideBody ?? step.body}</div>
    </dialog>
  );
}
