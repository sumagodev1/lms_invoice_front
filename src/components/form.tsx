import { useCallback, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import type { ApiError } from '../api';
import { useAction } from '../hooks';
import { Failure, Modal } from './ui';

/*
 * A form: its values and what is wrong with each field. The server validates (its messages are shown at the fields); the
 * panel only checks what it can say at once (`check`). Fields are tied to it by name.
 */
export interface Form<T> {
  values: T;
  set: <K extends keyof T>(key: K, value: T[K]) => void;
  patch: (v: Partial<T>) => void;
  errors: Record<string, string>;
  setErrors: (e: Record<string, string>) => void;
  changed: boolean;
}
export function useForm<T extends object>(initial: T): Form<T> {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [changed, setChanged] = useState(false);
  const patch = useCallback((v: Partial<T>) => {
    setValues((old) => ({ ...old, ...v }));
    setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !(k in v))));
    setChanged(true);
  }, []);
  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => patch({ [key]: value } as unknown as Partial<T>), [patch]);
  return { values, set, patch, errors, setErrors, changed };
}

interface Common {
  label: string;
  hint?: ReactNode;
  required?: boolean;
  wide?: boolean;
  disabled?: boolean;
}
export function Field({ label, hint, required, wide, error, children }: Common & { error?: string; children: (a: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; 'aria-required'?: true }) => ReactNode }) {
  const id = useId();
  return (
    <div className={wide ? 'field wide' : 'field'}>
      <label htmlFor={id}>
        {label}
        {required ? <span className="req"> *</span> : null}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-note` : undefined, 'aria-required': required ? true : undefined })}
      {error ? (
        <span className="err" id={`${id}-note`} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="hint" id={`${id}-note`}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

type Keys<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T] & string;
const said = (m: string | undefined, label: string) => (m === 'Required' || m === 'Must be a valid id' ? `${label} is required` : m);

export function TextField<T extends object>({ form, name, type = 'text', rows, placeholder, inputMode, maxLength, autoComplete, upper, list, ...f }: Common & {
  form: Form<T>;
  name: Keys<T, string>;
  type?: 'text' | 'date' | 'email' | 'password' | 'url' | 'number';
  rows?: number;
  placeholder?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  maxLength?: number;
  autoComplete?: string;
  upper?: boolean;
  list?: string[];
}) {
  const value = form.values[name] as string;
  const onChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => form.set(name, (upper ? e.target.value.toUpperCase() : e.target.value) as T[typeof name]);
  return (
    <Field {...f} error={said(form.errors[name], f.label)}>
      {(a) =>
        rows ? (
          <textarea {...a} className="inp" rows={rows} value={value} onChange={onChange} disabled={f.disabled} placeholder={placeholder} maxLength={maxLength} />
        ) : (
          <>
            <input {...a} className="inp" type={type} value={value} onChange={onChange} disabled={f.disabled} placeholder={placeholder} inputMode={inputMode} maxLength={maxLength} autoComplete={autoComplete ?? 'off'} list={list ? `${a.id}-list` : undefined} />
            {list ? (
              <datalist id={`${a.id}-list`}>
                {list.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            ) : null}
          </>
        )
      }
    </Field>
  );
}

export type Option = { value: string; label: string };
export function SelectField<T extends object>({ form, name, options, empty, onPick, ...f }: Common & { form: Form<T>; name: Keys<T, string>; options: Option[]; empty?: string; onPick?: (v: string) => void }) {
  const value = form.values[name] as string;
  return (
    <Field {...f} error={said(form.errors[name], f.label)}>
      {(a) => (
        <select
          {...a}
          className="inp"
          value={value}
          disabled={f.disabled}
          onChange={(e) => {
            form.set(name, e.target.value as T[typeof name]);
            onPick?.(e.target.value);
          }}
        >
          {empty !== undefined ? <option value="">{empty}</option> : null}
          {/* A value no longer offered (switched off) stays visible instead of silently becoming another. */}
          {value && !options.some((o) => o.value === value) ? <option value={value}>(current value)</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function CheckField<T extends object>({ form, name, label, hint, disabled, wide = true }: Common & { form: Form<T>; name: Keys<T, boolean> }) {
  const id = useId();
  const error = form.errors[name];
  return (
    <div className={wide ? 'field check wide' : 'field check'}>
      <label htmlFor={id}>
        <input id={id} type="checkbox" checked={form.values[name] as boolean} disabled={disabled} onChange={(e) => form.set(name, e.target.checked as T[typeof name])} aria-describedby={hint ? `${id}-note` : undefined} />
        <span>{label}</span>
      </label>
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint" id={`${id}-note`}>{hint}</span> : null}
    </div>
  );
}

/*
 * A form on a page or in a dialog: the failure on top, its fields, its buttons. When it is refused, the first wrong field gets
 * the focus (in a long form it may be off screen), or else the message on top is brought into view.
 */
export function FormBox({ onSubmit, error, shown, children, actions }: { onSubmit: () => Promise<unknown>; error: ApiError | null; shown?: string[]; children: ReactNode; actions: ReactNode }) {
  const box = useRef<HTMLFormElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await onSubmit();
    /* After the messages are on the page. */
    window.setTimeout(() => {
      const wrong = box.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (wrong) wrong.focus();
      else box.current?.querySelector('.notice.error')?.scrollIntoView?.({ block: 'nearest' });
    });
  };
  return (
    <form ref={box} onSubmit={(e) => void submit(e)} noValidate>
      <Failure error={error} shown={shown} />
      {children}
      <div className="actions">{actions}</div>
    </form>
  );
}

/*
 * A dialog with a form. `save` sends it and is shown its field errors; when it succeeds the dialog closes itself
 * (`onClose`), unless `save` answers false.
 */
export function FormDialog<T extends object>({ title, form, save, saveLabel = 'Save', onClose, children, size, danger, check, confirm }: {
  title: string;
  form: Form<T>;
  save: () => Promise<unknown>;
  saveLabel?: string;
  onClose: () => void;
  children: ReactNode;
  size?: 'wide' | 'full';
  danger?: boolean;
  check?: (v: T) => Record<string, string>;
  /* What cannot be undone (issuing an invoice): opens with the focus on Cancel, so an Enter as it opens does nothing. */
  confirm?: boolean;
}) {
  const action = useAction();
  const submit = async () => {
    const wrong = check?.(form.values) ?? {};
    form.setErrors(wrong);
    if (Object.keys(wrong).length) return;
    let failed: ApiError | null = null;
    const done = await action.run(async () => {
      try {
        return (await save()) !== false;
      } catch (e) {
        failed = e as ApiError;
        throw e;
      }
    });
    if (failed) form.setErrors((failed as ApiError).fields?.() ?? {});
    else if (done) onClose();
  };
  return (
    <Modal title={title} onClose={onClose} size={size} alert={confirm}>
      <FormBox
        onSubmit={submit}
        error={action.error}
        shown={Object.keys(form.values)}
        actions={
          <>
            <button type="button" className="btn ghost" onClick={onClose} disabled={action.busy} data-autofocus={confirm || undefined}>
              {danger ? 'Go back' : 'Cancel'}
            </button>
            <button type="submit" className={danger ? 'btn danger solid' : 'btn'} disabled={action.busy}>
              {action.busy ? 'Please wait…' : saveLabel}
            </button>
          </>
        }
      >
        {children}
      </FormBox>
    </Modal>
  );
}

/* Asks for a reason before a change that is kept in the history (cancel, reject, reverse, …). */
export function ReasonDialog({ title, text, label = 'Reason', field = 'reason', saveLabel, danger, onClose, save, optional }: {
  title: string;
  text?: ReactNode;
  label?: string;
  field?: string;
  saveLabel: string;
  danger?: boolean;
  onClose: () => void;
  save: (reason: string) => Promise<unknown>;
  optional?: boolean;
}) {
  const form = useForm<Record<string, string>>({ [field]: '' });
  return (
    <FormDialog
      title={title}
      form={form}
      saveLabel={saveLabel}
      danger={danger}
      onClose={onClose}
      save={() => save(form.values[field]!.trim())}
      check={(v): Record<string, string> => (!optional && v[field]!.trim().length < 3 ? { [field]: `${label} is required (at least 3 characters)` } : {})}
    >
      {text ? <div className="dialog-text">{text}</div> : null}
      <TextField form={form} name={field} label={label} rows={3} required={!optional} maxLength={1000} />
    </FormDialog>
  );
}

/* Why something cannot be deleted, and what to do instead. */
export const CannotDelete = ({ name, onClose, children }: { name: string; onClose: () => void; children: ReactNode }) => (
  <Modal title={`${name} cannot be deleted`} onClose={onClose} alert>
    <div className="dialog-text">{children}</div>
    <div className="actions">
      <button type="button" className="btn" onClick={onClose} data-autofocus>
        Close
      </button>
    </div>
  </Modal>
);

/* A yes / no question. */
export function ConfirmDialog({ title, children, yes, danger, ready = true, onClose, save }: { title: string; children: ReactNode; yes: string; danger?: boolean; ready?: boolean; onClose: () => void; save: () => Promise<unknown> }) {
  const action = useAction();
  const go = async () => {
    const ok = await action.run(async () => {
      await save();
      return true;
    });
    if (ok) onClose();
  };
  return (
    <Modal title={title} onClose={onClose} alert>
      <Failure error={action.error} />
      <div className="dialog-text">{children}</div>
      <div className="actions">
        <button type="button" className="btn ghost" onClick={onClose} disabled={action.busy} data-autofocus>
          No, go back
        </button>
        <button type="button" className={danger ? 'btn danger solid' : 'btn'} onClick={() => void go()} disabled={action.busy || !ready}>
          {action.busy ? 'Please wait…' : yes}
        </button>
      </div>
    </Modal>
  );
}

export const orNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());
/* A whole number typed in a field: its number, null when empty, or the text itself so the server's message names the field. */
export const whole = (v: string): number | null => {
  const t = v.trim();
  return t === '' ? null : /^-?\d+$/.test(t) ? Number(t) : (t as unknown as number);
};
