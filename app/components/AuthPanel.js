"use client";
import { useRouter } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import styles from "../page.module.css";

export default function AuthPanel() {
  const router=useRouter()
  const { data: session, status } = useSession();
  const accountInitial = (session?.user?.name || session?.user?.email || "T").charAt(0);

  if (status === "loading") {
    return (
      <section className={styles.authPanel} aria-label="Authentication status">
        <div className={styles.kicker}>TalkTi&apos;s</div>
        <div className={styles.panelHeader}>
          <h1>Checking your session</h1>
          <p>Getting your account ready.</p>
        </div>
        <div className={styles.skeletonStack} aria-hidden="true">
          <span />
          <span />
        </div>
      </section>
    );
  }

  if (status === "authenticated") {
    return (
      <section className={styles.authPanel} aria-label="Signed in account">
        <div className={styles.kicker}>TalkTi&apos;s</div>
        <div className={styles.panelHeader}>
          <h1>Welcome back{session.user?.name ? `, ${session.user.name}` : ""}</h1>
          <p>You are signed in and ready to continue.</p>
        </div>
        <div className={styles.accountCard}>
          <div className={styles.avatarFallback} aria-hidden="true">
            {accountInitial}
          </div>
          <div>
            <strong>{session.user?.name || "Signed in"}</strong>
            {session.user?.email ? <span>{session.user.email}</span> : null}
          </div>
        </div>
        <button className={`${styles.secondaryButton}`} type="button" onClick={() => {router.push("/Connections")}}>
          Spill the ti!
        </button>
        <button className={styles.secondaryButton} type="button" onClick={() => signOut()}>
          Sign out
        </button>
      </section>
    );
  }

  return (
    <section className={styles.authPanel} aria-label="Sign in">
      <div className={styles.kicker}>TalkTi&apos;s</div>
      <div className={styles.panelHeader}>
        <h1>Sign in to start talking</h1>
        <p>Use your Google or GitHub account to enter your workspace.</p>
      </div>
      <div className={styles.authActions}>
        <button className={styles.providerButton} type="button" onClick={() => signIn("google")}>
          <span className={styles.providerMark}>G</span>
          Continue with Google
        </button>
        <button className={styles.providerButton} type="button" onClick={() => signIn("github")}>
          <span className={styles.providerMark}>GH</span>
          Continue with GitHub
        </button>
      </div>
      <p className={styles.footerNote}>New accounts are created automatically on first sign-in.</p>
    </section>
  );
}
