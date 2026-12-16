import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QA Control Room",
  description: "Observable Jira to Playwright agent workflow demo",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
