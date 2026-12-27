const DAY_MS = 24 * 60 * 60 * 1000;

/** ONB-02: one debate that fits the answers. @param {any} user */
export function recommend({ goals, debate_language: language, settings }) {
  const base = { difficulty: settings.debate.difficulty, language };
  if (goals.includes('interviews') || goals.includes('communication'))
    return { mode: 'solo', minutes: 2, rounds: null, ...base };
  if (goals.includes('group_discussions')) return { mode: 'group', minutes: null, rounds: 3, ...base };
  return { mode: 'duo', minutes: null, rounds: 3, ...base };
}

/** What the person themself sees. Built field by field, so a new private field cannot slip out. @param {any} user @param {number} changeDays */
export function presentUser(user, changeDays) {
  const next = user.username_changed_at ? new Date(user.username_changed_at.getTime() + changeDays * DAY_MS) : null;
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    display_name: user.display_name,
    username: user.username,
    username_changeable_at: next && next > new Date() ? next.toISOString() : null,
    has_avatar: Boolean(user.avatar_key),
    bio: user.bio,
    country: user.country,
    timezone: user.timezone,
    debate_language: user.debate_language,
    experience_level: user.experience_level,
    goals: user.goals,
    role: user.role,
    status: user.status,
    onboarding: { status: user.onboarding.status, step: user.onboarding.step, recommendation: recommend(user) },
    joined_at: user.created_at.toISOString(),
  };
}
