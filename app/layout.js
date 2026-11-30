import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "Source-Governed RAG",
  description: "Answers from regulatory and internal compliance documents, tiered by the governance of their sources.",
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* Every page in one frame, so the nav stays in the same place from page to page. It grows with the window
            up to 1280 px (max-w-7xl), since a reviewer's Documents table has eight columns, and is centred on a wider
            window (mx-auto). w-full keeps it full width below that: auto margins stop a flex item stretching. */}
        <main className="mx-auto w-full max-w-7xl p-8">{children}</main>
      </body>
    </html>
  );
}
