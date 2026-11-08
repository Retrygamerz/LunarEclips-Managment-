import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blockwarden | SMP control room",
  description: "Configure and operate your Minecraft SMP Discord community."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
