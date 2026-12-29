import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { OtpInput } from '../../components/ui/Field.jsx';
import { errorText } from '../../lib/errors.js';
import { checks, useForm } from '../../lib/form.js';
import admin from '../../messages/admin.en.json';
import { FormError, ResendCode } from '../account/fields.jsx';
import { Loaded } from '../settings/parts.jsx';
import { areasFor } from './areas.js';

const { stepUp: copy } = admin;

function Code({ wait, send }) {
  const { session } = useSession();
  const queries = useQueryClient();
  const { values, set, problems, busy, failure, failureText, fail, form } = useForm({
    initial: { code: '' },
    rules: { code: checks.code },
    async onSubmit(body) {
      try {
        const { data } = await session.request('/admin/step-up', { method: 'POST', body });
        queries.setQueryData(['admin', 'access'], data);
        await queries.invalidateQueries({ queryKey: ['admin'] });
      } catch (error) {
        if (!['OTP_INVALID', 'OTP_EXPIRED'].includes(error.code)) throw error;
        set('code', '');
        fail('code', errorText(error));
      }
    },
  });
  return (
    <form {...form} className="enter-next flex flex-col gap-5">
      <OtpInput
        focusFirst
        label={copy.label}
        value={values.code}
        error={problems.code}
        refused={failure}
        onChange={(code) => set('code', code)}
      />
      <FormError>{failure && failureText}</FormError>
      <Button type="submit" loading={busy} loadingLabel={copy.checking}>
        {copy.action}
      </Button>
      <ResendCode wait={wait} send={send} />
    </form>
  );
}

function StepUp() {
  const { session } = useSession();
  const [wait, setWait] = useState(/** @type {number | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const send = async () => (await session.request('/admin/step-up', { method: 'POST', body: {} })).data;
  const first = async () => {
    setBusy(true);
    setFailure('');
    try {
      setWait((await send()).resend_after_seconds);
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page-x flex justify-center py-8 md:py-16">
      <div className="glass rim flex w-full max-w-narrow flex-col items-stretch gap-6 rounded-panel p-6 shadow-float sm:p-8">
        <div>
          <h1 className="display text-title">{copy.title}</h1>
          <p className="mt-3 max-w-measure text-16 text-muted">{copy.text}</p>
        </div>
        {wait === null ? (
          <>
            <FormError>{failure}</FormError>
            <Button onClick={first} loading={busy} loadingLabel={copy.sending}>
              {copy.send}
            </Button>
          </>
        ) : (
          <Code wait={wait} send={send} />
        )}
      </div>
    </div>
  );
}

/**
 * PRD 26: the editor opens for some hours after a code. The server decides about every request; this only shows the
 * right screen. For people without the role there is nothing here.
 */
export function AdminGate({ area = 'topics', children }) {
  const { user } = useSession();
  const editor = areasFor(user.role).includes(area);
  const access = useRead(['admin', 'access'], '/admin/access', { enabled: editor });
  if (!editor || access.error?.code === 'NOT_FOUND') return <Navigate to="/app" replace />;
  if (access.error?.code === 'STEP_UP_REQUIRED') return <StepUp />;
  if (access.data) return children(access.data);
  return (
    <div className="page-x py-8">
      <Loaded query={access}>{children}</Loaded>
    </div>
  );
}
