import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Archive, KeyRound, PhoneOutgoing, X } from 'lucide-react';
import { Button } from './InternalUi';

interface Confirmation {
  title: string;
  message: string;
  action: string;
  kind: 'call' | 'archive' | 'revoke';
}

const icons = { call: PhoneOutgoing, archive: Archive, revoke: KeyRound };
const ConfirmationContext = createContext<((options: Confirmation) => Promise<boolean>) | null>(null);

export function useConfirmation() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error('ConfirmationProvider is missing');
  return confirm;
}

export function campaignConfirmation(name: string, count: number): Confirmation {
  return {
    kind: 'call',
    title: 'Start campaign?',
    message: `Starting "${name}" will place real calls to customers with recorded consent. This campaign has ${count} ${count === 1 ? 'recipient' : 'recipients'}.`,
    action: 'Start calls',
  };
}

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<Confirmation | null>(null);
  const pending = useRef<((confirmed: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  const request = useCallback((next: Confirmation) => new Promise<boolean>((resolve) => {
    if (pending.current) return resolve(false);
    pending.current = resolve;
    setOptions(next);
  }), []);

  useLayoutEffect(() => {
    if (!options) return;
    const element = dialog.current!;
    element.showModal();
    cancel.current?.focus();
    return () => {
      element.close();
      pending.current?.(false);
      pending.current = null;
    };
  }, [options]);

  function finish(confirmed: boolean) {
    const resolve = pending.current;
    pending.current = null;
    dialog.current?.close();
    setOptions(null);
    resolve?.(confirmed);
  }

  const Icon = options && icons[options.kind];
  return (
    <ConfirmationContext.Provider value={request}>
      {children}
      {options && Icon && (
        <dialog
          ref={dialog}
          className="pl-confirm"
          data-kind={options.kind}
          aria-labelledby="confirm-title"
          aria-describedby="confirm-message"
          onCancel={event => { event.preventDefault(); finish(false); }}
          onClick={event => { if (event.target === event.currentTarget) finish(false); }}
        >
          <div className="pl-confirm__body">
            <span className="pl-confirm__icon"><Icon size={22} aria-hidden="true" /></span>
            <Button type="button" variant="ghost" aria-label="Close dialog" onClick={() => finish(false)}>
              <X size={18} />
            </Button>
            <h2 id="confirm-title">{options.title}</h2>
            <p id="confirm-message">{options.message}</p>
            <footer>
              <button type="button" ref={cancel} className="pl-button pl-button--secondary" onClick={() => finish(false)}>Cancel</button>
              <Button type="button" onClick={() => finish(true)}>{options.action}</Button>
            </footer>
          </div>
        </dialog>
      )}
    </ConfirmationContext.Provider>
  );
}
