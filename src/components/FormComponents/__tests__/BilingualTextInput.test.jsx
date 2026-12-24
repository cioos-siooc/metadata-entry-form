import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi, describe, it, expect } from "vitest";

import BilingualTextInput from "../BilingualTextInput";
import { UserContext } from "../../../providers/UserProvider";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useParams: () => ({ language: "en" }) };
});
vi.mock("../../../firebase", () => ({ default: {} }));

const value = {
  en: "Some **bold** text and a [link](https://cioos.ca)",
  fr: "",
  translations: { fr: { verified: true } },
};

const renderInput = (props) =>
  render(
    <UserContext.Provider value={{ translate: vi.fn() }}>
      <BilingualTextInput
        name="abstract"
        value={value}
        onChange={vi.fn()}
        multiline
        {...props}
      />
    </UserContext.Provider>,
  );

describe("BilingualTextInput markdown preview", () => {
  it("has no preview toggle unless markdown is enabled", () => {
    renderInput();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });

  it("renders markdown for each language when previewing", () => {
    renderInput({ markdown: true });
    expect(screen.queryByTestId("markdown-preview-en")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    const en = screen.getByTestId("markdown-preview-en");
    expect(en.querySelector("strong")).toHaveTextContent("bold");
    const link = screen.getByRole("link", { name: "link" });
    expect(link).toHaveAttribute("href", "https://cioos.ca");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByTestId("markdown-preview-fr")).toHaveTextContent(
      "Nothing to preview",
    );

    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    expect(screen.queryByTestId("markdown-preview-en")).toBeNull();
  });
});
