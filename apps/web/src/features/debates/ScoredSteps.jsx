import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const { home } = messages;

/** How far it is to the first real numbers, as steps that are done or not. */
export function ScoredSteps({ count, needed }) {
  const label = fill(home.skills.progress, { count: Math.min(count, needed), needed });
  return (
    <div className="mt-4">
      <div aria-hidden="true" className="flex gap-2">
        {Array.from({ length: needed }, (_, index) => (
          <span key={index} className={`h-1 grow rounded-full ${index < count ? 'bg-text' : 'bg-raised'}`} />
        ))}
      </div>
      <p className="mt-2 text-14">{label}</p>
    </div>
  );
}
