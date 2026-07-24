import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "localhost:3001";
  const protocol = requestHeaders.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  const base = new URL(`${protocol}://${host}`);

  return {
    metadataBase: base,
    title: "NIM Dare — Challenge friends. Win NIM.",
    description: "Create a dare, fund the reward, and challenge your friends. Winners get paid in NIM.",
    openGraph: {
      title: "NIM Dare",
      description: "Challenge friends. Win NIM. Keep the chain alive.",
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "NIM Dare social challenge app" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "NIM Dare",
      description: "Challenge friends. Win NIM. Keep the chain alive.",
      images: ["/og.png"],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
