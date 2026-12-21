// In-memory stand-in for RTDB: `db` maps a path to the value stored there.
const db = {};
const pushes = [];

jest.mock("firebase-admin", () => ({
  database: () => ({
    ref: (path = "") => ({
      once: jest.fn(async () => ({
        val: () => (path in db ? db[path] : null),
      })),
      push: jest.fn(async (value) => {
        pushes.push({ path, value });
      }),
    }),
  }),
}));

jest.mock("firebase-functions/v1", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  https: {
    onCall: (handler) => handler,
    HttpsError: class extends Error {
      constructor(code, message) {
        super(message);
        this.code = code;
      }
    },
  },
}));

jest.mock("firebase-functions/params", () => ({
  defineString: () => ({ value: () => "" }),
}));

jest.mock("nodemailer", () => ({
  createTransport: () => ({ sendMail: jest.fn() }),
}));

const transporter = require("../mailer");
const { notifyCollectionCustodian } = require("../collectionNotify");

const REGION = "pacific";
const DATASET = `${REGION}/users/owner/records/ds-1`;
const COLLECTION = "atlantic/users/col-owner/records/col-1";
const FINDING_ID = "f-collection";

const reviewer = {
  auth: { uid: "rev", token: { email: "Reviewer@cioos.ca", name: "Rev" } },
};

const custodian = (indEmail, orgEmail = "") => ({
  role: ["custodian"],
  indEmail,
  orgEmail,
});

const collectionFinding = (collection = {}) => ({
  id: FINDING_ID,
  issueType: "collection_link",
  collection: {
    policy: "byRequest",
    title: "Request Collection",
    region: "atlantic",
    userID: "col-owner",
    recordID: "col-1",
    ...collection,
  },
});

// RTDB hands nested arrays back as objects keyed by index, so the fixtures do too
const setDataset = (finding) => {
  db[DATASET] = {
    title: { en: "A dataset", fr: "Un jeu de données" },
    datasetIdentifier: "https://doi.org/10.5072/ds-1",
    language: "en",
    qa: { findings: { 0: { id: "other" }, 1: finding } },
  };
};

const call = (data = {}, context = reviewer) =>
  notifyCollectionCustodian(
    {
      region: REGION,
      userID: "owner",
      recordID: "ds-1",
      findingId: FINDING_ID,
      ...data,
    },
    context,
  );

const expectError = async (promise, code) => {
  await expect(promise).rejects.toMatchObject({ code });
  expect(transporter.sendMail).not.toHaveBeenCalled();
  expect(pushes).toEqual([]);
};

beforeEach(() => {
  Object.keys(db).forEach((k) => delete db[k]);
  pushes.length = 0;
  jest.clearAllMocks();
  transporter.sendMail.mockResolvedValue({});
  db[`admin/${REGION}/permissions`] = {
    reviewers: "someone@cioos.ca, reviewer@cioos.ca",
  };
  setDataset(collectionFinding());
  db[COLLECTION] = {
    title: { en: "Request Collection" },
    contacts: {
      0: { ...custodian("ind@org.ca", "Org@org.ca"), role: { 0: "custodian" } },
      1: { role: ["author"], indEmail: "author@org.ca" },
      2: custodian("IND@org.ca"), // same person, other case
    },
  };
  db["atlantic/users/col-owner/userinfo"] = { email: "owner@org.ca" };
});

describe("notifyCollectionCustodian", () => {
  it("refuses callers who aren't signed in", async () => {
    await expectError(call({}, {}), "unauthenticated");
  });

  it("refuses callers who aren't reviewers or admins of the region", async () => {
    const other = { auth: { uid: "x", token: { email: "x@cioos.ca" } } };
    await expectError(call({}, other), "permission-denied");
  });

  it("lets a region admin send", async () => {
    db[`admin/${REGION}/permissions`] = { admins: "boss@cioos.ca" };
    const boss = { auth: { uid: "b", token: { email: "boss@cioos.ca" } } };
    await expect(call({}, boss)).resolves.toHaveProperty("to");
  });

  it("emails each custodian address once, with Reply-To the reviewer", async () => {
    await expect(call()).resolves.toEqual({ to: ["ind@org.ca", "org@org.ca"] });
    expect(transporter.sendMail).toHaveBeenCalledTimes(1);
    const mail = transporter.sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(["ind@org.ca", "org@org.ca"]);
    expect(mail.replyTo).toBe("reviewer@cioos.ca");
  });

  describe("email content", () => {
    const html = async (record = {}) => {
      Object.assign(db[DATASET], record);
      await call();
      return transporter.sendMail.mock.calls[0][0].html;
    };
    // English first, then French, split by <hr>
    const sections = async (record) => (await html(record)).split("<hr>");
    // The text of a row, by its label
    const row = (section, label) =>
      section.match(
        new RegExp(`>${label}</th>\\s*<td[^>]*>(.*?)</td>`, "s"),
      )[1];

    it("writes each language in its own section, falling back to the other", async () => {
      const [en, fr] = await sections({
        abstract: { en: "Only English. " + "x".repeat(1500) },
      });
      expect(en).toContain("A dataset");
      expect(fr).toContain("Un jeu de données");
      expect(fr).toContain("Only English.");
      expect(en).toContain(`${"x".repeat(1000 - 14)}…`); // shortened to 1000
      expect(en).not.toContain("reviewer@cioos.ca"); // replies go through Reply-To
    });

    it("links only web addresses and escapes record text", async () => {
      const text = await html({
        distribution: {
          0: { name: { en: "CTD data" }, url: "https://erddap.example.ca/ctd" },
          1: { name: { en: "<b>Bad</b>" }, url: "javascript:alert(1)" },
          2: { name: { en: "No link yet" }, url: "" },
        },
      });
      expect(text).toContain(
        '<a href="https://erddap.example.ca/ctd">CTD data</a>',
      );
      expect(text).not.toContain('href="javascript');
      expect(text).toContain("&lt;b&gt;Bad&lt;/b&gt;");
      expect(text).not.toContain("No link yet");
    });

    it("lists at most five resources", async () => {
      const distribution = Object.fromEntries(
        [...Array(7).keys()].map((i) => [
          i,
          { name: { en: `R${i}` }, url: `https://example.ca/${i}` },
        ]),
      );
      const [en, fr] = await sections({ distribution });
      expect(en).toContain("R4");
      expect(en).not.toContain("R5");
      expect(en).toContain("and 2 more");
      expect(fr).toContain("et 2 autres");
    });

    const START = "2024-05-01T12:00:00.000Z";
    const END = "2024-10-31T12:00:00.000Z";
    it.each([
      [
        { dateStart: START, dateEnd: END },
        "May 1, 2024 – Oct 31, 2024",
        "1 mai 2024 – 31 oct. 2024",
      ],
      [
        { dateStart: START },
        "Since May 1, 2024 (ongoing)",
        "Depuis le 1 mai 2024 (en cours)",
      ],
      [{ dateStart: "", dateEnd: "" }, "Not given", "Non indiquée"],
    ])("time period %j", async (dates, enText, frText) => {
      const [en, fr] = await sections(dates);
      expect(row(en, "Time period")).toBe(enText);
      expect(row(fr, "Période")).toBe(frText);
    });

    it.each([
      [
        "Depth",
        {
          verticalExtentMin: "0",
          verticalExtentMax: "20",
          verticalExtentDirection: "depthPositive",
        },
        "Depth 0 to 20 m",
        "Profondeur de 0 à 20 m",
      ],
      [
        "Height",
        {
          verticalExtentMin: "5",
          verticalExtentMax: "10",
          verticalExtentDirection: "heightPositive",
        },
        "Height 5 to 10 m",
        "Hauteur de 5 à 10 m",
      ],
      [
        "None",
        { verticalExtentMin: "", verticalExtentMax: "" },
        "Not given",
        "Non indiquée",
      ],
    ])("vertical extent: %s", async (_, extent, enText, frText) => {
      const [en, fr] = await sections(extent);
      expect(row(en, "Vertical extent")).toBe(enText);
      expect(row(fr, "Étendue verticale")).toBe(frText);
    });

    describe("location", () => {
      const box = {
        north: "44.70",
        south: "44.60",
        east: "-63.50",
        west: "-63.65",
      };
      const noBox = { north: "", south: "", east: "", west: "" };
      const BOX_TEXT =
        "Bounding box:<br>North 44.7, South 44.6, East -63.5, West -63.65";
      // The shape the map link draws, read back from the link
      const drawn = (section) => {
        const href = section.match(
          /href="https:\/\/geojson\.io\/#data=data:application\/json,([^"]+)"/,
        );
        return href && JSON.parse(decodeURIComponent(href[1])).coordinates[0];
      };

      // A polygon is given as WKT (longitude first, closed) and drawn as drawn;
      // a plain box as its four sides, drawn as a rectangle
      it.each([
        [
          "a box",
          { ...box, polygon: "" },
          BOX_TEXT,
          [
            [-63.65, 44.6],
            [-63.5, 44.6],
            [-63.5, 44.7],
            [-63.65, 44.7],
            [-63.65, 44.6],
          ],
        ],
        [
          "a polygon, over its box",
          { ...box, polygon: "44.6,-63.65 44.7,-63.6 44.65,-63.5 44.6,-63.65" },
          "Polygon:<br>POLYGON((-63.65 44.6, -63.6 44.7, -63.5 44.65, -63.65 44.6))",
          [
            [-63.65, 44.6],
            [-63.6, 44.7],
            [-63.5, 44.65],
            [-63.65, 44.6],
          ],
        ],
        [
          "a polygon without a box",
          { ...noBox, polygon: "44,-64 45,-63 44.5,-63.2" },
          "Polygon:<br>POLYGON((-64 44, -63 45, -63.2 44.5, -64 44))",
          [
            [-64, 44],
            [-63, 45],
            [-63.2, 44.5],
            [-64, 44],
          ],
        ],
        [
          "fewer than 3 corners, as the box",
          { ...box, polygon: "44.6,-63.65 44.7,-63.6" },
          BOX_TEXT,
          [
            [-63.65, 44.6],
            [-63.5, 44.6],
            [-63.5, 44.7],
            [-63.65, 44.7],
            [-63.65, 44.6],
          ],
        ],
      ])(
        "shows %s, with a map link drawing it",
        async (_, map, text, shape) => {
          const [en] = await sections({ map });
          const location = row(en, "Location").replace(/<\/?span[^>]*>/g, "");
          expect(location.startsWith(`${text}<br><a `)).toBe(true);
          expect(drawn(en)).toEqual(shape);
        },
      );

      it("says when no location is given, and never links a bad value", async () => {
        const [en, fr] = await sections({
          map: { ...noBox, north: "<b>", polygon: "" },
        });
        expect(row(en, "Location")).toBe("Not given");
        expect(row(fr, "Emplacement")).toBe("Non indiqué");
        expect(en + fr).not.toContain("geojson.io");
      });
    });
  });

  it("falls back to the Collection owner when no custodian has an email", async () => {
    db[COLLECTION].contacts = { 0: custodian("", "") };
    await expect(call()).resolves.toEqual({ to: ["owner@org.ca"] });
  });

  it("fails when nobody can be emailed", async () => {
    db[COLLECTION].contacts = {};
    delete db["atlantic/users/col-owner/userinfo"];
    await expectError(call(), "failed-precondition");
  });

  it("only acts on Needs-approval Collection findings", async () => {
    setDataset(collectionFinding({ policy: "open" }));
    await expectError(call(), "failed-precondition");
    setDataset({ ...collectionFinding(), issueType: "missing_field" });
    await expectError(call(), "failed-precondition");
  });

  it("takes recipients from the database, never from the request", async () => {
    await call({ to: ["attacker@evil.ca"], collection: { userID: "evil" } });
    expect(transporter.sendMail.mock.calls[0][0].to).toEqual([
      "ind@org.ca",
      "org@org.ca",
    ]);
  });

  it("reports a missing record, finding or Collection as not-found", async () => {
    await expectError(call({ findingId: "nope" }), "not-found");
    delete db[COLLECTION];
    await expectError(call(), "not-found");
    delete db[DATASET];
    await expectError(call(), "not-found");
  });

  it("logs who sent it, when and to whom", async () => {
    await call();
    expect(pushes).toHaveLength(1);
    expect(pushes[0].path).toBe(`${DATASET}/qa/notifications/${FINDING_ID}`);
    expect(pushes[0].value).toEqual({
      by: "reviewer@cioos.ca",
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      to: ["ind@org.ca", "org@org.ca"],
    });
  });

  describe("one email a day per finding", () => {
    const LOG = `${DATASET}/qa/notifications/${FINDING_ID}`;
    const hoursAgo = (h) =>
      new Date(Date.now() - h * 3600 * 1000).toISOString();

    it("refuses a second email within 24 hours, from any reviewer", async () => {
      db[LOG] = {
        a: { by: "other@cioos.ca", at: hoursAgo(30), to: ["x@org.ca"] },
        b: { by: "other@cioos.ca", at: hoursAgo(2), to: ["x@org.ca"] },
      };
      const err = await call().catch((e) => e);
      expect(err.code).toBe("resource-exhausted");
      expect(err.message).toMatch(/other@cioos\.ca/);
      expect(transporter.sendMail).not.toHaveBeenCalled();
      expect(pushes).toEqual([]);
    });

    it("allows another email once 24 hours have passed", async () => {
      db[LOG] = { a: { by: "other@cioos.ca", at: hoursAgo(25), to: [] } };
      await expect(call()).resolves.toHaveProperty("to");
      expect(pushes).toHaveLength(1);
    });
  });

  describe("preview", () => {
    it("returns the exact email without sending or logging it", async () => {
      const result = await call({ preview: true });
      expect(result).toEqual({
        to: ["ind@org.ca", "org@org.ca"],
        replyTo: "reviewer@cioos.ca",
        subject: expect.stringContaining("Request Collection"),
        html: expect.stringContaining("A dataset"),
      });
      expect(transporter.sendMail).not.toHaveBeenCalled();
      expect(pushes).toEqual([]);
    });

    it("still works within the 24 hours, so the email can be read", async () => {
      db[`${DATASET}/qa/notifications/${FINDING_ID}`] = {
        a: { by: "x@cioos.ca", at: new Date().toISOString(), to: [] },
      };
      await expect(call({ preview: true })).resolves.toHaveProperty("html");
    });

    it("is refused like a send: to non-reviewers, and when nobody can be emailed", async () => {
      const other = { auth: { uid: "x", token: { email: "x@cioos.ca" } } };
      await expectError(call({ preview: true }, other), "permission-denied");
      db[COLLECTION].contacts = {};
      delete db["atlantic/users/col-owner/userinfo"];
      await expectError(call({ preview: true }), "failed-precondition");
    });
  });

  it("logs nothing when the email fails", async () => {
    transporter.sendMail.mockRejectedValue(new Error("smtp down"));
    await expect(call()).rejects.toMatchObject({ code: "unavailable" });
    expect(pushes).toEqual([]);
  });
});
