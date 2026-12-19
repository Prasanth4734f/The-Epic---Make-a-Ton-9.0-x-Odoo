import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dharti MVP — Agri Equipment Rental Management",
  description: "Digital backbone for Dharti Agri Rentals operations and finance",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
