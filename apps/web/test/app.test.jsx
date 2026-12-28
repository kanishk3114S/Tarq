import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, test } from 'vitest';
import { App } from '../src/app/App.jsx';
import messages from '../src/messages/en.json';

// The pages are separate files. Loading them here keeps that out of the time each test measures.
await Promise.all([
  import('../src/features/landing/LandingPage.jsx'),
  import('../src/features/info/ScoringPage.jsx'),
  import('../src/features/info/AboutPage.jsx'),
  import('../src/features/info/PrivacyPage.jsx'),
  import('../src/features/info/TermsPage.jsx'),
]);

const open = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

// The very first render and search are several times slower than any later one, so they happen here, for the same reason.
await act(async () => open('/'));
screen.queryAllByRole('heading');
cleanup();

test.each(['/', '/how-scoring-works', '/about', '/privacy', '/terms', '/nope'])(
  '%s has one main heading and no skipped levels',
  async (path) => {
    open(path);
    expect(await screen.findAllByRole('heading', { level: 1 })).toHaveLength(1);
    const levels = screen.getAllByRole('heading').map((heading) => Number(heading.tagName[1]));
    levels.reduce((previous, level) => {
      expect(level - previous).toBeLessThanOrEqual(1);
      return level;
    }, 0);
  },
);

test('"Start debating" is a link to a new account, and nothing on the landing page asks who you are', async () => {
  open('/');
  const [start] = await screen.findAllByRole('link', { name: messages.common.start });
  expect(start).toHaveAttribute('href', '/register');
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('everything made up on the landing page is labelled as an example', async () => {
  open('/');
  await screen.findByRole('heading', { level: 1 });
  expect(screen.getAllByText(messages.common.example).length).toBeGreaterThanOrEqual(2);
});

test('the sample report switches language and marks it for screen readers', async () => {
  open('/');
  const choice = await screen.findByRole('group', { name: messages.landing.sample.language });
  await userEvent.click(within(choice).getByRole('radio', { name: 'Hinglish' }));
  const line = messages.landing.sample.content.hinglish.segments[0].text;
  // The line stands in the transcript and again in the note about it, both marked.
  expect(screen.getAllByText(line)[0].closest('[lang]')).toHaveAttribute(
    'lang',
    messages.landing.sample.content.hinglish.lang,
  );
});

test('moving to another page updates the title and moves focus to it', async () => {
  open('/');
  await userEvent.click((await screen.findAllByRole('link', { name: 'About' }))[0]);
  await screen.findByRole('heading', { level: 1, name: messages.aboutPage.title });
  expect(document.title).toBe(messages.meta['/about'].title);
  expect(screen.getByRole('main')).toHaveFocus();
});
