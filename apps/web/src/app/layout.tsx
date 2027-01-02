import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "../styles/themes.css";
import "../styles/mockup.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from 'sonner';
import FirebaseInit from '../components/FirebaseInit';

const jakarta = localFont({
  src: "./fonts/jakarta.woff2",
  variable: "--font-jakarta",
  weight: "400 800",
  style: "normal",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Dashboard LAZISNU",
    template: "%s · LAZISNU",
  },
  description:
    "Sistem manajemen zakat, infaq, dan sedekah LAZISNU — dashboard operasional untuk admin kecamatan, ranting, petugas, dan bendahara.",
  applicationName: "LAZISNU",
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://dashboard.lazisnu.org"
  ),
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    locale: "id_ID",
    siteName: "LAZISNU",
    title: "Dashboard LAZISNU",
    description:
      "Sistem manajemen zakat, infaq, dan sedekah LAZISNU.",
  },
  icons: {
    icon: "/lazisnu-tab.png",
    shortcut: "/lazisnu-tab.png",
    apple: "/lazisnu-tab.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${jakarta.variable} h-full antialiased`}
    >
      <head>
        {/* Anti-FOUC: terapkan mode terang/gelap sebelum paint (D-34 K-01).
            Nilai tema lama (15 tema) dinormalisasi aman ke light/dark. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var k='lazisnu-theme',s=localStorage.getItem(k),t=(s==='dark'||s==='light')?s:((window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light');document.documentElement.dataset.theme=t;if(s&&s!==t)localStorage.setItem(k,t);}catch(e){document.documentElement.dataset.theme='light';}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <FirebaseInit />
          {children}
        </ThemeProvider>
        <Toaster position="top-center" richColors expand={true} closeButton />
      </body>
    </html>
  );
}
