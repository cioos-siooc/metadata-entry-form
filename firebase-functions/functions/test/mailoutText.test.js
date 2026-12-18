const { mailOptionsReviewer } = require("../mailoutText");

const html = (authorName, authorEmail) =>
  mailOptionsReviewer(
    ["r@x.ca"],
    "Title",
    "",
    "pacific",
    authorName,
    authorEmail,
    "",
    "u1",
    "r1",
    "en",
  ).html;

test("author line shows name and email", () => {
  expect(html("Ann", "ann@x.ca")).toContain("Ann &lt;ann@x.ca&gt;");
});

test("author without email never shows 'undefined'", () => {
  const out = html("Ann", undefined);
  expect(out).toContain("Ann");
  expect(out).not.toContain("undefined");
});
