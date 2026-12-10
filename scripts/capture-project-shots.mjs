#!/usr/bin/env node
// After capturing, the site serves 1200px WebP copies:
//   for f in public/projects/*.{jpg,png}; do magick "$f" -resize 1200x\> -quality 78 "${f%.*}.webp"; done
/**
 * Captures landing-page screenshots of the live project sites and stages the
 * supporting figure used by the projects section.
 *
 * Usage: node scripts/capture-project-shots.mjs
 */

import { mkdir, copyFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const outDir = path.join(repoRoot, "public", "projects");

const VIEWPORT = { width: 1440, height: 900 };
const SETTLE_MS = 2500;
const JPEG_QUALITY = 82;

const PROJECTS = [
  { slug: "nyc-taxi-ml", url: "https://nyc-taxi-ml.vercel.app/" },
  {
    slug: "nainital-tourism-vulnerability-dashboard",
    url: "https://dashboard-vulnarbility-tourism.vercel.app",
  },
  {
    slug: "egypt-co2-dashboard",
    url: "https://emission-analysis-dashboard.vercel.app",
  },
  { slug: "blitz-4-0", url: "https://blitz-landing-theta.vercel.app" },
  { slug: "sankhya", url: "https://sankhya-timeline.vercel.app" },
];

const FIGURE_SRC =
  "/Users/shreyitsinha/code/chromolaena-invasion-frontier/outputs/india/report_figures/fig04_habitat_suitability.png";
const FIGURE_DEST = path.join(outDir, "habitat-suitability.png");
const MAX_FIGURE_WIDTH = 1600;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });

async function capture(page, { slug, url }) {
  const dest = path.join(outDir, `${slug}.jpg`);
  await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
  await sleep(SETTLE_MS);
  await page.screenshot({
    path: dest,
    type: "jpeg",
    quality: JPEG_QUALITY,
    fullPage: false,
  });
  return dest;
}

async function copyFigure() {
  await copyFile(FIGURE_SRC, FIGURE_DEST);

  const { stdout } = await run("sips", ["-g", "pixelWidth", FIGURE_DEST]);
  const width = Number(stdout.match(/pixelWidth:\s*(\d+)/)?.[1]);

  if (Number.isFinite(width) && width > MAX_FIGURE_WIDTH) {
    await run("sips", [
      "--resampleWidth",
      String(MAX_FIGURE_WIDTH),
      FIGURE_DEST,
    ]);
    console.log(
      `Resized habitat-suitability.png: ${width}px -> ${MAX_FIGURE_WIDTH}px`,
    );
  } else {
    console.log(`habitat-suitability.png kept at ${width}px wide`);
  }

  return FIGURE_DEST;
}

async function main() {
  await mkdir(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const failures = [];

  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    for (const project of PROJECTS) {
      try {
        const dest = await capture(page, project);
        console.log(`OK   ${project.slug} -> ${path.relative(repoRoot, dest)}`);
      } catch (error) {
        failures.push(project.slug);
        console.error(
          `FAIL ${project.slug} (${project.url}): ${error.message}`,
        );
      }
    }

    await context.close();
  } finally {
    await browser.close();
  }

  try {
    await copyFigure();
  } catch (error) {
    console.error(`FAIL habitat-suitability figure: ${error.message}`);
  }

  if (failures.length > 0) {
    console.warn(
      `\nCompleted with ${failures.length} failure(s): ${failures.join(", ")}`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
