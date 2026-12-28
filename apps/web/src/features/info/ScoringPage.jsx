import limits from '../../../../../config/limits.json';
import rubrics from '../../../../../config/rubrics.json';
import { scoreFor } from '../../components/scoring/levels.js';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/en.json';
import { InfoPage, InfoSection, InfoTable, List, Text } from './InfoPage.jsx';

const { scoringPage: copy, common } = messages;

/** The largest weight of any mode fills the bar, so the three modes can be compared by eye. */
const LARGEST = Math.max(...Object.values(rubrics.modes).flatMap((mode) => mode.map(({ weight }) => weight)));

/** Weights and the noise band come from the same config files that the scoring service loads, so this page cannot drift. */
function Weights() {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {Object.entries(rubrics.modes).map(([mode, criteria]) => (
        <Surface key={mode} className="self-start p-5">
          <table className="w-full text-left text-14">
            <caption className="display pb-2 text-left text-20">{copy.weights.modes[mode]}</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">{copy.weights.criterion}</th>
                <th scope="col">{copy.weights.weight}</th>
              </tr>
            </thead>
            <tbody>
              {criteria.map(({ key, name, weight }) => (
                <tr key={key} className="group border-t border-hairline">
                  <th scope="row" className="py-2 pr-4 font-normal">
                    {name}
                    <span aria-hidden="true" className="mt-2 block h-1 overflow-hidden rounded-full bg-hairline">
                      <span
                        className="bar motion-press block h-full rounded-full bg-line-strong group-hover:bg-text"
                        style={{ '--part': weight / LARGEST }}
                      />
                    </span>
                  </th>
                  <td className="tabular text-right">{weight}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong">
                <th scope="row" className="py-2 font-medium">
                  {copy.weights.total}
                </th>
                <td className="tabular text-right">{criteria.reduce((sum, { weight }) => sum + weight, 0)}</td>
              </tr>
            </tfoot>
          </table>
        </Surface>
      ))}
    </div>
  );
}

export default function ScoringPage() {
  return (
    <InfoPage title={copy.title} intro={copy.intro}>
      <nav aria-label={copy.contents} className="mt-8">
        <ul className="flex flex-wrap gap-2">
          {['steps', 'levels', 'skills', 'weights', 'caps', 'band', 'practice'].map((id) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="motion-press inline-flex min-h-touch items-center rounded-full bg-raised/70 px-4 text-14 text-muted shadow-rim hover:bg-raised hover:text-text"
              >
                {copy[id].title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <InfoSection id="steps" title={copy.steps.title}>
        <List ordered items={copy.steps.items} />
      </InfoSection>
      <InfoSection id="levels" title={copy.levels.title}>
        <Text>{copy.levels.text}</Text>
        <div className="mt-6">
          <InfoTable caption={copy.levels.title} columns={copy.levels.columns}>
            {[common.absent, ...common.levels].map((name, level) => (
              <tr key={name} className="border-b border-hairline last:border-0">
                <td className="tabular py-2">{level}</td>
                <th scope="row" className="py-2 pr-4 font-normal">
                  {name}
                </th>
                {['low', 'mid', 'high'].map((placement) => (
                  <td key={placement} className="tabular py-2">
                    {scoreFor(level, placement)}
                  </td>
                ))}
              </tr>
            ))}
          </InfoTable>
        </div>
      </InfoSection>
      <InfoSection id="skills" title={copy.skills.title}>
        <Text>{copy.skills.text}</Text>
        <dl className="mt-6">
          {copy.skills.items.map(({ key, name, anchors }) => (
            <div key={key} className="border-t border-hairline py-4">
              <dt className="font-medium">{name}</dt>
              <dd>
                <ul className="mt-2 grid gap-3 text-16 md:grid-cols-3 md:gap-6">
                  {anchors.map((anchor, index) => (
                    <li key={anchor}>
                      <span className="block text-14 text-muted">{copy.skills.columns[index + 1]}</span>
                      {anchor}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ))}
        </dl>
      </InfoSection>
      <InfoSection id="weights" title={copy.weights.title}>
        <Text>{copy.weights.text}</Text>
        <div className="mt-8">
          <Weights />
        </div>
      </InfoSection>
      <InfoSection id="caps" title={copy.caps.title}>
        <List items={copy.caps.items} />
      </InfoSection>
      <InfoSection id="short" title={copy.short.title}>
        <List items={copy.short.items} />
      </InfoSection>
      <InfoSection id="band" title={copy.band.title}>
        <Text>{fill(copy.band.text, { band: limits.scoring.noise_band_min_points })}</Text>
      </InfoSection>
      <InfoSection id="versions" title={copy.versions.title}>
        <Text>{copy.versions.text}</Text>
      </InfoSection>
      <InfoSection id="fair" title={copy.fair.title}>
        <Text>{copy.fair.text}</Text>
      </InfoSection>
      <InfoSection id="practice" title={copy.practice.title}>
        <Text>{copy.practice.text}</Text>
      </InfoSection>
    </InfoPage>
  );
}
