import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";

import ReviewFindings, {
  applyFix,
  entryLines,
  findingTab,
  hasFix,
  flattenPatch,
  mergeSuggested,
  scrollToField,
} from "../ReviewFindings";
import { qaSummary } from "../../RecordList/config";
import { UserContext } from "../../../providers/UserProvider";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useParams: () => ({
      language: "en",
      region: "pacific",
      userID: "u1",
      recordID: "r1",
    }),
  };
});

const set = vi.fn();
vi.mock("firebase/database", () => ({
  getDatabase: () => ({}),
  ref: (_db, path) => path,
  set: (...args) => set(...args),
  onValue: () => () => {},
}));
vi.mock("../../../firebase", () => ({ default: {} }));

const qa = {
  generated: "2026-10-07T00:00:00Z",
  findings: {
    0: {
      id: "a",
      severity: "medium",
      field: "license",
      description: "Dataset has no license.",
    },
    1: {
      id: "b",
      severity: "high",
      field: "distribution",
      description: "URL unreachable.",
      suggested: { distribution: { 1: { url: "https://new.test" } } },
    },
    2: {
      id: "c",
      severity: "critical",
      field: "title",
      description: "Rejected earlier.",
    },
  },
  statuses: { c: { status: "rejected", note: "intentional" } },
};
const record = {
  qa,
  created: "2026-10-06T00:00:00Z",
  distribution: [{ url: "a" }, { url: "https://old.test" }],
};

const renderWith = (
  props = {},
  reviewRecord = vi.fn().mockResolvedValue({}),
) => {
  render(
    <UserContext.Provider value={{ reviewRecord }}>
      <ReviewFindings
        record={record}
        unsaved={false}
        onApplySuggested={() => {}}
        open
        onOpenChange={() => {}}
        {...props}
      />
    </UserContext.Provider>,
  );
  return reviewRecord;
};

describe("<ReviewFindings /> summary bar", () => {
  beforeEach(() => set.mockClear());

  it("counts open findings by severity, excluding resolved ones", () => {
    renderWith({ open: false });
    expect(screen.getByText(/1 high/)).toBeTruthy();
    expect(screen.getByText(/1 medium/)).toBeTruthy();
    expect(screen.queryByText(/critical/)).toBeNull();
    expect(screen.queryByText("Outdated")).toBeNull();
  });

  it("flags results older than the last save", () => {
    renderWith({
      open: false,
      record: { ...record, created: "2026-10-08T00:00:00Z" },
    });
    expect(screen.getByText("Outdated")).toBeTruthy();
  });

  it("runs the review by path, only once the record is saved", async () => {
    const reviewRecord = renderWith({ open: false });
    fireEvent.click(screen.getByRole("button", { name: /re-run review/i }));
    await screen.findByRole("button", { name: /re-run review/i }); // spinner gone
    expect(reviewRecord).toHaveBeenCalledWith({
      region: "pacific",
      userID: "u1",
      recordID: "r1",
    });
  });

  it("disables the review while there are unsaved changes", () => {
    renderWith({ open: false, unsaved: true });
    expect(
      screen.getByRole("button", { name: /re-run review/i }).disabled,
    ).toBe(true);
  });
});

describe("<ReviewFindings /> drawer", () => {
  beforeEach(() => set.mockClear());

  it("groups open findings by the tab their field is on", () => {
    renderWith();
    const headings = screen
      .getAllByText(/\(\d\)$/)
      .map((el) => el.textContent)
      .filter((t) => !/resolved/i.test(t));
    expect(headings).toEqual([
      "Resource Identification (1)",
      "Data and Documentation (1)",
    ]);
    expect(screen.queryByText("Rejected earlier.")).toBeNull(); // under "Show resolved"
  });

  it("offers a first run instead of claiming no issues when never reviewed", () => {
    renderWith({ record: { created: record.created } });
    expect(screen.queryByText("No open issues.")).toBeNull();
    expect(screen.getByText(/hasn't been reviewed yet/)).toBeTruthy();
  });

  it("goes to the field's tab", () => {
    const onGoToTab = vi.fn();
    renderWith({ onGoToTab });
    fireEvent.click(screen.getAllByRole("button", { name: /go to field/i })[0]);
    expect(onGoToTab).toHaveBeenCalledWith("identification", "license");
  });

  it("scrolls to a field's section, or its shared anchor", () => {
    document.body.innerHTML = '<div id="field-dateStart"></div>';
    const el = document.getElementById("field-dateStart");
    el.scrollIntoView = vi.fn();
    scrollToField("dateEnd");
    expect(el.scrollIntoView).toHaveBeenCalled();
    expect(() => scrollToField("nowhere")).not.toThrow();
  });

  it("writes a rejection with its note", () => {
    renderWith();
    fireEvent.click(screen.getAllByRole("button", { name: /reject/i })[0]);
    fireEvent.change(screen.getByLabelText(/note/i), {
      target: { value: "fine as is" },
    });
    fireEvent.click(screen.getByRole("button", { name: /confirm/i }));
    expect(set).toHaveBeenCalledWith(
      "pacific/users/u1/records/r1/qa/statuses/a",
      {
        status: "rejected",
        note: "fine as is",
      },
    );
  });

  it("restores a resolved finding", () => {
    renderWith();
    fireEvent.click(screen.getByRole("button", { name: /show resolved/i }));
    expect(screen.getByText(/intentional/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /restore/i }));
    expect(set).toHaveBeenCalledWith(
      "pacific/users/u1/records/r1/qa/statuses/c",
      null,
    );
  });

  it("previews a fix, then applies it without writing a status (that happens on save)", () => {
    const onApplySuggested = vi.fn();
    renderWith({ onApplySuggested });
    const preview = screen.getAllByRole("button", { name: /preview fix/i });
    expect(preview).toHaveLength(1); // only "b" has a fix
    fireEvent.click(preview[0]);
    const cells = screen.getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toContain("https://old.test"); // current
    expect(cells).toContain("https://new.test"); // suggested
    fireEvent.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(onApplySuggested).toHaveBeenCalledWith(qa.findings[1]);
    expect(set).not.toHaveBeenCalled();
  });

  it("highlights the letters a text fix changes", () => {
    const withTitle = {
      ...record,
      title: { en: "Ocean temprature at Line P" },
      qa: {
        generated: qa.generated,
        findings: {
          0: {
            id: "t",
            severity: "low",
            field: "title.en",
            description: "Typo in title.",
            suggested: { title: { en: "Ocean temperature at Line P" } },
          },
        },
      },
    };
    renderWith({ record: withTitle });
    fireEvent.click(screen.getByRole("button", { name: /preview fix/i }));
    expect(document.querySelector("del")).toBeNull(); // nothing removed
    const added = document.querySelector("ins");
    expect(added.textContent).toBe("e"); // temp[e]rature
    expect(added.parentElement.textContent).toBe("Ocean temperature at Line P");
  });

  it("marks fixes applied in the form but not saved", () => {
    renderWith({ pendingApplied: ["b"] });
    expect(screen.getByText("Applied, unsaved")).toBeTruthy();
    expect(
      screen.queryAllByRole("button", { name: /preview fix/i }),
    ).toHaveLength(0);
  });
});

describe("findingTab / flattenPatch", () => {
  it("maps a field path's first segment to its tab", () => {
    expect(findingTab({ field: "contacts.0.email" })).toBe("contact");
    expect(findingTab({ field: "https://x.test" })).toBe("other");
  });

  it("lists the leaves a patch changes, skipping holes", () => {
    // eslint-disable-next-line no-sparse-arrays
    expect(
      flattenPatch({ title: { en: "T" }, distribution: [, { url: "u" }] }),
    ).toEqual([
      [["title", "en"], "T"],
      [["distribution", "1", "url"], "u"],
    ]);
  });
});

describe("mergeSuggested", () => {
  it("keeps sibling languages when patching one", () => {
    const out = mergeSuggested(
      { title: { en: "Old", fr: "Ancien" } },
      { title: { en: "New" } },
    );
    expect(out.title).toEqual({ en: "New", fr: "Ancien" });
  });

  it("skips holes when RTDB returns an index patch as a sparse array", () => {
    const record = { distribution: [{ url: "a" }, { url: "b", name: "B" }] };
    // eslint-disable-next-line no-sparse-arrays
    const out = mergeSuggested(record, { distribution: [, { url: "new" }] });
    expect(out.distribution).toEqual([{ url: "a" }, { url: "new", name: "B" }]);
    expect(
      mergeSuggested(record, { distribution: [null, { url: "new" }] })
        .distribution[0],
    ).toEqual({ url: "a" });
  });

  it("patches array entries addressed by RTDB index keys", () => {
    const record = {
      title: "t",
      distribution: [
        { url: "a", name: "A" },
        { url: "b", name: "B" },
      ],
    };
    const out = mergeSuggested(record, qa.findings[1].suggested);
    expect(out.distribution).toEqual([
      { url: "a", name: "A" },
      { url: "https://new.test", name: "B" },
    ]);
    expect(Array.isArray(out.distribution)).toBe(true);
    expect(record.distribution[1].url).toBe("b"); // not mutated
  });
});

describe("qaSummary", () => {
  it("counts open findings by severity, worst first", () => {
    expect(qaSummary(qa)).toEqual({
      count: 2,
      worst: "high",
      bySeverity: { high: 1, medium: 1 },
      outdated: false,
      generated: qa.generated,
    });
    expect(qaSummary(undefined)).toBeNull();
  });

  it("treats ignored and applied findings as resolved, and flags outdated results", () => {
    const summary = qaSummary(
      { ...qa, statuses: { ...qa.statuses, a: { status: "deferred" } } },
      "2026-10-08T00:00:00Z",
    );
    expect(summary).toMatchObject({ count: 1, worst: "high", outdated: true });
  });

  it("is not outdated when a later check found the content unchanged", () => {
    const saved = "2026-10-08T00:00:00Z";
    expect(
      qaSummary({ ...qa, checked: "2026-10-09T00:00:00Z" }, saved).outdated,
    ).toBe(false);
    expect(
      qaSummary({ ...qa, checked: "2026-10-07T12:00:00Z" }, saved).outdated,
    ).toBe(true);
  });
});

// ── Collection findings ─────────────────────────────────────────────────────────────────────

const CLOSED_DOI = "https://doi.org/10.5072/closed";
const collectionFinding = (id, policy, extra = {}) => ({
  id,
  agent: "collection",
  issueType: "collection_link",
  severity: policy === "closed" || policy === "byRequest" ? "high" : "medium",
  field: "associated_resources",
  description: `Linked to the ${policy} Collection.`,
  recommendation: `What to do for ${policy}.`,
  collection: {
    policy,
    code: CLOSED_DOI,
    title: `${policy} Collection`,
    recordID: "c-1", // found in the form
  },
  // RTDB returns nested arrays as objects keyed by index (see the plan's gotcha)
  remove: {
    field: "associated_resources",
    match: "code",
    values: { 0: CLOSED_DOI, 1: "10.5072/closed" },
    where: { initiative_type: "collection" },
  },
  ...extra,
});
const links = [
  {
    code: CLOSED_DOI,
    title: { en: "Closed Collection" },
    initiative_type: "collection",
  },
  { code: "https://doi.org/10.5072/paper", title: { en: "A paper" } },
  { code: CLOSED_DOI, title: { en: "Same DOI, plain related work" } },
  {
    code: "10.5072/closed",
    title: { en: "Bare DOI" },
    initiative_type: "collection",
  },
];

const renderCollection = (
  finding,
  props = {},
  statuses = {},
  { notifications, notify = vi.fn() } = {},
) => {
  const rec = {
    created: "2026-10-06T00:00:00Z",
    associated_resources: links,
    qa: {
      generated: "2026-10-07T00:00:00Z",
      findings: { 0: finding },
      statuses,
      notifications,
    },
  };
  render(
    <UserContext.Provider
      value={{ reviewRecord: vi.fn(), notifyCollectionCustodian: notify }}
    >
      <ReviewFindings
        record={rec}
        unsaved={false}
        onApplySuggested={() => {}}
        open
        onOpenChange={() => {}}
        {...props}
      />
    </UserContext.Provider>,
  );
};
const buttonNames = () =>
  screen
    .getAllByRole("button")
    .map((b) => b.textContent)
    .filter((t) =>
      ["Preview fix", "Go to field", "Ignore", "Reject", "Restore"].includes(t),
    );

describe("applyFix / hasFix", () => {
  it("removes only the Collection links the finding names", () => {
    const out = applyFix(
      { associated_resources: links },
      collectionFinding("x", "closed"),
    );
    expect(out.associated_resources.map((l) => l.title.en)).toEqual([
      "A paper",
      "Same DOI, plain related work", // same DOI but not a Collection link: kept
    ]);
  });

  it("still merges a suggested patch, and leaves findings without a fix alone", () => {
    const rec = { distribution: [{ url: "a" }, { url: "https://old.test" }] };
    expect(applyFix(rec, qa.findings[1]).distribution[1].url).toBe(
      "https://new.test",
    );
    expect(applyFix(rec, qa.findings[0])).toEqual(rec);
  });

  it("knows which findings have a fix, whatever shape remove.values has", () => {
    expect(hasFix(collectionFinding("x", "open"))).toBe(true);
    expect(
      hasFix(collectionFinding("x", "open", { remove: { values: [] } })),
    ).toBe(false);
    expect(hasFix(qa.findings[1])).toBe(true);
    expect(hasFix(qa.findings[0])).toBe(false);
  });
});

describe("entryLines", () => {
  it("lists every field of an entry, page language first, without UI bookkeeping", () => {
    const entry = {
      title: { en: "Title", fr: "Titre", translations: { fr: {} } },
      code: "https://doi.org/10.5072/x",
      authority: "",
      association_type: "IsPartOf",
      catalogue_locked: ["title", "code"],
    };
    expect(entryLines(entry, "fr")).toEqual([
      ["title", "Titre / Title"],
      ["code", "https://doi.org/10.5072/x"],
      ["association_type", "IsPartOf"],
    ]);
  });
});

describe("<ReviewFindings /> Collection findings", () => {
  beforeEach(() => set.mockClear());

  it("shows the Collection and its policy on the card", () => {
    renderCollection(collectionFinding("x", "byRequest"));
    expect(
      screen.getByText("byRequest Collection · Needs approval"),
    ).toBeTruthy();
  });

  it("previews removing each whole related work, with no other rows", () => {
    const onApplySuggested = vi.fn();
    const finding = collectionFinding("x", "closed");
    renderCollection(finding, { onApplySuggested });
    fireEvent.click(screen.getByRole("button", { name: /preview fix/i }));
    // header + one row per removed entry: no row for a `suggested` the finding doesn't have
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1].textContent).toMatch(/^associated_resources › 0/);
    expect(rows[2].textContent).toMatch(/^associated_resources › 3/);
    const struck = [...rows[1].querySelectorAll("del")].map(
      (d) => d.textContent,
    );
    expect(struck).toEqual([
      `code: ${CLOSED_DOI}`,
      "title: Closed Collection",
      "initiative_type: collection",
    ]);
    expect(screen.getAllByText("— (whole related work removed)")).toHaveLength(
      2,
    );
    expect(
      screen.getByText(
        /removes this dataset from the Collection "closed Collection"/,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(onApplySuggested).toHaveBeenCalledWith(finding);
    expect(set).not.toHaveBeenCalled();
  });

  it("leads with Preview fix, with no Go to field", () => {
    renderCollection(collectionFinding("x", "open"));
    expect(buttonNames()).toEqual(["Preview fix", "Ignore", "Reject"]);
    expect(
      screen.getByRole("button", { name: /preview fix/i }).className,
    ).toMatch(/contained/);
  });

  it("hides Reject on a closed Collection", () => {
    renderCollection(collectionFinding("x", "closed"));
    expect(buttonNames()).toEqual(["Preview fix", "Ignore"]);
  });

  it("styles Preview fix the same whatever the policy", () => {
    renderCollection(collectionFinding("x", "unknown"));
    expect(
      screen.getByRole("button", { name: /preview fix/i }).className,
    ).toMatch(/contained/);
    expect(buttonNames()).toEqual(["Preview fix", "Ignore", "Reject"]);
  });

  it("says when the linked Collection isn't in the form", () => {
    const f = collectionFinding("x", "unknown");
    delete f.collection.recordID;
    renderCollection(f);
    expect(screen.getByText(/collection not found/i)).toBeTruthy();
  });

  it("says when a found Collection has no policy", () => {
    renderCollection(collectionFinding("x", "unknown"));
    expect(screen.getByText(/unknown policy/i)).toBeTruthy();
  });

  it("keeps the link on Reject straight away, with no note to fill in", () => {
    set.mockClear();
    renderCollection(collectionFinding("x", "open"));
    fireEvent.click(screen.getByRole("button", { name: /reject/i }));
    expect(screen.queryByLabelText(/note/i)).toBeNull();
    expect(set).toHaveBeenCalledWith(
      expect.stringMatching(/\/qa\/statuses\/x$/),
      { status: "rejected" },
    );
  });

  it("offers no Restore once a removal is saved, but does for other decisions", () => {
    renderCollection(
      collectionFinding("x", "closed"),
      {},
      { x: { status: "applied" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /show resolved/i }));
    expect(screen.queryByRole("button", { name: /restore/i })).toBeNull();
  });

  it("has no Go to field once decided either", () => {
    renderCollection(
      collectionFinding("x", "open"),
      {},
      {
        x: { status: "rejected" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: /show resolved/i }));
    expect(buttonNames()).toEqual(["Restore"]);
  });

  it("still offers Restore on a rejected Collection finding", () => {
    renderCollection(
      collectionFinding("x", "open"),
      {},
      { x: { status: "rejected" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /show resolved/i }));
    expect(screen.getByRole("button", { name: /restore/i })).toBeTruthy();
  });
});

describe("Notify custodian", () => {
  const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
  const notifyButton = () =>
    screen.queryByRole("button", { name: /notify (custodian|again)/i });
  const sendButton = () => screen.getByRole("button", { name: /send email/i });
  const emailWindow = () =>
    screen.queryByRole("dialog", { name: /email the collection's custodian/i });
  const EMAIL = {
    to: { 0: "c@org.ca", 1: "o@org.ca" },
    replyTo: "rev@cioos.ca",
    subject: "May this dataset join your Collection?",
    html: "<p>A dataset asks to join your Collection</p>",
  };
  // The callable: a preview resolves with the email, a send with `sent`
  const callable = (sent = Promise.resolve({ data: { to: ["c@org.ca"] } })) =>
    vi.fn(({ preview }) => (preview ? Promise.resolve({ data: EMAIL }) : sent));
  const LOCATION = {
    region: "pacific",
    userID: "u1",
    recordID: "r1",
    findingId: "x",
  };

  it("is offered only on undecided Needs-approval cards", () => {
    renderCollection(collectionFinding("x", "byRequest"));
    expect(notifyButton().textContent).toBe("Notify custodian");
  });

  it.each(["open", "closed", "unknown"])("is not offered on %s cards", (p) => {
    renderCollection(collectionFinding("x", p));
    expect(notifyButton()).toBeNull();
  });

  it("is not offered once the finding is decided", () => {
    renderCollection(
      collectionFinding("x", "byRequest"),
      {},
      {
        x: { status: "rejected" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: /show resolved/i }));
    expect(notifyButton()).toBeNull();
  });

  it("leaves the decision buttons on their own row", () => {
    renderCollection(collectionFinding("x", "byRequest"));
    const row = screen.getByRole("button", {
      name: /preview fix/i,
    }).parentElement;
    expect(row.contains(notifyButton())).toBe(false);
    // MUI 9 ignores flexWrap as a Stack prop, which let the row run off the drawer
    expect(getComputedStyle(row).flexWrap).toBe("wrap");
  });

  it("shows the server's preview of the email, without sending it", async () => {
    const notify = callable();
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    expect(notify).toHaveBeenCalledWith({ ...LOCATION, preview: true });
    const dialog = await screen.findByRole("dialog", {
      name: /email the collection's custodian/i,
    });
    expect(dialog.textContent).toContain("c@org.ca, o@org.ca");
    expect(dialog.textContent).toContain("rev@cioos.ca");
    expect(dialog.textContent).toContain("May this dataset join");
    expect(screen.getByTitle("Email preview").getAttribute("srcdoc")).toContain(
      EMAIL.html,
    );
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("opens the preview's links in a new tab, and never runs its scripts", async () => {
    const notify = callable();
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    await screen.findByRole("dialog", {
      name: /email the collection's custodian/i,
    });
    const preview = screen.getByTitle("Email preview");
    // A link clicked inside the preview would otherwise load in the preview itself
    expect(preview.getAttribute("srcdoc")).toMatch(/^<base target="_blank">/);
    const sandbox = preview.getAttribute("sandbox").split(" ");
    expect(sandbox).toContain("allow-popups");
    expect(sandbox).toContain("allow-popups-to-escape-sandbox");
    expect(sandbox).not.toContain("allow-scripts");
  });

  it("sends only on Send, then closes", async () => {
    const notify = callable();
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    await screen.findByText(/may this dataset join/i);
    fireEvent.click(sendButton());
    expect(notify).toHaveBeenLastCalledWith(LOCATION);
    await waitFor(() => expect(emailWindow()).toBeNull());
  });

  it("sends nothing on Cancel", async () => {
    const notify = callable();
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    await screen.findByText(/may this dataset join/i);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    await waitFor(() => expect(emailWindow()).toBeNull());
    expect(notify).toHaveBeenCalledTimes(1); // the preview only
  });

  it("disables Send while sending, and shows a failed send in the window", async () => {
    let fail;
    const notify = callable(new Promise((_, reject) => (fail = reject)));
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    await screen.findByText(/may this dataset join/i);
    fireEvent.click(sendButton());
    expect(sendButton().disabled).toBe(true);
    fail({ code: "functions/unavailable" });
    expect(await screen.findByText(/couldn't be sent/i)).toBeTruthy();
    expect(emailWindow()).toBeTruthy();
  });

  it("says the preview couldn't load, not that an email failed", async () => {
    const notify = vi.fn().mockRejectedValue({ code: "functions/internal" });
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    expect(await screen.findByText(/couldn't be loaded/i)).toBeTruthy();
    expect(screen.queryByText(/couldn't be sent/i)).toBeNull();
    expect(sendButton().disabled).toBe(true);
  });

  it("says when nobody can be emailed, with nothing to send", async () => {
    const notify = vi
      .fn()
      .mockRejectedValue({ code: "functions/failed-precondition" });
    renderCollection(collectionFinding("x", "byRequest"), {}, {}, { notify });
    fireEvent.click(notifyButton());
    expect(await screen.findByText(/no email address/i)).toBeTruthy();
    expect(sendButton().disabled).toBe(true);
  });

  it("keeps the send history in the window, not on the card", async () => {
    const notifications = {
      x: {
        a: { by: "old@cioos.ca", at: hoursAgo(50), to: ["c@org.ca"] },
        b: {
          by: "rev@cioos.ca",
          at: hoursAgo(30),
          to: { 0: "c@org.ca", 1: "o@org.ca" },
        },
      },
    };
    renderCollection(
      collectionFinding("x", "byRequest"),
      {},
      {},
      {
        notifications,
        notify: callable(),
      },
    );
    expect(screen.queryByText(/emailed/i)).toBeNull();
    expect(screen.queryByText(/rev@cioos\.ca/)).toBeNull();
    expect(notifyButton().textContent).toBe("Notify again");
    fireEvent.click(notifyButton());
    await screen.findByText(/may this dataset join/i);
    expect(
      screen.getByRole("heading", {
        name: "The reviewer has reached out to the custodians. Email history:",
      }),
    ).toBeTruthy();
    expect(screen.getByText(/old@cioos\.ca/)).toBeTruthy();
    expect(
      screen.getByText(/by rev@cioos\.ca \(to c@org\.ca, o@org\.ca\)/),
    ).toBeTruthy();
    expect(sendButton().disabled).toBe(false); // over 24 hours ago
  });

  it("lets the email be read but not sent within 24 hours", async () => {
    const notifications = {
      x: { a: { by: "rev@cioos.ca", at: hoursAgo(2), to: ["c@org.ca"] } },
    };
    renderCollection(
      collectionFinding("x", "byRequest"),
      {},
      {},
      {
        notifications,
        notify: callable(),
      },
    );
    fireEvent.click(notifyButton());
    await screen.findByText(/may this dataset join/i);
    expect(sendButton().disabled).toBe(true);
    expect(screen.getByText(/you can send again after/i)).toBeTruthy();
  });
});
