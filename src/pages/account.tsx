import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../api';
import { Field, FormBox, useForm, type Form } from '../components/form';
import { Card, Details, Failure, Icon, Notice, PageHead, useToast } from '../components/ui';
import { useAction, useTitle } from '../hooks';
import { homeOf, useSession } from '../session';
import type { Profile } from '../types';

export function PasswordField<T extends object>({ form, name, label, autoComplete, hint, required = true }: { form: Form<T>; name: keyof T & string; label: string; autoComplete: string; hint?: string; required?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} error={form.errors[name]} hint={hint} required={required}>
      {(a) => (
        <div className="pw">
          <input {...a} className="inp" type={shown ? 'text' : 'password'} value={form.values[name] as string} autoComplete={autoComplete} maxLength={128} onChange={(e) => form.set(name, e.target.value as T[typeof name])} />
          <button type="button" className="link-btn small" onClick={() => setShown(!shown)} aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
            {shown ? 'Hide' : 'Show'}
          </button>
        </div>
      )}
    </Field>
  );
}

export function LoginPage() {
  useTitle('Sign in');
  const { user, signIn, ended } = useSession();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const form = useForm({ email: '', password: '' });
  const action = useAction();
  if (user) return <Navigate to={from && from !== '/' ? from : homeOf(user)} replace />;
  const submit = async () => {
    const wrong: Record<string, string> = {};
    if (!form.values.email.trim()) wrong.email = 'Enter your email';
    if (!form.values.password) wrong.password = 'Enter your password';
    form.setErrors(wrong);
    if (Object.keys(wrong).length) return;
    await action.run(async () => {
      const r = await api.post<{ token: string; user: Profile }>('/auth/login', { email: form.values.email.trim(), password: form.values.password });
      signIn(r.data.token, r.data.user);
    });
  };
  return (
    <div className="auth">
      <div className="auth-side">
        <span className="brand-mark" aria-hidden="true">
          <Icon name="invoice" size={22} />
        </span>
        <h1>Payment Portal</h1>
        <p>Purchase orders, Annexure-wise tax invoices and payments for every training batch.</p>
      </div>
      <main className="auth-form">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2>Sign in</h2>
          {ended && !action.error ? <Notice tone="info">Your session has ended. Please sign in again.</Notice> : null}
          <Failure error={action.error} shown={['email', 'password']} />
          <Field label="Email" required error={form.errors.email ?? action.error?.fields().email}>
            {(a) => <input {...a} className="inp" type="email" autoComplete="username" autoFocus value={form.values.email} onChange={(e) => form.set('email', e.target.value)} />}
          </Field>
          <PasswordField form={form} name="password" label="Password" autoComplete="current-password" />
          <button className="btn block" disabled={action.busy}>
            {action.busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    </div>
  );
}

export function AccountPage() {
  const { user, renew } = useSession();
  const toast = useToast();
  const empty = { current_password: '', new_password: '', again: '' };
  const form = useForm(empty);
  const action = useAction();
  const save = async () => {
    const v = form.values;
    const wrong: Record<string, string> = {};
    if (!v.current_password) wrong.current_password = 'Enter your current password';
    if (!v.new_password) wrong.new_password = 'Enter a new password';
    else if (v.again !== v.new_password) wrong.again = 'The two new passwords are not the same';
    form.setErrors(wrong);
    if (Object.keys(wrong).length) return;
    await action.run(async () => {
      try {
        const r = await api.post<{ token: string }>('/auth/change-password', { current_password: v.current_password, new_password: v.new_password });
        renew(r.data.token);
        form.patch(empty);
        toast('Password changed. Your other sessions have ended.');
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  };
  if (!user) return null;
  return (
    <>
      <PageHead title="Your account" />
      <Card title="Profile">
        <Details
          items={[
            ['Name', user.name],
            ['Email', user.email],
            ['Role', user.role.name],
          ]}
        />
      </Card>
      <Card title="Change password" sub="At least 10 characters, with letters and digits.">
        <FormBox
          onSubmit={save}
          error={action.error}
          shown={Object.keys(empty)}
          actions={
            <button className="btn" disabled={action.busy}>
              {action.busy ? 'Saving…' : 'Change password'}
            </button>
          }
        >
          <div className="form-grid three">
            <PasswordField form={form} name="current_password" label="Current password" autoComplete="current-password" />
            <PasswordField form={form} name="new_password" label="New password" autoComplete="new-password" />
            <PasswordField form={form} name="again" label="New password again" autoComplete="new-password" />
          </div>
        </FormBox>
      </Card>
    </>
  );
}
