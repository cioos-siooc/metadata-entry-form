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
  // A finding's link needs a decision until it is kept (rejected) or gone from the record
  it.each([
    ["no decision", undefined, [link(CLOSED)], 1],
    ["deferred", "deferred", [link(CLOSED)], 1],
    ["rejected (kept)", "rejected", [link(CLOSED)], 0],
    ["applied but not saved", "applied", [link(CLOSED)], 1],
    ["applied and saved", "applied", [], 0],
    ["removed by hand", undefined, [], 0],
  ])("%s: %i undecided", (_, status, links, undecided) => {
    const r = record({
      links,
      findings: [finding("a", CLOSED)],
      statuses: status ? { a: { status } } : {},
    });
    expect(collectionLinksToDecide(r)).toEqual({ undecided, unreviewed: 0 });
  });

  it("counts Collection links no finding covers as unreviewed", () => {
    const addedLater = record({
      links: [
        link(OPEN),
        link(CLOSED),
        link("https://doi.org/10.5072/paper", false),
      ],
      findings: [finding("a", OPEN)],
      statuses: { a: { status: "rejected" } },
    });
    expect(collectionLinksToDecide(addedLater)).toEqual({
      undecided: 0,
      unreviewed: 1,
    });
    const neverReviewed = { associated_resources: [link(OPEN), link(CLOSED)] };
    expect(collectionLinksToDecide(neverReviewed)).toEqual({
      undecided: 0,
      unreviewed: 2,
    });
    expect(collectionLinksToDecide({})).toEqual({
      undecided: 0,
      unreviewed: 0,
    });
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
  it("is empty when nothing needs a decision, else names both counts in either language", () => {
    expect(collectionPublishBlock({ undecided: 0, unreviewed: 0 }, "en")).toBe(
      "",
    );
    expect(collectionPublishBlock({ undecided: 2, unreviewed: 1 }, "en")).toBe(
      "Can't publish yet: 2 Collection links need a decision, and 1 Collection link hasn't been reviewed. Run the review, then decide each Collection link.",
    );
    expect(collectionPublishBlock({ undecided: 1, unreviewed: 0 }, "fr")).toBe(
      "Publication impossible pour l'instant : 1 lien vers une collection doit être tranché. Décidez de chaque lien vers une collection dans la révision.",
    );
  });
});
