import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { projectSchema, type ProjectInput } from "@/content/schema";
import { ProjectShowcase } from "./ProjectShowcase";

const base: ProjectInput = {
  slug: "alpha",
  title: "Alpha",
  period: { start: "2026-01", end: "2026-02" },
  pillar: ["ai"],
  summary: "Summary.",
  highlights: ["First bullet.", "Second bullet."],
  stack: ["Python", "FastAPI"],
  links: {
    repo: "https://github.com/example/alpha",
    live: "https://alpha.example.com",
  },
  github: null,
  featured: true,
  tagline: "Short line",
  showcase: 1,
  needsReview: false,
  source: "resume",
};

describe("ProjectShowcase", () => {
  it("renders an index card and a numbered write-up per project", () => {
    const projects = [
      projectSchema.parse(base),
      projectSchema.parse({
        ...base,
        slug: "beta",
        title: "Beta",
        links: { repo: null, live: null },
        showcase: 2,
      }),
    ];
    render(<ProjectShowcase projects={projects} />);
    expect(screen.getAllByRole("link", { name: /Alpha/ })[0]).toHaveAttribute(
      "href",
      "#project-alpha",
    );
    const row = document.getElementById("project-alpha")!;
    expect(within(row).getByText("01")).toBeInTheDocument();
    expect(within(row).getByText("First bullet.")).toBeInTheDocument();
    expect(
      within(row).getByRole("link", { name: /View repository/ }),
    ).toHaveAttribute("href", "https://github.com/example/alpha");
    expect(
      within(row).getByRole("link", { name: /Live site/ }),
    ).toHaveAttribute("href", "https://alpha.example.com");
    // No public link: says so instead of linking anywhere.
    const beta = document.getElementById("project-beta")!;
    expect(within(beta).getByText("repository private")).toBeInTheDocument();
  });
});
