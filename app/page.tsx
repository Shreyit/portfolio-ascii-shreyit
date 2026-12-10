import { ActivityList } from "@/components/ActivityList";
import { HeroHeading } from "@/components/HeroHeading";
import { DeckSection } from "@/components/deck/DeckSection";
import { ProjectShowcase } from "@/components/projects/ProjectShowcase";
import { AchievementList } from "@/components/achievements/AchievementList";
import { ReceiptSection } from "@/components/receipt/ReceiptSection";
import { PressSection } from "@/components/press/PressSection";
import { HeroArt } from "@/components/hero/HeroArt";
import { PortraitArt } from "@/components/hero/PortraitArt";
import { HeroCards } from "@/components/hero/HeroCards";
import { InfraSection } from "@/components/infra/InfraSection";
import { MapSection } from "@/components/map/MapSection";
import { MlSection } from "@/components/ml/MlSection";
import { SkillsSection } from "@/components/console/SkillsSection";
import { ResearchSection } from "@/components/research/ResearchSection";
import { SceneInterlude } from "@/components/scenes/SceneInterlude";
import { SqlSection } from "@/components/sql/SqlSection";
import { Terminal } from "@/components/terminal/Terminal";
import { runCommand } from "@/components/terminal/commands";
import type { TerminalData } from "@/components/terminal/types";
import {
  certifications,
  education,
  experience,
  achievements,
  extracurriculars,
  profile,
  projects,
  research,
  showcaseProjects,
  skills,
} from "@/content";

// Public (reviewed) content only — this is serialised into the page.
const terminalData: TerminalData = {
  profile,
  education,
  experience,
  projects,
  research,
  skills,
  extracurriculars,
  certifications,
};

const intro = [
  ...runCommand("neofetch", { data: terminalData, history: [] }).lines,
  [],
  [
    { text: "type ", tone: "muted" as const },
    { text: "help", cmd: "help", tone: "accent" as const },
    { text: " or click a highlighted word. press ", tone: "muted" as const },
    { text: "/", tone: "accent" as const },
    { text: " to focus.", tone: "muted" as const },
  ],
];

export default function Home() {
  return (
    <>
      <div className="hero-top">
        <div className="hero-text">
          <HeroArt />
          <HeroHeading />
          <p className="tagline" data-scramble>
            {profile.degree} · {profile.institution}
          </p>
        </div>
        <div className="hero-stage">
          <PortraitArt />
          <HeroCards />
        </div>
      </div>

      <Terminal data={terminalData} intro={intro} />

      <SceneInterlude id="lighthouse" />

      <ResearchSection />

      <SceneInterlude id="aurora" />

      <MapSection />

      <SceneInterlude id="currents" />

      <SqlSection data={terminalData} />

      <SceneInterlude id="rain" />

      <MlSection />

      <SceneInterlude id="reef" />

      <InfraSection />

      <SceneInterlude id="campfire" />

      <SkillsSection />

      <section className="content-section" aria-labelledby="projects-heading">
        <h2 id="projects-heading">Selected projects</h2>
        <DeckSection
          projects={showcaseProjects()}
          achievements={achievements}
          certifications={certifications}
          related={projects}
        />
        <ProjectShowcase projects={showcaseProjects()} />
      </section>

      <SceneInterlude id="pond" />

      <section className="content-section" aria-labelledby="activities-heading">
        <h2 id="activities-heading">Leadership &amp; activities</h2>
        <ActivityList entries={extracurriculars} />
      </section>

      <section
        className="content-section"
        aria-labelledby="achievements-heading"
      >
        <h2 id="achievements-heading">Achievements</h2>
        <AchievementList entries={achievements} projects={projects} />
      </section>

      <ReceiptSection />

      <PressSection />
    </>
  );
}
