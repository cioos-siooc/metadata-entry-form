import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";

import Reviewer from "../Pages/Reviewer";
import { UserContext } from "../../providers/UserProvider";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useParams: () => ({ region: "pacific", language: "en" }),
  };
});

// The region's records, as the database listener would hand them over
let regionUsers = {};
vi.mock("firebase/database", () => ({
  getDatabase: vi.fn(),
  ref: vi.fn((db, path) => path),
  get: vi.fn(),
  off: vi.fn(),
  onValue: vi.fn((path, callback) => {
    if (path === "pacific/users") callback({ toJSON: () => regionUsers });
  }),
}));
vi.mock("../../auth", () => ({
  auth: {},
  getAuth: vi.fn(),
  onAuthStateChanged: (a, callback) => {
    callback({ uid: "rev" });
    return () => {};
  },
}));
vi.mock("../FormComponents/ReviewFindings", () => ({
  ReviewRegion: () => null,
}));
// The table: one Publish and one GitHub publish button for the record
vi.mock("../RecordList", () => ({
  reviewerConfig: {},
  default: ({ records, onSubmitRecord, onGithubPublishClick }) =>
    records.map((r) => (
      <div key={r.recordID}>
        <button
          onClick={() => onSubmitRecord(r.recordID, "owner", "published")}
        >
          Publish
        </button>
        <button onClick={() => onGithubPublishClick(r.recordID, "owner")}>
          GitHub publish
        </button>
      </div>
    )),
}));

const CLOSED = "https://doi.org/10.5072/closed";

const setRecord = ({ statuses = {}, links = [CLOSED] } = {}) => {
  regionUsers = {
    owner: {
      userinfo: {},
      records: {
        ds: {
          status: "submitted",
          title: { en: "A dataset" },
          associated_resources: links.map((code) => ({
            code,
            initiative_type: "collection",
          })),
          qa: {
            findings: [
              { id: "f", agent: "collection", remove: { values: [CLOSED] } },
            ],
            statuses,
          },
        },
      },
    },
  };
};

const renderPage = () =>
  render(
    <UserContext.Provider value={{}}>
      <MemoryRouter>
        <Reviewer />
      </MemoryRouter>
    </UserContext.Provider>,
  );

const publishWindow = () => screen.queryByRole("dialog");

describe("Publishing with Collection links", () => {
  beforeEach(() => setRecord());

  it("blocks Publish while a Collection link is undecided", () => {
    renderPage();
    fireEvent.click(screen.getByText("Publish"));
    expect(
      screen.getByText(
        /can't publish yet: 1 collection link needs a decision/i,
      ),
    ).toBeTruthy();
    expect(publishWindow()).toBeNull();
  });

  it("blocks GitHub publishing too", () => {
    renderPage();
    fireEvent.click(screen.getByText("GitHub publish"));
    expect(screen.getByText(/can't publish yet/i)).toBeTruthy();
  });

  it("blocks a Collection link added after the review", () => {
    setRecord({
      statuses: { f: { status: "rejected" } },
      links: [CLOSED, "https://doi.org/10.5072/new"],
    });
    renderPage();
    fireEvent.click(screen.getByText("Publish"));
    expect(
      screen.getByText(/1 collection link hasn't been reviewed/i),
    ).toBeTruthy();
  });

  it("opens the publish window once every link is decided", () => {
    setRecord({ statuses: { f: { status: "rejected" } } });
    renderPage();
    fireEvent.click(screen.getByText("Publish"));
    expect(screen.queryByText(/can't publish yet/i)).toBeNull();
    expect(publishWindow()).toBeTruthy();
  });
});
