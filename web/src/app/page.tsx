const REPOSITORY_URL = "https://github.com/FritzDev/web3-resume";

export default function HomePage() {
  return (
    <div className="placeholder">
      <main className="placeholder-card">
        <p className="placeholder-eyebrow">François Grignon</p>
        <h1 className="placeholder-title">Portfolio under construction</h1>
        <p className="placeholder-role">Backend &amp; Blockchain Engineer</p>
        <p className="placeholder-lead">
          The full résumé, in English and French, and the Proof of Visit are on their way. The plan
          and the design kit are already public in the repository.
        </p>
        <a className="btn btn-primary" href={REPOSITORY_URL} rel="noreferrer">
          Follow the project on GitHub
        </a>
      </main>
      <footer className="placeholder-footer">
        <p>François Grignon</p>
        <p>Portions © 2025 Reown, Inc. All Rights Reserved.</p>
      </footer>
    </div>
  );
}
