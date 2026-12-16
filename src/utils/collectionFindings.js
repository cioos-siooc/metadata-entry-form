// Collection links that still need a reviewer's decision before a record can be published.
// A link is decided once its finding is Rejected (kept) or Applied and the link is gone
// (removed and saved). A Collection link with no finding was added after the last review.

// RTDB hands arrays back as objects keyed by index
const asList = (value) => {
  if (Array.isArray(value)) return value;
  return value && typeof value === "object" ? Object.values(value) : [];
};

const clean = (code) => String(code || "").trim();

export function collectionLinksToDecide(record) {
  const linked = new Set(
    asList(record?.associated_resources)
      .filter((r) => r && r.initiative_type === "collection" && clean(r.code))
      .map((r) => clean(r.code)),
  );
  const statuses = record?.qa?.statuses || {};
  const reviewed = new Set();
  let undecided = 0;

  asList(record?.qa?.findings)
    .filter((f) => f && f.agent === "collection")
    .forEach((f) => {
      const codes = asList(f.remove?.values).map(clean).filter(Boolean);
      codes.forEach((c) => reviewed.add(c));
      const stillLinked = codes.some((c) => linked.has(c));
      const status = statuses[f.id]?.status;
      // Applied but not saved leaves the link in place: still undecided
      if (stillLinked && status !== "rejected") undecided += 1;
    });

  const unreviewed = [...linked].filter((c) => !reviewed.has(c)).length;
  return { undecided, unreviewed };
}

// The message shown instead of publishing; empty when nothing blocks it
export function collectionPublishBlock({ undecided, unreviewed }, language) {
  if (!undecided && !unreviewed) return "";
  const fr = language === "fr";
  const parts = [];
  if (undecided) {
    parts.push(
      fr
        ? `${undecided} ${undecided > 1 ? "liens vers une collection doivent être tranchés" : "lien vers une collection doit être tranché"}`
        : `${undecided} Collection ${undecided > 1 ? "links need" : "link needs"} a decision`,
    );
  }
  if (unreviewed) {
    parts.push(
      fr
        ? `${unreviewed} ${unreviewed > 1 ? "liens vers une collection n'ont pas été révisés" : "lien vers une collection n'a pas été révisé"}`
        : `${unreviewed} Collection ${unreviewed > 1 ? "links haven't" : "link hasn't"} been reviewed`,
    );
  }
  const what = parts.join(fr ? ", et " : ", and ");
  if (fr) {
    const next = unreviewed
      ? "Lancez la révision, puis décidez de chaque lien vers une collection."
      : "Décidez de chaque lien vers une collection dans la révision.";
    return `Publication impossible pour l'instant : ${what}. ${next}`;
  }
  const next = unreviewed
    ? "Run the review, then decide each Collection link."
    : "Decide each Collection link in the review.";
  return `Can't publish yet: ${what}. ${next}`;
}
