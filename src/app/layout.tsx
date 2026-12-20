import type { Metadata } from "next";
import { Fraunces, Inter, Outfit } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit" });
const fraunces = Fraunces({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-fraunces" });

export const metadata: Metadata = {
  title: "DHARTI — Smart Agricultural Equipment Rental Management System",
  description: "Empowering Farmers. Optimizing Machinery. Ensuring Fair Access. Serving 1,200 farmers across 40 villages near Indore.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} ${fraunces.variable}`}>
      <body className="font-sans antialiased bg-cream-100 text-charcoal-900 min-h-screen">
        {children}
      </body>
    </html>
  );
}
