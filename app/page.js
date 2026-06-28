import Link from "next/link";
import AuthPanel from "./components/AuthPanel";
import styles from "./page.module.css";

export default function Home() {
  return (
    <div className={styles.page}>
      <main className={styles.shell}>
        <AuthPanel />
        <section className={styles.brandPanel} aria-label="TalkTi's logo">
          <div className={styles.logoMark} aria-hidden="true">
            Tt
          </div>
          <div className={styles.wordmark}>
            <span>Talk</span>
            <span>Ti&apos;s</span>
          </div>
          <p>Private conversations, clean rooms, quick starts.</p>
          <Link className={styles.brandAction} href="/createconnections">
            Create connection
          </Link>
        </section>
      </main>
    </div>
  );
}
