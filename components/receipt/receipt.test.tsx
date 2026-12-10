import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  education,
  experience,
  extracurriculars,
  profile,
  projects,
  research,
  skills,
} from "@/content";
import {
  PAGE_COLS,
  barcode,
  buildReceiptRows,
  buildResumePage,
  shortDegree,
  shortFest,
  shortInstitution,
  type ResumeFacts,
} from "./receipt-data";
import { RESUME_PDF, resumeMetaLine } from "./resume-file";
import { ReceiptSection } from "./ReceiptSection";

const facts: ResumeFacts = {
  profile,
  education,
  experience,
  projects,
  research,
  skills,
  extracurriculars,
};

beforeAll(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(cleanup);

describe("receipt rows", () => {
  it("are derived from content", () => {
    const rows = Object.fromEntries(
      buildReceiptRows(facts).map((row) => [row.label, row.value]),
    );
    const job = experience[0];
    expect(job).toBeDefined();
    expect(rows.ROLE).toBe(job?.role);
    expect(rows.AT).toBe(job?.organisation);
    expect(rows.STUDYING).toBe(
      `${shortDegree(profile.degree)} · ${shortInstitution(profile.institution)}`,
    );
    expect(rows.CGPA).toMatch(/^\d+(\.\d+)?$/);
    expect(
      education.some((e) => e.details.join().includes(rows.CGPA ?? "?")),
    ).toBe(true);
    expect(rows.FIELDWORK).toMatch(new RegExp(`^${research.length} sites`));
    for (const name of (rows.STACK ?? "").split(" · ")) {
      expect(skills.some((s) => s.name.startsWith(name))).toBe(true);
    }
  });

  it("shortens names without inventing them", () => {
    expect(
      shortDegree(
        "Bachelor of Science (BS) in Analytics and Sustainability Studies",
      ),
    ).toBe("BS Analytics & Sustainability");
    expect(shortInstitution("Tata Institute of Social Sciences, Mumbai")).toBe(
      "TISS Mumbai",
    );
    expect(shortFest("Bachelor’s BLITZ 4.0 – Sports Fest")).toBe("BLITZ");
    expect(shortFest("Sankhya – Sustainable Cultural Fest")).toBe("Sankhya");
  });

  it("renders every row in the section", () => {
    render(<ReceiptSection />);
    const receipt = screen.getByRole("article", { name: "Résumé at a glance" });
    for (const row of buildReceiptRows(facts)) {
      expect(within(receipt).getByText(row.label)).toBeInTheDocument();
      expect(within(receipt).getByText(row.value)).toBeInTheDocument();
    }
    expect(within(receipt).getByText("ready to ship ✓")).toBeInTheDocument();
    expect(
      within(receipt).getByText("THANK YOU FOR READING"),
    ).toBeInTheDocument();
  });
});

describe("barcode", () => {
  it("is deterministic and depends on the name", () => {
    expect(barcode("Shreyit Sinha")).toBe(barcode("Shreyit Sinha"));
    expect(barcode("Shreyit Sinha")).not.toBe(barcode("Someone Else"));
    expect([...barcode("Shreyit Sinha")]).toHaveLength(30);
    expect([...barcode("x", 40)]).toHaveLength(40);
  });

  it("prints the name's barcode on the receipt", () => {
    const { container } = render(<ReceiptSection />);
    expect(container.querySelector("[data-barcode]")?.textContent).toBe(
      barcode(profile.name),
    );
  });
});

describe("printed page", () => {
  it("fits the page width and carries every section", () => {
    const page = buildResumePage(facts);
    for (const line of page) expect(line.length).toBeLessThanOrEqual(PAGE_COLS);
    const text = page.join("\n");
    for (const heading of [
      "EDUCATION",
      "EXPERIENCE",
      "PROJECTS",
      "LEADERSHIP",
    ]) {
      expect(text).toContain(heading);
    }
    expect(text).toContain(profile.links.email ?? "");
  });
});

describe("ReceiptSection", () => {
  it("labels the section and links the PDF", () => {
    render(<ReceiptSection />);
    const heading = screen.getByRole("heading", {
      name: "The one-page printout.",
    });
    expect(heading).toHaveAttribute("id", "resume-heading");
    expect(screen.getByRole("link", { name: "Preview" })).toHaveAttribute(
      "href",
      RESUME_PDF,
    );
    const download = screen.getByRole("link", { name: "Download PDF" });
    expect(download).toHaveAttribute("href", RESUME_PDF);
    expect(download).toHaveAttribute("download");
    expect(
      screen.getByRole("link", { name: /Preview the one-page résumé/ }),
    ).toHaveAttribute("href", RESUME_PDF);
    expect(screen.getByText(resumeMetaLine())).toBeInTheDocument();
  });

  it("draws the printer in Latin-only glyphs, every row 46 columns", () => {
    const { container } = render(<ReceiptSection />);
    const art = container.querySelector("[data-printer-art]")?.textContent;
    expect(art).toBeTruthy();
    // READY and PRINTING share one 8-column cell (stacked in a grid).
    for (const row of (art ?? "").replace("PRINTING", "").split("\n")) {
      expect(row).toHaveLength(46);
      // The site font is subset to Latin: no box-drawing fallbacks.
      expect(row).toMatch(/^[\x20-\x7e\u00b7]*$/);
    }
  });

  it("reveals the print button once hydrated", () => {
    render(<ReceiptSection />);
    expect(screen.getByRole("button", { name: "Print receipt" })).toBeVisible();
  });
});
