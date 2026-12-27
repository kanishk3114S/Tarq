import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { MicButton } from '../src/components/debate/voice.jsx';
import { ScoreDial } from '../src/components/scoring/ScoreDial.jsx';
import { Button } from '../src/components/ui/Button.jsx';
import { SegmentedControl, Switch } from '../src/components/ui/choices.jsx';
import { ErrorState, SideBadge } from '../src/components/ui/display.jsx';
import { Input, OtpInput, Textarea } from '../src/components/ui/Field.jsx';
import { ConfirmDestructive, Dialog, Tabs } from '../src/components/ui/overlays.jsx';
import messages from '../src/messages/en.json';

test('a loading button keeps focus but does nothing', async () => {
  const onClick = vi.fn();
  render(
    <Button loading loadingLabel="Saving" onClick={onClick}>
      Save
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Saving' });
  button.focus();
  await userEvent.click(button);
  await userEvent.keyboard('{Enter}');
  expect(onClick).not.toHaveBeenCalled();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-busy', 'true');
});

test('an input is tied to its label, help and error', () => {
  render(<Input label="Topic" helper="15 to 200 characters" error="Too short" />);
  const input = screen.getByLabelText('Topic');
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription('Too short 15 to 200 characters');
});

describe('OtpInput', () => {
  const Harness = () => {
    const [value, setValue] = useState('');
    return <OtpInput label="Code" value={value} onChange={setValue} />;
  };
  test('takes a pasted code with spaces', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByLabelText('Code'));
    await userEvent.paste('482 913');
    expect(screen.getByLabelText('Code')).toHaveValue('482913');
  });
  test('ignores letters and a seventh digit, and can be corrected', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText('Code'), '1a2b3c4567');
    expect(screen.getByLabelText('Code')).toHaveValue('123456');
    await userEvent.keyboard('{Backspace}');
    expect(screen.getByLabelText('Code')).toHaveValue('12345');
  });
});

test('long text is counted and never cut', async () => {
  render(<Textarea label="Answer" maxLength={5} overLimit="Cut it to 5 characters" />);
  await userEvent.type(screen.getByLabelText('Answer'), 'too long');
  expect(screen.getByLabelText('Answer')).toHaveValue('too long');
  expect(screen.getByText('Cut it to 5 characters')).toBeVisible();
  expect(screen.getByText('8 / 5')).toBeVisible();
});

test('a segmented control works with arrow keys', async () => {
  const Harness = () => {
    const [value, setValue] = useState('for');
    return (
      <SegmentedControl
        label="Position"
        value={value}
        onChange={setValue}
        options={[
          { value: 'for', label: 'For' },
          { value: 'against', label: 'Against' },
        ]}
      />
    );
  };
  render(<Harness />);
  await userEvent.tab();
  expect(screen.getByRole('radio', { name: 'For' })).toHaveFocus();
  await userEvent.keyboard('{ArrowRight}');
  expect(screen.getByRole('radio', { name: 'Against' })).toBeChecked();
});

test('a switch says its state', async () => {
  const onChange = vi.fn();
  render(<Switch label="Keep my audio" checked={false} onChange={onChange} />);
  await userEvent.click(screen.getByRole('switch', { name: 'Keep my audio' }));
  expect(onChange).toHaveBeenCalledWith(true);
});

describe('dialogs', () => {
  test('hold focus, close with Escape and give focus back', async () => {
    const Harness = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button onClick={() => setOpen(true)}>Open</Button>
          <Dialog
            open={open}
            onOpenChange={setOpen}
            title="Leave?"
            description="Your answer is saved."
            closeLabel="Close"
          >
            <Button onClick={() => setOpen(false)}>Stay</Button>
          </Dialog>
        </>
      );
    };
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Leave?' });
    expect(dialog).toHaveAccessibleDescription('Your answer is saved.');
    for (let press = 0; press < 4; press += 1) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement);
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus());
  });
  test('a destructive question starts on the safe answer', () => {
    render(
      <ConfirmDestructive
        open
        onOpenChange={() => {}}
        title="Delete?"
        description="For good."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        onConfirm={() => {}}
      />,
    );
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep it' })).toHaveFocus();
  });
});

test('tabs move with arrow keys and skip disabled ones', async () => {
  render(
    <Tabs
      label="Report"
      tabs={[
        { value: 'a', label: 'One', content: 'first' },
        { value: 'b', label: 'Two', content: '', disabled: true },
        { value: 'c', label: 'Three', content: 'third' },
      ]}
    />,
  );
  await userEvent.tab();
  await userEvent.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { name: 'Three' })).toHaveFocus();
  expect(screen.getByRole('tabpanel')).toHaveTextContent('third');
});

test('an error offers a retry and the id to quote', async () => {
  const onRetry = vi.fn();
  render(
    <ErrorState
      title="Failed"
      text="Your debate is safe."
      onRetry={onRetry}
      retryLabel="Try again"
      requestId="req_1"
      requestIdLabel="Request id"
    />,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalled();
  expect(screen.getByText(/req_1/)).toBeVisible();
});

test('sides are never shown by colour alone', () => {
  const { container } = render(<SideBadge side="against" label="Against" />);
  expect(container).toHaveTextContent('Against');
  expect(container.querySelector('svg')).toBeInTheDocument();
});

test('the score is announced as one sentence, not as a drawing', () => {
  const { sample } = messages.landing;
  const { container } = render(
    <ScoreDial
      score={43}
      levelNames={messages.common.levels}
      messages={{ outOf: sample.outOf, label: sample.scoreLabel }}
    />,
  );
  expect(container).toHaveTextContent('43');
  expect(container).toHaveTextContent('Adequate');
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

test.each(['ready', 'requesting', 'recording', 'paused', 'processing', 'unavailable'])(
  'the microphone button has a name when %s',
  (state) => {
    render(<MicButton state={state} label={`Label ${state}`} onClick={() => {}} />);
    expect(screen.getByRole('button', { name: `Label ${state}` })).toBeInTheDocument();
  },
);
