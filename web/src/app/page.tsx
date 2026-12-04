const REPOSITORY_URL = "https://github.com/FritzDev/web3-resume";

export default function HomePage() {
  return (
    <div className="page">
      <main className="card">
        <p className="eyebrow">web3-resume</p>
        <h1>Portfolio under construction</h1>
        <p className="lead">
          The full resume, its English and French versions, and the Proof of Visit are on their way.
          The plan and the design kit are already public in the repository.
        </p>
        <a className="button" href={REPOSITORY_URL} rel="noreferrer">
          Follow the project on GitHub
        </a>
      </main>
      <footer className="footer">
        <p>Portions © 2025 Reown, Inc. All Rights Reserved.</p>
      </footer>
    </div>
  );
}
