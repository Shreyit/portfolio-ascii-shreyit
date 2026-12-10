import { formatPeriod } from "@/components/ActivityList";
import type { Achievement, Project } from "@/content/schema";
import styles from "./AchievementList.module.css";

// A small ASCII trophy, drawn once for every card.
const TROPHY = [" ___ ", "(   )", " \\_/ ", "  |  ", " [_] "].join("\n");

export function AchievementList({
  entries,
  projects,
}: {
  entries: Achievement[];
  projects: Project[];
}) {
  return (
    <ul role="list" className={styles.list}>
      {entries.map((entry) => {
        const project = projects.find((p) => p.slug === entry.projectSlug);
        const link = project?.links.live ?? project?.links.repo ?? null;
        return (
          <li key={entry.slug} className={`spot ${styles.card}`} data-reveal>
            <pre className={styles.trophy} aria-hidden="true">
              {TROPHY}
            </pre>
            <div className={styles.body}>
              <p className={styles.result}>
                {entry.result} <span>· {formatPeriod(entry.period)}</span>
              </p>
              <h3 className={styles.event}>
                {entry.event}
                <span className={styles.organiser}> by {entry.organiser}</span>
              </h3>
              {project ? (
                <p className={styles.project}>with {project.title}</p>
              ) : null}
              <ul className={styles.details}>
                {entry.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              {link ? (
                <a className={styles.link} href={link}>
                  {project?.links.live
                    ? "Open the dashboard"
                    : "View repository"}{" "}
                  <span aria-hidden="true">↗</span>
                </a>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
