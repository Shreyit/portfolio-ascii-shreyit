import type { CSSProperties } from "react";
import type { Tone } from "@/components/LabPanel";
import { formatPeriod } from "@/components/ActivityList";
import type { Pillar, Project } from "@/content/schema";
import styles from "./ProjectShowcase.module.css";

const PILLAR_LABELS: Record<Pillar, string> = {
  engineering: "Engineering",
  ai: "AI",
  "data-science": "Data science",
  research: "Research",
  sustainability: "Sustainability",
};

// One hue per showcase slot, in order, so the index strip and the rows agree.
const TONES: Tone[] = ["amber", "teal", "sky", "lime", "rose", "violet"];

// Tiny ASCII badges for the index cards, keyed by slug; a generic one else.
const BADGES: Record<string, string> = {
  "nyc-taxi-ml": "[=o=]",
  "nainital-tourism-vulnerability-dashboard": "[/^\\]",
  "egypt-co2-dashboard": "[▁▃▅]",
  "habitat-suitability": "[*^*]",
  "blitz-4-0": "[ ϟ ]",
  "rinn-microcredit-risk": "[◊₹◊]",
};

const toneStyle = (i: number) =>
  ({ "--tone": `var(--tone-${TONES[i % TONES.length]})` }) as CSSProperties;

function primaryLink(project: Project): { label: string; href: string } | null {
  if (project.links.repo)
    return { label: "View repository", href: project.links.repo };
  if (project.links.live)
    return { label: "Open live site", href: project.links.live };
  return project.cta;
}

/** The "Selected projects" index strip followed by one write-up per project. */
export function ProjectShowcase({ projects }: { projects: Project[] }) {
  return (
    <div className={styles.showcase}>
      <ul role="list" className={styles.index}>
        {projects.map((project, i) => (
          <li key={project.slug} style={toneStyle(i)}>
            <a
              className={`spot ${styles.indexCard}`}
              href={`#project-${project.slug}`}
            >
              <span className={styles.badge} aria-hidden="true">
                {BADGES[project.slug] ?? "[ · ]"}
              </span>
              <span className={styles.indexTitle}>
                {project.shortTitle ?? project.title}
              </span>
              <span className={styles.indexTagline}>{project.tagline}</span>
              <span className={styles.indexMore}>
                read more <span aria-hidden="true">↓</span>
              </span>
            </a>
          </li>
        ))}
      </ul>

      <ol className={styles.rows}>
        {projects.map((project, i) => {
          const link = primaryLink(project);
          const period = formatPeriod(project.period);
          return (
            <li
              key={project.slug}
              id={`project-${project.slug}`}
              className={styles.row}
              style={toneStyle(i)}
              data-reveal
            >
              <span className={styles.number}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className={styles.lead}>
                <h3 className={styles.title}>{project.title}</h3>
                <p className={styles.meta}>
                  {project.pillar.map((p) => PILLAR_LABELS[p]).join(" · ")}
                  {period ? ` · ${period}` : ""}
                </p>
                {project.summary ? (
                  <p className={styles.summary}>{project.summary}</p>
                ) : null}
                {project.image ? (
                  <figure className={styles.preview}>
                    <div className={styles.chrome} aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <code>
                        {project.links.live
                          ? project.links.live.replace(/^https:\/\//, "")
                          : project.slug}
                      </code>
                    </div>
                    <div className={styles.shot}>
                      {/* Pre-sized WebP, lazy: next/image would add its client runtime to the first-load bundle. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={project.image.src}
                        alt={project.image.alt}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                  </figure>
                ) : null}
              </div>
              <div className={styles.detail}>
                <ul className={styles.bullets}>
                  {project.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
                {project.stack.length > 0 ? (
                  <ul role="list" className={styles.chips} aria-label="Stack">
                    {project.stack.map((tech) => (
                      <li key={tech}>{tech}</li>
                    ))}
                  </ul>
                ) : null}
                <p className={styles.links}>
                  {link ? (
                    <a href={link.href}>
                      {link.label} <span aria-hidden="true">↗</span>
                    </a>
                  ) : (
                    <span className={styles.private}>repository private</span>
                  )}
                  {project.links.repo && project.links.live ? (
                    <a href={project.links.live}>
                      Live site <span aria-hidden="true">↗</span>
                    </a>
                  ) : null}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
