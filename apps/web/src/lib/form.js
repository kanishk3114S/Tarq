import { useRef, useState } from 'react';
import messages from '../messages/app.en.json';
import { errorText, fieldErrors } from './errors.js';
import { fill } from './format.js';

const { form } = messages;
const EMAIL = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]+$/;

/** One check per kind of field. Each returns a message, or nothing when all is well. */
export const checks = {
  /** @param {number} max */
  text: (max) => (value) =>
    !value.trim() ? form.required : value.length > max ? fill(form.tooLong, { max }) : undefined,
  email: (value) => (!value ? form.required : EMAIL.test(value) ? undefined : form.emailInvalid),
  password: (value) =>
    value.length < 10
      ? fill(form.passwordShort, { count: value.length })
      : value.length > 128
        ? form.passwordLong
        : undefined,
  filled: (value) => (value ? undefined : form.required),
  code: (value) => (value.length === 6 ? undefined : form.codeShort),
  username: (value) => (/^[A-Za-z0-9_]{3,20}$/.test(value) ? undefined : form.usernameInvalid),
};

/**
 * Values, checks and sending of one form. A field is checked when somebody leaves it, and all of them on submit; then
 * the first one with a problem gets focus. A problem goes away as soon as its field changes.
 * @template {Record<string, any>} T
 * @param {{initial: T, rules: Partial<Record<keyof T, (value: any, values: T) => string | undefined>>,
 *   onSubmit: (values: T) => Promise<unknown>}} options
 */
export function useForm({ initial, rules, onSubmit }) {
  const [values, setValues] = useState(initial);
  const [problems, setProblems] = useState(/** @type {Record<string, string | undefined>} */ ({}));
  const [failure, setFailure] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  const element = useRef(/** @type {HTMLFormElement | null} */ (null));

  const focusProblem = () =>
    requestAnimationFrame(() => element.current?.querySelector('[aria-invalid="true"]')?.focus());
  const set = (name, value) => {
    setValues((all) => ({ ...all, [name]: value }));
    setProblems((all) => ({ ...all, [name]: undefined }));
  };
  const check = (name, value = values[name]) => rules[name]?.(value, values);

  async function submit(event) {
    event?.preventDefault();
    if (busy) return;
    const found = Object.fromEntries(Object.keys(rules).map((name) => [name, check(name)]));
    setProblems(found);
    setFailure(null);
    if (Object.values(found).some(Boolean)) {
      focusProblem();
      return;
    }
    setBusy(true);
    try {
      await onSubmit(values);
    } catch (error) {
      const known = Object.fromEntries(Object.entries(fieldErrors(error)).filter(([name]) => name in initial));
      setProblems(known);
      if (Object.keys(known).length) focusProblem();
      else setFailure(error);
    } finally {
      setBusy(false);
    }
  }
  return {
    values,
    set,
    busy,
    failure,
    problems,
    failureText: failure && errorText(failure),
    form: { ref: element, onSubmit: submit, noValidate: true },
    /** Mark one field from outside, for a problem with its own error code. @param {string} name @param {string} text */
    fail(name, text) {
      setProblems((all) => ({ ...all, [name]: text }));
      focusProblem();
    },
    /** Props for a text field. @param {keyof T & string} name */
    field: (name) => ({
      name,
      value: values[name],
      error: problems[name],
      onChange: (event) => set(name, event.target.value),
      onBlur: () => values[name] && setProblems((all) => ({ ...all, [name]: check(name) })),
    }),
  };
}
