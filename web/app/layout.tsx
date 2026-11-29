// Root HTML layout: loads the stylesheets in cascade order (tokens → presentation) and applies the
// saved light/dark theme before first paint. No API data.
import type { Metadata } from "next";
import { Bricolage_Grotesque, IBM_Plex_Sans } from "next/font/google";
import "./tokens.css";
import "./base.css";
import "./layout.css";
import "./components.css";
import "./research-controls.css";
import "./presentation.css";
import "./research-desk.css";
import { THEME_INIT_SCRIPT } from "./theme-config";

const display = Bricolage_Grotesque({ display: "swap", subsets: ["latin"], variable: "--font-bricolage" });
const body = IBM_Plex_Sans({ display: "swap", subsets: ["latin"], variable: "--font-ibm-plex" });

export const metadata: Metadata = {
  title: "Market Events · Investment desk",
  description: "Compare Indian equities, explore five-session price estimates, and inspect the evidence behind each result.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${display.variable} ${body.variable}`} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head><body>{children}</body></html>;
}
