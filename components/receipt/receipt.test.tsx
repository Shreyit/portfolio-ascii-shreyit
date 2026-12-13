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
import {
  ART_H,
  ART_W,
  CARRIAGE_TRAVEL,
  INKS,
  LCD,
  SLOT_X0,
  SLOT_X1,
  SLOT_Y,
  WELL_X0,
  WELL_X1,
  printerArt,
  textWidth,
  type Layer,
} from "./printer-art";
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

/** Every pixel a layer's paths cover, as "x,y" -> ink. */
function pixels(layer: Layer): Map<string, string> {
  const out = new Map<string, string>();
  for (const { ink, d } of layer.paths) {
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
      for (let i = 0; i < w; i++) out.set(`${x + i},${y}`, ink);
    }
  }
  return out;
}

describe("printer art", () => {
  const art = printerArt();

  it("only emits whole-pixel runs inside the grid", () => {
    for (const layer of [
      art.base,
      art.carriage,
      art.led,
      art.ready,
      art.busy,
    ]) {
      for (const { ink, d } of layer.paths) {
        expect(INKS).toContain(ink);
        expect(d).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
      }
      for (const key of pixels(layer).keys()) {
        const [x = -1, y = -1] = key.split(",").map(Number);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(ART_W);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThan(ART_H);
      }
    }
  });

  it("merges runs: one path per ink", () => {
    const inks = art.base.paths.map((p) => p.ink);
    expect(new Set(inks).size).toBe(inks.length);
  });

  it("lines the output slot up with the 40-column paper slot", () => {
    // 46 columns over ART_W pixels: half a column per pixel, slot at 3ch.
    expect(ART_W).toBe(92);
    expect(SLOT_X0 / 2).toBe(3);
    expect((SLOT_X1 - SLOT_X0) / 2).toBe(40);
    const base = pixels(art.base);
    for (let x = SLOT_X0; x < SLOT_X1; x++) {
      expect(base.get(`${x},${SLOT_Y}`)).toBe("slot");
    }
  });

  it("keeps the carriage inside the window across its whole sweep", () => {
    const xs = [...pixels(art.carriage).keys()].map((k) =>
      Number(k.split(",")[0]),
    );
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(WELL_X0);
    expect(Math.max(...xs) + CARRIAGE_TRAVEL).toBeLessThan(WELL_X1);
    expect(CARRIAGE_TRAVEL).toBeGreaterThan(40);
    // The four ink cartridges are there.
    const inks = new Set(art.carriage.paths.map((p) => p.ink));
    for (const ink of ["cyan", "magenta", "yellow", "black"]) {
      expect(inks).toContain(ink);
    }
  });

  it("fits READY and PRINTING on the LCD", () => {
    expect(textWidth("PRINTING")).toBeLessThanOrEqual(LCD.w - 2);
    for (const layer of [art.ready, art.busy]) {
      for (const key of pixels(layer).keys()) {
        const [x = -1, y = -1] = key.split(",").map(Number);
        expect(x).toBeGreaterThanOrEqual(LCD.x);
        expect(x).toBeLessThan(LCD.x + LCD.w);
        expect(y).toBeGreaterThanOrEqual(LCD.y);
        expect(y).toBeLessThan(LCD.y + LCD.h);
      }
    }
    expect(pixels(art.busy).size).toBeGreaterThan(pixels(art.ready).size);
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

  it("draws the printer as pixel art, not text", () => {
    const { container } = render(<ReceiptSection />);
    const svg = container.querySelector("svg[data-printer-art]");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("viewBox", `0 0 ${ART_W} ${ART_H}`);
    expect(svg).toHaveAttribute("shape-rendering", "crispEdges");
    // No glyphs at all: nothing can fall back to another font.
    expect(svg?.textContent).toBe("");
    expect(svg?.querySelectorAll("text")).toHaveLength(0);
    for (const part of ["carriage", "led", "ready", "busy", "feed"]) {
      const group = svg?.querySelector(`[data-part="${part}"]`);
      expect(group?.querySelectorAll("path").length).toBeGreaterThan(0);
    }
  });

  it("reveals the print button once hydrated", () => {
    render(<ReceiptSection />);
    expect(screen.getByRole("button", { name: "Print receipt" })).toBeVisible();
  });
});
