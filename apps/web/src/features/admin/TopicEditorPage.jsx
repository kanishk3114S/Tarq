import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { SegmentedControl, Switch } from '../../components/ui/choices.jsx';
import { Input, Select, Textarea } from '../../components/ui/Field.jsx';
import { ConfirmDestructive, Dialog } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import { useForm } from '../../lib/form.js';
import copy from '../../messages/admin.en.json';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { FormError } from '../account/fields.jsx';
import { Group, Loaded } from '../settings/parts.jsx';
import { AdminGate } from './StepUp.jsx';
import { LANGUAGES, rules, toBody, toValues } from './topic-form.js';
import { StatusBadge } from './TopicsPage.jsx';

const { categories, onboarding, common } = messages;
const { fields, sources } = copy;
const MAX_FACTS = 6;
const options = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
/** The same steps the server allows. */
const NEXT = { draft: ['active', 'retired'], active: ['draft', 'retired'], retired: ['draft'] };

function Facts({ facts, error, onChange }) {
  const change = (index, name, value) =>
    onChange(
      facts.map((fact, at) => (at === index ? { ...fact, [name]: value, checked_at: new Date().toISOString() } : fact)),
    );
  return (
    <Group title={sources.title} text={sources.text}>
      {facts.map((fact, index) => (
        <fieldset key={index} className="well flex flex-col gap-4 p-4 sm:p-5">
          <legend className="float-left text-14 font-medium">{fill(sources.legend, { number: index + 1 })}</legend>
          {[
            ['fact', 300],
            ['source', 200],
            ['publisher', 120],
            ['url', 500],
          ].map(([name, max]) => (
            <Input
              key={name}
              label={sources[name]}
              value={fact[name]}
              maxLength={max}
              inputMode={name === 'url' ? 'url' : undefined}
              onChange={(event) => change(index, name, event.target.value)}
            />
          ))}
          <div>
            <Button variant="ghost" className="-ml-5" onClick={() => onChange(facts.filter((_, at) => at !== index))}>
              {fill(sources.remove, { number: index + 1 })}
            </Button>
          </div>
        </fieldset>
      ))}
      <FormError>{error}</FormError>
      {facts.length < MAX_FACTS && (
        <div>
          <Button
            variant="secondary"
            onClick={() =>
              onChange([
                ...facts,
                { fact: '', source: '', publisher: '', url: '', checked_at: new Date().toISOString() },
              ])
            }
          >
            {sources.add}
          </Button>
        </div>
      )}
    </Group>
  );
}

/** Publish, take back or retire. Publishing says what the person vouches for (TOPIC-05). */
function Moves({ topic, onMoved }) {
  const { session } = useSession();
  const toast = useToast();
  const [asking, setAsking] = useState(/** @type {'active' | 'retired' | null} */ (null));
  const [busy, setBusy] = useState('');
  const move = async (status) => {
    setBusy(status);
    try {
      const body = { status, version: topic.version };
      const { data } = await session.request(`/admin/topics/${topic.id}/status`, { method: 'POST', body });
      toast({ tone: 'good', title: fill(copy.moved, { status: copy.status[status] }) });
      await onMoved(data);
    } catch (error) {
      toast({ tone: 'bad', title: errorText(error) });
    }
    setBusy('');
    setAsking(null);
  };
  return (
    <div className="flex flex-wrap gap-2">
      {NEXT[topic.status].map((status) => (
        <Button
          key={status}
          variant="secondary"
          loading={busy === status && !asking}
          loadingLabel={copy.moving}
          onClick={() => (status === 'draft' ? move(status) : setAsking(status))}
        >
          {copy.moves[status]}
        </Button>
      ))}
      <Dialog
        open={asking === 'active'}
        onOpenChange={() => setAsking(null)}
        title={copy.publish.title}
        description={copy.publish.text}
        closeLabel={publicMessages.common.close}
      >
        <div className="mt-6">
          <Button loading={busy === 'active'} loadingLabel={copy.moving} onClick={() => move('active')}>
            {copy.publish.action}
          </Button>
        </div>
      </Dialog>
      <ConfirmDestructive
        open={asking === 'retired'}
        onOpenChange={() => setAsking(null)}
        title={copy.retire.title}
        description={copy.retire.text}
        confirmLabel={copy.retire.action}
        cancelLabel={common.cancel}
        loading={busy === 'retired'}
        loadingLabel={copy.moving}
        onConfirm={(event) => {
          event.preventDefault();
          void move('retired');
        }}
      />
    </div>
  );
}

function Editor({ topic }) {
  const { session } = useSession();
  const queries = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const store = (data) => {
    queries.setQueryData(['admin', 'topics', data.id], data);
    return queries.invalidateQueries({ queryKey: ['admin', 'topics'] });
  };
  const { values, set, field, problems, busy, failure, failureText, form } = useForm({
    initial: toValues(topic),
    rules,
    async onSubmit(current) {
      const body = toBody(current);
      const { data } = topic
        ? await session.request(`/admin/topics/${topic.id}`, {
            method: 'PUT',
            body: { ...body, version: topic.version },
          })
        : await session.request('/admin/topics', { method: 'POST', body });
      toast({ tone: 'good', title: copy.saved });
      await store(data);
      if (!topic) navigate(`/admin/topics/${data.id}`, { replace: true });
    },
  });
  const area = (name, label, max, language) => (
    <Textarea
      {...field(name)}
      label={label}
      lang={language}
      rows={3}
      maxLength={max}
      overLimit={fill(fields.long, { max })}
    />
  );
  return (
    <div className="page-x pb-12 pt-4">
      <Link to="/admin/topics" className="link inline-flex min-h-touch items-center text-14">
        {copy.back}
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="display text-title">{topic ? copy.editTitle : copy.new}</h1>
          {topic && <StatusBadge status={topic.status} />}
        </div>
        {topic && <Moves topic={topic} onMoved={store} />}
      </div>
      <form {...form} className="mt-8 flex max-w-measure flex-col gap-5">
        {LANGUAGES.map((language) => (
          <Group key={language} title={copy.languages[language]} text={language === 'en' ? undefined : copy.optional}>
            <Input {...field(`titles.${language}`)} label={fields.title} lang={language} maxLength={200} />
            {area(`background.${language}`, fields.background, 500, language)}
            {area(`starters.${language}.for`, fields.for, 300, language)}
            {area(`starters.${language}.against`, fields.against, 300, language)}
          </Group>
        ))}
        <Group title={copy.settings}>
          <Input {...field('slug')} label={fields.slug} helper={fields.slugHelp} maxLength={100} spellCheck={false} />
          <Select {...field('category')} label={fields.category} options={options(categories)} />
          <SegmentedControl
            label={fields.difficulty}
            options={options(onboarding.difficulties)}
            value={values.difficulty}
            onChange={(value) => set('difficulty', value)}
          />
          <SegmentedControl
            label={fields.sensitivity}
            options={options(copy.sensitivities)}
            value={values.sensitivity}
            onChange={(value) => set('sensitivity', value)}
          />
          <Switch
            label={fields.needsNative}
            description={fields.needsNativeText}
            checked={values.needs_native_review}
            onChange={(value) => set('needs_native_review', value)}
          />
        </Group>
        <Facts
          facts={values.evidence_pack}
          error={problems.evidence_pack}
          onChange={(facts) => set('evidence_pack', facts)}
        />
        <div className="flex flex-col items-start gap-4 pt-2">
          {topic?.status === 'active' && <p className="max-w-measure text-14 text-muted">{copy.returns}</p>}
          <FormError>{failure && failureText}</FormError>
          <Button type="submit" loading={busy} loadingLabel={copy.saving}>
            {copy.save}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Existing({ id }) {
  const query = useRead(['admin', 'topics', id], `/admin/topics/${encodeURIComponent(id)}`, {
    // Somebody is typing here. Nothing may change under their hands.
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (query.data) return <Editor key={id} topic={query.data} />;
  return (
    <div className="page-x py-8">
      <Loaded query={query}>{() => null}</Loaded>
    </div>
  );
}

export default function TopicEditorPage() {
  const { id = 'new' } = useParams();
  return <AdminGate>{() => (id === 'new' ? <Editor topic={null} /> : <Existing id={id} />)}</AdminGate>;
}
