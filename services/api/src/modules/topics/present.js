/** @param {any} topic What anyone may see. Who reviewed it is nobody's business. */
export const presentTopic = (topic) => ({
  id: topic._id,
  slug: topic.slug,
  titles: topic.titles,
  background: topic.background,
  starters: topic.starters,
  category: topic.category,
  difficulty: topic.difficulty,
  sensitivity: topic.sensitivity,
  evidence_pack: topic.evidence_pack.map(({ checked_at: checkedAt, ...fact }) => ({
    ...fact,
    checked_at: checkedAt.toISOString(),
  })),
  needs_native_review: topic.needs_native_review,
});

/** @param {any} topic */
export const presentAdminTopic = (topic) => ({
  ...presentTopic(topic),
  status: topic.status,
  version: topic.version,
  reviewed: topic.reviewed_by !== null,
  reviewed_at: topic.reviewed_at?.toISOString() ?? null,
  source: topic.source,
  updated_at: topic.updated_at.toISOString(),
});
