import styles from "./page.module.css";

const checks = [
  { label: "Story context", value: "Captured", state: "ready" },
  { label: "Acceptance criteria", value: "3 scenarios", state: "ready" },
  { label: "Automation coverage", value: "1 missing", state: "attention" },
];

export default function Home() {
  return (
    <main className={styles.shell}>
      <nav className={styles.nav} aria-label="Primary navigation">
        <div className={styles.brand}><span className={styles.brandMark}>Q</span><span>QA Control Room</span></div>
        <div className={styles.navMeta}><span className={styles.liveDot} />Jira automation demo <span className={styles.separator}>/</span> SCRUM</div>
      </nav>

      <section className={styles.hero}>
        <div className={styles.eyebrow}>RELEASE READINESS <span>•</span> SPRINT 01</div>
        <h1>Ship with evidence,<br /><em>not assumptions.</em></h1>
        <p className={styles.lede}>A small control room for the agent workflow: refine the story, find the gaps, and make the evidence executable.</p>
        <div className={styles.heroActions}>
          <a className={styles.primaryButton} href="#coverage">View coverage <span>↘</span></a>
          <span className={styles.updated}>Last synced <strong>just now</strong></span>
        </div>
      </section>

      <section className={styles.dashboard} id="coverage" aria-labelledby="dashboard-title">
        <div className={styles.sectionHeader}><div><p className={styles.kicker}>CURRENT STORY</p><h2 id="dashboard-title">Account recovery</h2></div><span className={styles.statusPill}>IN PROGRESS</span></div>
        <div className={styles.storyGrid}>
          <article className={styles.storyCard}>
            <p className={styles.cardLabel}>SCRUM-2 <span>·</span> Story</p>
            <h3>As a customer, I want to recover my account securely.</h3>
            <p className={styles.cardCopy}>The recovery flow should guide a locked-out customer from email request to a confirmed password reset, without revealing whether an account exists.</p>
            <div className={styles.agentNote}><span className={styles.agentIcon}>✦</span><div><strong>Refinement Bot</strong><p>Description enriched from 2 comments</p></div><span className={styles.check}>✓</span></div>
          </article>
          <article className={styles.coverageCard}>
            <div className={styles.coverageTop}><p className={styles.cardLabel}>AUTOMATION COVERAGE</p><span className={styles.coverageScore}>67%</span></div>
            <div className={styles.progress}><span /></div>
            <div className={styles.checkList}>{checks.map((check) => <div className={styles.checkRow} key={check.label}><span className={`${styles.checkBullet} ${styles[check.state]}`}>{check.state === "ready" ? "✓" : "!"}</span><span>{check.label}</span><strong>{check.value}</strong></div>)}</div>
          </article>
        </div>
      </section>

      <section className={styles.pipeline} aria-labelledby="pipeline-title">
        <div className={styles.sectionHeader}><div><p className={styles.kicker}>THE HANDOFF</p><h2 id="pipeline-title">Three agents, one trail</h2></div><span className={styles.muted}>Triggered by Jira state</span></div>
        <div className={styles.pipelineGrid}>
          <div className={`${styles.agentStep} ${styles.done}`}><span className={styles.stepNumber}>01</span><div className={styles.stepIcon}>✦</div><h3>Refine</h3><p>Turns context and comments into a testable story.</p><span className={styles.stepState}>Complete</span></div>
          <div className={styles.connector} />
          <div className={`${styles.agentStep} ${styles.active}`}><span className={styles.stepNumber}>02</span><div className={styles.stepIcon}>⌁</div><h3>Discover</h3><p>Maps acceptance criteria against existing coverage.</p><span className={styles.stepState}>Analyzing now</span></div>
          <div className={styles.connector} />
          <div className={styles.agentStep}><span className={styles.stepNumber}>03</span><div className={styles.stepIcon}>⌘</div><h3>Author</h3><p>Writes the missing Playwright evidence and runs it.</p><span className={styles.stepState}>Waiting</span></div>
        </div>
      </section>
      <footer className={styles.footer}><span>QA CONTROL ROOM</span><span>Local demo environment · Built for observable workflows</span></footer>
    </main>
  );
}
