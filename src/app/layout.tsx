import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Prowider - lead dispatch",
  description: "Enquiry intake, automatic lead distribution and provider dashboards for Prowider.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <header className="site-header">
          <div className="shell header-inner">
            <a className="brand" href="/">
              <span>Prowider</span>
              <span className="brand-note">lead dispatch</span>
            </a>
            <nav className="site-nav">
              <a href="/request-service">Request a service</a>
              <a href="/dashboard">Provider dashboard</a>
              <a href="/test-tools">Test tools</a>
            </nav>
          </div>
        </header>
        <main className="shell">{children}</main>
        <footer className="site-footer">
          <div className="shell">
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
