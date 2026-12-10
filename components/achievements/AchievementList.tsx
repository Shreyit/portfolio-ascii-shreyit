import { formatPeriod } from "@/components/ActivityList";
import type { Achievement, Project } from "@/content/schema";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import styles from "./AchievementList.module.css";
import { TrophyIsland } from "./TrophyIsland";
import { TROPHY_COLS, TROPHY_ROWS, createTrophyScene } from "./trophy-scene";

/** The trophy's static frame (no-JS and reduced-motion view). */
function staticTrophy(): string {
  const grid = new AsciiGrid(TROPHY_COLS, TROPHY_ROWS);
  createTrophyScene().staticFrame(grid);
  return grid.toPlainText();
}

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
            <TrophyIsland>
              <pre className={styles.trophy}>{staticTrophy()}</pre>
            </TrophyIsland>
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
