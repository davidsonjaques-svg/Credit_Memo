import type { Metadata } from "next";
import "@fontsource/carlito/400.css";
import "@fontsource/carlito/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Your deal · ScaleForce Capital",
  description: "Where your funding deal stands",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const privacy = process.env.PRIVACY_URL;
  return (
    <html lang="en-ZA" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">
        <div className="flex flex-1 flex-col">{children}</div>
        <footer className="px-5 py-6 text-center text-sm text-muted">
          ScaleForce Capital (Pty) Ltd. Private and confidential.
          {privacy ? <> <a href={privacy} className="underline underline-offset-2">Privacy notice</a></> : null}
        </footer>
      </body>
    </html>
  );
}
