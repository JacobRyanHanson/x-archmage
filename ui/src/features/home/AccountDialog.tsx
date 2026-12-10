import { useState } from 'react';
import { bridgeApi, session, errorMessage } from '@/bridge/client';
import { Button, Dialog, ErrorLine, Field, Input } from '@/components/ui/primitives';
import { gamePrefs } from '@/state/session';
import { MAX_USERNAME, type ServerEntry } from '@/state/prefs';

/**
 * Register / reset password against servers with authentication enabled
 * (RegisterUserDialog / ResetPasswordDialog: sendAuthRegister, sendAuthSendTokenToEmail, sendAuthResetPassword).
 */
export function AccountDialog({
  mode,
  server,
  username: initialUsername,
  onClose,
}: {
  mode: 'register' | 'reset';
  server: ServerEntry;
  username: string;
  onClose: () => void;
}) {
  const [username, setUsername] = useState(initialUsername);
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [tokenSent, setTokenSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const connection = async (extra: Record<string, unknown>) => ({
    ...(await bridgeApi<Record<string, unknown>>(
      'newConnection',
      server.host,
      server.port,
      username,
      password,
      '',
      await gamePrefs(),
    )),
    ...extra,
  });

  const run = async (action: () => Promise<boolean>, success: string) => {
    setBusy(true);
    setStatus(null);
    try {
      const ok = await action();
      const error = ok ? null : await session<string | null>('getLastError');
      setStatus(
        ok
          ? { tone: 'ok', text: success }
          : { tone: 'error', text: error || 'The server rejected the request.' },
      );
      return ok;
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const register = () =>
    run(
      async () => session<boolean>('sendAuthRegister', await connection({ email })),
      'Registered. The server emails your password; use it to sign in.',
    );
  const sendToken = async () => {
    const ok = await run(
      async () => session<boolean>('sendAuthSendTokenToEmail', await connection({ email })),
      'A reset token was sent to your email.',
    );
    if (ok) setTokenSent(true);
  };
  const reset = () =>
    run(
      async () => session<boolean>('sendAuthResetPassword', await connection({ email, authToken: token })),
      'Password changed. You can sign in now.',
    );

  return (
    <Dialog
      open
      onOpenChange={(open) => (!open ? onClose() : undefined)}
      title={mode === 'register' ? 'Create an account' : 'Reset password'}
      description={`On ${server.name || server.host}. Only servers with accounts enabled need this.`}
      width="sm"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {mode === 'register' ? (
            <Button
              variant="primary"
              loading={busy}
              disabled={!username || !email}
              disabledReason={!username ? 'Enter a username first' : 'Enter your email first'}
              onClick={register}
            >
              Register
            </Button>
          ) : tokenSent ? (
            <Button
              variant="primary"
              loading={busy}
              disabled={!token || !password}
              disabledReason={!token ? 'Enter the token from the email first' : 'Enter a new password first'}
              onClick={reset}
            >
              Set new password
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={busy}
              disabled={!email}
              disabledReason="Enter your email first"
              onClick={sendToken}
            >
              Email me a token
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {mode === 'register' ? (
          <Field label="Username">
            <Input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={MAX_USERNAME} />
          </Field>
        ) : null}
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </Field>
        {mode === 'reset' && tokenSent ? (
          <>
            <Field label="Token from the email">
              <Input value={token} onChange={(e) => setToken(e.target.value)} />
            </Field>
            <Field label="New password">
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </>
        ) : null}
        <ErrorLine error={status?.text} tone={status?.tone === 'ok' ? 'success' : 'danger'} />
      </div>
    </Dialog>
  );
}
