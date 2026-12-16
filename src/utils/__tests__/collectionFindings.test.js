import { describe, it, expect } from "vitest";
import {
  collectionLinksToDecide,
  collectionPublishBlock,
} from "../collectionFindings";

const OPEN = "https://doi.org/10.5072/open";
const CLOSED = "https://doi.org/10.5072/closed";

const link = (code, collection = true) => ({
  code,
  initiative_type: collection ? "collection" : "",
});

const finding = (id, ...values) => ({
  id,
  agent: "collection",
  issueType: "collection_link",
  remove: { values },
});

const record = ({ links = [], findings = [], statuses = {} } = {}) => ({
  associated_resources: links,
  qa: { findings, statuses },
});

describe("collectionLinksToDecide", () => {
  it("finds nothing on a record without Collection links", () => {
    expect(collectionLinksToDecide(record())).toEqual({
      undecided: 0,
      unreviewed: 0,
    });
    expect(collectionLinksToDecide({})).toEqual({
      undecided: 0,
      unreviewed: 0,
    });
  });

  it("counts findings with no decision, or only deferred", () => {
    const r = record({
      links: [link(OPEN), link(CLOSED)],
      findings: [finding("a", OPEN), finding("b", CLOSED)],
      statuses: { b: { status: "deferred" } },
    });
    expect(collectionLinksToDecide(r).undecided).toBe(2);
  });

  it("doesn't count rejected (kept) links", () => {
    const r = record({
      links: [link(OPEN)],
      findings: [finding("a", OPEN)],
      statuses: { a: { status: "rejected" } },
    });
    expect(collectionLinksToDecide(r).undecided).toBe(0);
  });

  it("counts an applied finding whose link is still on the record (not saved)", () => {
    const r = record({
      links: [link(CLOSED)],
      findings: [finding("a", CLOSED)],
      statuses: { a: { status: "applied" } },
    });
    expect(collectionLinksToDecide(r).undecided).toBe(1);
  });

  it("doesn't count a finding whose link is already gone", () => {
    const r = record({
      links: [],
      findings: [finding("a", CLOSED)],
      statuses: { a: { status: "applied" } },
    });
    expect(collectionLinksToDecide(r).undecided).toBe(0);
    const removedByHand = record({ findings: [finding("a", CLOSED)] });
    expect(collectionLinksToDecide(removedByHand).undecided).toBe(0);
  });

  it("counts Collection links added after the review as unreviewed", () => {
    const r = record({
      links: [
        link(OPEN),
        link(CLOSED),
        link("https://doi.org/10.5072/paper", false),
      ],
      findings: [finding("a", OPEN)],
      statuses: { a: { status: "rejected" } },
    });
    expect(collectionLinksToDecide(r)).toEqual({ undecided: 0, unreviewed: 1 });
  });

  it("counts every link of a never-reviewed record as unreviewed", () => {
    const r = { associated_resources: [link(OPEN), link(CLOSED)] };
    expect(collectionLinksToDecide(r)).toEqual({ undecided: 0, unreviewed: 2 });
  });

  it("ignores other findings and reads RTDB objects keyed by index", () => {
    const r = {
      associated_resources: { 0: link(` ${OPEN} `) },
      qa: {
        findings: {
          0: { id: "x", agent: "completeness" },
          1: { ...finding("a"), remove: { values: { 0: OPEN } } },
        },
      },
    };
    expect(collectionLinksToDecide(r)).toEqual({ undecided: 1, unreviewed: 0 });
  });
});

describe("collectionPublishBlock", () => {
  it("is empty when nothing needs a decision", () => {
    expect(collectionPublishBlock({ undecided: 0, unreviewed: 0 }, "en")).toBe(
      "",
    );
  });

  it("names both counts, in either language", () => {
    expect(collectionPublishBlock({ undecided: 2, unreviewed: 1 }, "en")).toBe(
      "Can't publish yet: 2 Collection links need a decision, and 1 Collection link hasn't been reviewed. Run the review, then decide each Collection link.",
    );
    expect(collectionPublishBlock({ undecided: 1, unreviewed: 0 }, "fr")).toBe(
      "Publication impossible pour l'instant : 1 lien vers une collection doit être tranché. Décidez de chaque lien vers une collection dans la révision.",
    );
  });
});
