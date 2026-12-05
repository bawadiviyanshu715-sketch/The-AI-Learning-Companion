import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TraceCraft AI — Think. Trace. Understand.",
  description:
    "Socratic Binary Search tutoring system with deterministic guardrails, live trace visualization, and evidence-based assessment.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <a
          href="#workspace-main"
          className="visually-hidden focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-slate-900 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          Skip to workspace
        </a>
        {children}
      </body>
    </html>
  );
}
