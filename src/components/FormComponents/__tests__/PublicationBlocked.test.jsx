import React from "react";
import { render, screen } from "@testing-library/react";
import { vi, describe, it, expect } from "vitest";

import PublicationBlocked from "../PublicationBlocked";

vi.mock("react-router-dom", async () => ({
  ...(await vi.importActual("react-router-dom")),
  useParams: () => ({ language: "en" }),
}));

describe("PublicationBlocked", () => {
  it("names each contact, what is wrong and what to do", () => {
    render(
      <PublicationBlocked
        language="en"
        blocking={[
          {
            position: 0,
            name: "Freshwater Institute",
            reason: "merged",
            mergedInto: {
              slug: "fisheries-and-oceans-canada",
              display: "Fisheries and Oceans Canada",
              labelEn: "Fisheries and Oceans Canada",
              labelFr: "Pêches et Océans Canada",
            },
          },
          { position: 2, name: "Typed by hand", reason: "unlinked" },
          {
            position: 3,
            name: "Ocean Frontier Institute",
            slug: "ocean-frontier-institute",
            reason: "unapproved",
          },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([
      'Contact 1: "Freshwater Institute" was merged into "Fisheries and Oceans Canada". In the record, click Switch on this contact.',
      'Contact 3: "Typed by hand" was typed by hand. In the record, pick it from the CIOOS list or request it.',
      'Contact 4: "Ocean Frontier Institute" is in the CIOOS list but not approved yet. Approve it under Organizations.',
    ]);
  });
});
