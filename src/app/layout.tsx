import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prowider - lead distribution",
  description: "Enquiry intake, automatic lead distribution and provider dashboards for Prowider.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="wrap header-inner">
            <a className="brand" href="/">
              Prowider
            </a>
            <nav className="site-nav">
              <a href="/request-service">Request a service</a>
              <a href="/dashboard">Provider dashboard</a>
              <a href="/test-tools">Test tools</a>
            </nav>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="site-footer">
          <div className="wrap">
            <p>
              Prowider demo build for the Full Stack Developer internship assignment. Data lives in
              PostgreSQL; the allocation rules, quotas and rotation state are all stored in the database.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
