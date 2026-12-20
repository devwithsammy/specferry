import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";

export function SiteHeader() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" aria-label="Specferry home" className="rounded-md">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <a href="#how-it-works" className="hidden rounded-md px-3 py-2 text-graphite hover:text-ink sm:inline">
            How it works
          </a>
          <a href="#cli" className="rounded-md px-3 py-2 text-graphite hover:text-ink">
            CLI
          </a>
          <a href="#engine" className="hidden rounded-md px-3 py-2 text-graphite hover:text-ink md:inline">
            Engine
          </a>
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}
