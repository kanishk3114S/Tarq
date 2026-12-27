import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { Input } from '../src/components/ui/Field.jsx';
import { ApiError } from '../src/lib/api.js';
import { errorText, fieldErrors, waitText } from '../src/lib/errors.js';
import { checks, useForm } from '../src/lib/form.js';
import messages from '../src/messages/app.en.json';

const { errors, form: copy } = messages;

function Form({ onSubmit }) {
  const form = useForm({
    initial: { name: '', email: '' },
    rules: { name: checks.text(60), email: checks.email },
    onSubmit,
  });
  return (
    <form {...form.form}>
      <Input label="Name" {...form.field('name')} />
      <Input label="Email" {...form.field('email')} />
      <p>{form.failureText}</p>
      <button type="submit">Send</button>
    </form>
  );
}
const field = (name) => screen.getByLabelText(name);
const send = () => userEvent.click(screen.getByRole('button', { name: 'Send' }));

describe('forms', () => {
  test('nothing is sent with a problem, the first one gets focus and goes away on typing', async () => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    await send();
    expect(onSubmit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(field('Name')).toHaveFocus());
    expect(field('Name')).toBeInvalid();
    await userEvent.type(field('Name'), 'A');
    expect(field('Name')).toBeValid();
  });
  test('an empty field is left alone until sending, a wrong one says so when you leave it', async () => {
    render(<Form onSubmit={vi.fn()} />);
    await userEvent.click(field('Name'));
    await userEvent.tab();
    expect(field('Name')).toBeValid();
    await userEvent.type(field('Email'), 'nope');
    await userEvent.tab();
    expect(screen.getByText(copy.emailInvalid)).toBeVisible();
  });
  test('problems the server finds land on their field, all others above the button', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError({
          code: 'VALIDATION_ERROR',
          message: 'server words',
          requestId: null,
          details: [{ field: 'email', issue: 'format' }],
        }),
      )
      .mockRejectedValueOnce(new ApiError({ code: 'RATE_LIMITED', message: 'x', requestId: null, retryAfter: 300 }));
    render(<Form onSubmit={onSubmit} />);
    await userEvent.type(field('Name'), 'Asha');
    await userEvent.type(field('Email'), 'asha@example.test');
    await send();
    expect(screen.getByText(errors.fields.format)).toBeVisible();
    await userEvent.type(field('Email'), 'x');
    await send();
    expect(screen.getByText(/5 minutes/)).toBeVisible();
    expect(screen.queryByText('server words')).toBeNull();
  });
});

describe('words for problems', () => {
  test('come from the code, never from the server', () => {
    expect(errorText({ code: 'NO_SUCH_CODE', message: '<b>server</b>' })).toBe(errors.fallback);
    expect(errorText(undefined)).toBe(errors.fallback);
    expect(fieldErrors({ details: [{ field: 'x', issue: 'unheard_of' }] })).toEqual({});
  });
  test('say how long to wait', () => {
    expect(waitText(0)).toMatch(/^1 /);
    expect(waitText(119)).toMatch(/^119 /);
    expect(waitText(121)).toMatch(/^3 /);
  });
  test.each([
    ['a@b.co', undefined],
    ['a@b', copy.emailInvalid],
    ['a b@c.de', copy.emailInvalid],
    ['', copy.required],
  ])('email %j', (value, expected) => expect(checks.email(value)).toBe(expected));
});
