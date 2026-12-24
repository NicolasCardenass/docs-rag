import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/standard.css";
import "@fontsource-variable/red-hat-mono";
import "./globals.css";
import { ApiStatus } from "@/components/api-status";
import { Mark } from "@/components/mark";

export const metadata: Metadata = {
  title: "Docs RAG",
  description: "Chat with your documents using retrieval-augmented generation.",
};

export const viewport: Viewport = { colorScheme: "light dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-project="docs-rag">
      <body className="flex min-h-dvh flex-col">
        {/* Mark, name and busbar: the same top in every project of the family. */}
        <header className="border-ink flex items-center gap-4 border-b-6 px-4 py-2">
          <span className="flex min-h-11 items-center gap-3">
            <Mark size={28} />
            <span className="title text-lg">Docs RAG</span>
          </span>
          <ApiStatus />
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
