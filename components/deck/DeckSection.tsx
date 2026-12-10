import type { CSSProperties } from "react";
import type { Achievement, Certification, Project } from "@/content/schema";
import { ARCHETYPE, toCards, type DeckCard } from "./deck";
import { DeckIsland } from "./DeckIsland";
import styles from "./deck.module.css";

const tone = (card: DeckCard) =>
  ({ "--tone": `var(--tone-${card.tone})` }) as CSSProperties;

function ListItem({ card }: { card: DeckCard }) {
  return (
    <li className={styles.listItem} style={tone(card)}>
      <span className={styles.listNumeral} aria-hidden="true">
        {card.numeral}
      </span>
      <div>
        <p className={styles.listKind}>{ARCHETYPE[card.kind].toLowerCase()}</p>
        <h3 className={styles.listTitle}>{card.title}</h3>
        {card.kind === "project" ? (
          <>
            {card.tagline ? <p>{card.tagline}</p> : null}
            {card.numbers.length ? (
              <p className={styles.listMeta}>
                {card.numbers.map((n) => `${n.value} ${n.label}`).join(" · ")}
              </p>
            ) : null}
            {card.links.map((link) => (
              <a key={link.href} href={link.href} className={styles.listLink}>
                {link.label} <span aria-hidden="true">↗</span>
              </a>
            ))}
          </>
        ) : card.kind === "achievement" ? (
          <p>
            {card.result} · {card.organiser}
            {card.project ? ` · with ${card.project}` : ""}
            {card.when ? ` · ${card.when}` : ""}
          </p>
        ) : (
          <p>
            {card.issuer}
            {card.when ? ` · ${card.when}` : ""}
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * The deck of projects, achievements and certificates. Server-rendered as a
 * plain list; the interactive deck loads once the section is on screen.
 */
export function DeckSection({
  projects,
  achievements,
  certifications,
  related,
}: {
  projects: Project[];
  achievements: Achievement[];
  certifications: Certification[];
  /** Where achievement project slugs are looked up; defaults to `projects`. */
  related?: Project[];
}) {
  const cards = toCards(projects, achievements, certifications, related);
  return (
    <div className={styles.deck} data-deck>
      <DeckIsland cards={cards}>
        <ol role="list" className={styles.list} aria-label="The deck">
          {cards.map((card) => (
            <ListItem key={card.id} card={card} />
          ))}
        </ol>
      </DeckIsland>
    </div>
  );
}
