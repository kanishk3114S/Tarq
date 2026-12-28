import { Link } from 'react-router';
import { buttonClass } from '../components/ui/Button.jsx';
import { VoicesArt } from '../features/landing/VoicesArt.jsx';
import messages from '../messages/en.json';

const { notFound } = messages;

export function NotFoundPage() {
  return (
    <div className="page-x flex flex-col items-center py-12 text-center md:py-16">
      <div aria-hidden="true" className="relative mb-10 h-figure-sm w-full max-w-measure overflow-hidden">
        <VoicesArt />
      </div>
      <h1 className="display text-hero">{notFound.title}</h1>
      <p className="mt-4 text-18 text-muted">{notFound.text}</p>
      <ul className="mt-8 flex flex-wrap justify-center gap-3">
        <li>
          <Link to="/" data-follow="" className={buttonClass()}>
            {notFound.home}
          </Link>
        </li>
        <li>
          <Link to="/how-scoring-works" data-follow="" className={buttonClass({ variant: 'secondary' })}>
            {notFound.scoring}
          </Link>
        </li>
      </ul>
    </div>
  );
}
