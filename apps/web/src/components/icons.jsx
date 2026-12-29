/** A small set drawn for TARQ on a 24 unit grid. Icons are decoration: the text or label beside them carries the meaning. */
const make = (children, { filled = false } = {}) =>
  function Icon({ className = 'size-6' }) {
    return (
      <svg
        viewBox="0 0 24 24"
        className={className}
        aria-hidden="true"
        focusable="false"
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
    );
  };

/** For points up, Against points down (D-18). */
export const ForMark = make(<path d="M12 4 22 20H2Z" />, { filled: true });
export const AgainstMark = make(<path d="M12 20 2 4h20Z" />, { filled: true });
export const ExploreMark = make(<path d="M12 3 21 12 12 21 3 12Z" />);

export const MicIcon = make(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);
export const MicOffIcon = make(
  <>
    <path d="M9 9v2a3 3 0 0 0 4.5 2.6M15 10V6a3 3 0 0 0-5.8-1M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.8M12 18v3M4 4l16 16" />
  </>,
);
export const StopIcon = make(<rect x="6" y="6" width="12" height="12" rx="1.5" />, { filled: true });
export const PlayIcon = make(<path d="M8 5v14l11-7Z" />, { filled: true });
export const PauseIcon = make(<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />, { filled: true });
export const CloseIcon = make(<path d="M6 6l12 12M18 6 6 18" />);
export const PlusIcon = make(<path d="M12 5v14M5 12h14" />);
export const CheckIcon = make(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const ChevronDownIcon = make(<path d="m6 9 6 6 6-6" />);
export const AlertIcon = make(<path d="M12 4 21.5 20h-19ZM12 10v4M12 17h.01" />);
export const InfoIcon = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </>,
);
export const RetryIcon = make(<path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6" />);
export const SpinnerIcon = make(<path d="M12 3a9 9 0 1 0 9 9" />);
export const ArrowUpRightIcon = make(<path d="M7 17 17 7M8.5 7H17v8.5" />);
export const TranscriptIcon = make(<path d="M4 6h16M4 11h16M4 16h9" />);
export const LevelsIcon = make(<path d="M5 19v-4M10 19v-8M15 19V8M20 19V4" />);
export const QuoteIcon = make(<path d="M9.5 7C6.5 8 5 10 5 13v4h5v-5H7M19.5 7c-3 1-4.5 3-4.5 6v4h5v-5h-3" />);
export const SumIcon = make(<path d="M18 7V4H6l7 8-7 8h12v-3" />);
export const ReportIcon = make(<path d="M6 3h8l4 4v14H6zM9.5 12h5M9.5 16h5" />);
export const ArrowRightIcon = make(<path d="M5 12h14M13 6l6 6-6 6" />);
export const SettingsIcon = make(<path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4" />);

/** The product mark: the two sides, touching along one line. */
export function TarqMark({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d="M1 21 8.5 3 16 21Z" className="fill-for" />
      <path d="M10.2 3H23L15.7 20.5Z" className="fill-against" transform="translate(0 0)" />
    </svg>
  );
}
export const DebateIcon = make(<path d="M4 5h10v8H9l-3 3v-3H4ZM17 9h3v8h-2v3l-3-3h-5" />);
export const TrashIcon = make(<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5" />);
export const HomeIcon = make(<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4Z" />);
export const HistoryIcon = make(<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5M12 8v4.5l3 2" />);
export const ProgressIcon = make(<path d="M4 19h16M5 15l4.5-5 4 3L20 6" />);
export const PersonIcon = make(
  <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c1-3.8 4-5.5 7.5-5.5s6.5 1.7 7.5 5.5" />,
);
export const TopicsIcon = make(<path d="M5 5h14v11H11l-4 4v-4H5ZM9 9h6M9 12h4" />);
export const BellIcon = make(<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15ZM10 20.5h4" />);
export const HandIcon = make(
  <path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7.5c0 4-2.2 7-6 7-2.9 0-4.4-1.5-5.7-3.9l-1.6-3a1.5 1.5 0 0 1 2.5-1.6L8 14.5" />,
);
