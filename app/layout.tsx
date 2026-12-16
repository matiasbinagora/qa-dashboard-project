import "@fontsource-variable/dm-sans";
import "./globals.css";

export const metadata = { title: "My tasks · Daymark", description: "A shared task list for the team." };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
