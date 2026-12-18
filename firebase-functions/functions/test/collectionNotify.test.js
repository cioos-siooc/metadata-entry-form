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
    const result = await call();
    expect(result).toEqual({ to: ["ind@org.ca", "org@org.ca"] });
    expect(transporter.sendMail).toHaveBeenCalledTimes(1);
    const mail = transporter.sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(["ind@org.ca", "org@org.ca"]);
    expect(mail.replyTo).toBe("reviewer@cioos.ca");
    expect(mail.html).toContain("A dataset");
    expect(mail.html).toContain("https://doi.org/10.5072/ds-1");
    expect(mail.html).toContain("Request Collection");
    expect(mail.html).toContain(
      "A dataset in the CIOOS data catalogue wants to join",
    );
    expect(mail.html).toContain("dépositaire");
    // No link: custodians usually have no access to the form
    expect(mail.html).not.toContain("<a ");
  });

  describe("email content", () => {
    const html = async (record = {}) => {
      Object.assign(db[DATASET], record);
      await call();
      return transporter.sendMail.mock.calls[0][0].html;
    };
    const [en, fr] = [0, 1];
    const section = (text, i) => text.split("<hr>")[i];

    it("gives each language its own region, title, identifier and abstract", async () => {
      const text = await html({
        abstract: { en: "English abstract.", fr: "Résumé français." },
      });
      expect(section(text, en)).toContain("CIOOS region");
      expect(section(text, en)).toContain("A dataset");
      expect(section(text, en)).toContain("English abstract.");
      expect(section(text, en)).not.toContain("Un jeu de données");
      expect(section(text, en)).toContain("https://doi.org/10.5072/ds-1");
      expect(section(text, fr)).toContain("Région du SIOOC");
      expect(section(text, fr)).toContain("Un jeu de données");
      expect(section(text, fr)).toContain("Résumé français.");
      expect(text).not.toMatch(/>(Reviewer|Réviseur)<\/th>/); // no reviewer row
    });

    it("asks the custodian to reply to this email, without naming the reviewer", async () => {
      const text = await html();
      expect(section(text, en)).toContain("one of its custodians");
      expect(section(text, en)).toContain("Please reply to this email");
      expect(section(text, en)).toContain("or with any questions");
      expect(section(text, fr)).toContain("l'un des dépositaires");
      expect(section(text, fr)).toContain("Veuillez répondre à ce courriel");
      expect(section(text, fr)).toContain("ou pour toute question");
      // Replies reach the reviewer through Reply-To; the body doesn't invite a separate email
      expect(text).not.toContain("reviewer@cioos.ca");
      expect(text).not.toContain("How to answer");
    });

    it("uses one font size and colour throughout", async () => {
      const text = await html({
        distribution: { 0: { name: { en: "R" }, url: "https://example.ca/r" } },
        map: { north: "1", south: "0", east: "1", west: "0", polygon: "0,0 1,0 1,1 0,0" },
      });
      const sizes = new Set(text.match(/font-size: *[^;"]+/g));
      const colours = new Set(text.match(/(?<!-)color: *[^;"]+/g));
      expect([...sizes]).toEqual(["font-size: 14px"]);
      expect([...colours]).toEqual(["color: #222"]);
    });

    it("lets the content use the full width of the window", async () => {
      expect(await html()).not.toContain("max-width");
    });

    it("falls back to the other language when one is missing", async () => {
      const text = await html({ abstract: { en: "Only English." } });
      expect(section(text, fr)).toContain("Only English.");
    });

    it("shortens a long abstract", async () => {
      const text = await html({ abstract: { en: "x".repeat(1500) } });
      expect(text).toContain(`${"x".repeat(1000)}…`);
      expect(text).not.toContain("x".repeat(1001));
    });

    it("lists resources as links, safely", async () => {
      const text = await html({
        distribution: {
          0: {
            name: { en: "CTD data", fr: "Données CTD" },
            url: "https://erddap.example.ca/ctd",
          },
          1: { name: { en: "<b>Bad</b>" }, url: "javascript:alert(1)" },
          2: { name: { en: "No link yet" }, url: "" },
        },
      });
      expect(section(text, en)).toContain(
        '<a href="https://erddap.example.ca/ctd">CTD data</a>',
      );
      expect(section(text, fr)).toContain(
        '<a href="https://erddap.example.ca/ctd">Données CTD</a>',
      );
      // Not a web address: shown as text, never a link; names are escaped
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
      const text = await html({ distribution });
      expect(text).toContain("R4");
      expect(text).not.toContain("R5");
      expect(section(text, en)).toContain("and 2 more");
      expect(section(text, fr)).toContain("et 2 autres");
    });

    it("says when there are no resources", async () => {
      const text = await html({});
      expect(section(text, en)).toContain("None listed");
      expect(section(text, fr)).toContain("Aucune");
    });

    describe("time period", () => {
      it("shows the start and end dates in each language", async () => {
        const text = await html({
          dateStart: "2024-05-01T12:00:00.000Z",
          dateEnd: "2024-10-31T12:00:00.000Z",
        });
        expect(section(text, en)).toContain(">Time period</th>");
        expect(section(text, en)).toContain("May 1, 2024 – Oct 31, 2024");
        expect(section(text, fr)).toContain(">Période</th>");
        expect(section(text, fr)).toContain("1 mai 2024 – 31 oct. 2024");
      });

      it("says the dataset is ongoing when there is no end date", async () => {
        const text = await html({ dateStart: "2024-05-01T12:00:00.000Z" });
        expect(section(text, en)).toContain("Since May 1, 2024 (ongoing)");
        expect(section(text, fr)).toContain("Depuis le 1 mai 2024 (en cours)");
      });

      it("says when no dates are given", async () => {
        const text = await html({ dateStart: "", dateEnd: "" });
        expect(section(text, en)).toMatch(/Time period<\/th>\s*<td[^>]*>Not given/);
        expect(section(text, fr)).toMatch(/Période<\/th>\s*<td[^>]*>Non indiquée/);
      });
    });

    describe("location", () => {
      const map = { north: "44.70", south: "44.60", east: "-63.50", west: "-63.65" };

      // The shape the map link draws, read back from the link
      const drawnShape = (text) => {
        const href = text.match(
          /href="https:\/\/geojson\.io\/#data=data:application\/json,([^"]+)"/,
        );
        return href && JSON.parse(decodeURIComponent(href[1]));
      };

      it("shows the bounding box, with a link that draws it on a map", async () => {
        const text = await html({ map: { ...map, polygon: "" } });
        expect(section(text, en)).toContain(">Location</th>");
        expect(section(text, en)).toContain(
          ">Bounding box:<br>North 44.7, South 44.6, East -63.5, West -63.65<br>",
        );
        expect(section(text, en)).toContain("View the area on a map</a>");
        expect(drawnShape(section(text, en))).toEqual({
          type: "Polygon",
          coordinates: [
            [
              [-63.65, 44.6],
              [-63.5, 44.6],
              [-63.5, 44.7],
              [-63.65, 44.7],
              [-63.65, 44.6],
            ],
          ],
        });
        expect(section(text, fr)).toContain(">Emplacement</th>");
        expect(section(text, fr)).toContain(
          ">Rectangle englobant :<br>Nord 44.7, Sud 44.6, Est -63.5, Ouest -63.65<br>",
        );
        expect(section(text, fr)).toContain("Voir la zone sur une carte</a>");
      });

      it("lists a polygon's corners instead of its box, and draws its shape", async () => {
        const text = await html({
          map: { ...map, polygon: "44.6,-63.65 44.7,-63.6 44.65,-63.5 44.6,-63.65" },
        });
        // Standard WKT, ready to paste into a map tool: longitude first, closed
        expect(section(text, en)).toContain(
          ">Polygon:<br>",
        );
        expect(section(text, en)).toContain(
          "POLYGON((-63.65 44.6, -63.6 44.7, -63.5 44.65, -63.65 44.6))",
        );
        expect(section(text, fr)).toContain(">Polygone :<br>");
        expect(section(text, fr)).toContain(
          "POLYGON((-63.65 44.6, -63.6 44.7, -63.5 44.65, -63.65 44.6))",
        );
        expect(text).not.toContain("North 44.7");
        expect(text).not.toContain("Nord 44.7");
        // The link keeps the shape, closed, longitude first
        expect(drawnShape(section(text, en)).coordinates).toEqual([
          [
            [-63.65, 44.6],
            [-63.6, 44.7],
            [-63.5, 44.65],
            [-63.65, 44.6],
          ],
        ]);
      });

      it("lists a polygon drawn without a box the same way", async () => {
        const text = await html({
          map: { north: "", south: "", east: "", west: "", polygon: "44,-64 45,-63 44.5,-63.2 44,-64" },
        });
        expect(section(text, en)).toContain(">Polygon:<br>");
        expect(section(text, en)).toContain(
          "POLYGON((-64 44, -63 45, -63.2 44.5, -64 44))",
        );
        expect(drawnShape(section(text, en)).coordinates[0]).toEqual([
          [-64, 44],
          [-63, 45],
          [-63.2, 44.5],
          [-64, 44],
        ]);
      });

      it("treats fewer than 3 corners as no polygon", async () => {
        const text = await html({ map: { ...map, polygon: "44.6,-63.65 44.7,-63.6" } });
        expect(section(text, en)).toContain("North 44.7, South 44.6, East -63.5, West -63.65");
        expect(text).not.toContain("Polygon:");
      });

      it("gives the vertical extent its own row, in metres", async () => {
        const row = (label) =>
          new RegExp(`${label}</th>\\s*<td[^>]*>([^<]*)</td>`);
        const depth = await html({
          map,
          verticalExtentMin: "0",
          verticalExtentMax: "20",
          verticalExtentDirection: "depthPositive",
        });
        expect(section(depth, en).match(row("Vertical extent"))[1]).toBe(
          "Depth 0 to 20 m",
        );
        expect(section(depth, fr).match(row("Étendue verticale"))[1]).toBe(
          "Profondeur de 0 à 20 m",
        );
        // Not in the Location row any more
        expect(section(depth, en)).toMatch(/Location<\/th>\s*<td[^>]*>Bounding box:<br>North[^<]*<br><a /);
      });

      it("says the height, or that no vertical extent is given", async () => {
        const row = (label) =>
          new RegExp(`${label}</th>\\s*<td[^>]*>([^<]*)</td>`);
        const height = await html({
          verticalExtentMin: "5",
          verticalExtentMax: "10",
          verticalExtentDirection: "heightPositive",
        });
        expect(section(height, en).match(row("Vertical extent"))[1]).toBe(
          "Height 5 to 10 m",
        );
        expect(section(height, fr).match(row("Étendue verticale"))[1]).toBe(
          "Hauteur de 5 à 10 m",
        );
        transporter.sendMail.mockClear();
        const none = await html({ verticalExtentMin: "", verticalExtentMax: "" });
        expect(section(none, en).match(row("Vertical extent"))[1]).toBe("Not given");
        expect(section(none, fr).match(row("Étendue verticale"))[1]).toBe(
          "Non indiquée",
        );
      });

      it("says when no location is given, and never links a bad value", async () => {
        const text = await html({
          map: { north: "<b>", south: "", east: "", west: "", polygon: "" },
        });
        expect(section(text, en)).toMatch(/Location<\/th>\s*<td[^>]*>Not given/);
        expect(section(text, fr)).toMatch(/Emplacement<\/th>\s*<td[^>]*>Non indiqué/);
        expect(text).not.toContain("geojson.io");
        expect(text).not.toContain("<b><");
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

    it("is refused to non-reviewers like a send", async () => {
      const other = { auth: { uid: "x", token: { email: "x@cioos.ca" } } };
      await expectError(call({ preview: true }, other), "permission-denied");
    });

    it("reports when nobody can be emailed", async () => {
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
