"use client";

import { Menu } from "@base-ui/react/menu";
import { cn } from "cn";
import Link from "next/link";
import { usePathname } from "next/navigation";

const primaryLinks = [
  { href: "/dashboard", label: "今日" },
  { href: "/review", label: "复习" },
] as const;

const secondaryLinks = [
  { href: "/algorithm", label: "算法" },
  { href: "/knowledge", label: "八股" },
  { href: "/progress", label: "进度" },
  { href: "/settings", label: "设置" },
] as const;

const navControl = "relative inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring sm:px-3";
const activeStyle = "bg-brand/12 font-semibold text-primary";
const idleStyle = "text-muted-foreground hover:bg-muted hover:text-foreground";
const menuItemStyle = "flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm outline-none data-highlighted:bg-muted";

export function AppNavigation() {
  const pathname = usePathname();

  if (pathname === "/" || pathname.startsWith("/login") || pathname.startsWith("/auth")) {
    return null;
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const secondaryActive = secondaryLinks.some((link) => isActive(link.href));

  function toggleTheme() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    try {
      window.localStorage.setItem("offerpilot:theme", next ? "dark" : "light");
    } catch {
      // Keep the current page theme when browser storage is unavailable.
    }
  }

  return (
    <header className="training-surface sticky top-0 z-50 border-b border-border/70 bg-background/95 pt-[env(safe-area-inset-top)] text-foreground backdrop-blur supports-backdrop-filter:bg-background/85">
      <a className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:left-3 focus:top-3" href="#main-content">
        跳到主要内容
      </a>
      <div className="mx-auto flex min-h-15 w-full max-w-6xl items-center justify-between gap-2 pr-[max(var(--nav-gutter),env(safe-area-inset-right))] pl-[max(var(--nav-gutter),env(safe-area-inset-left))] [--nav-gutter:0.75rem] sm:justify-start sm:gap-5 sm:[--nav-gutter:1.5rem]">
        <Link className="brand-mark flex shrink-0 items-center gap-2 rounded-sm text-lg focus-visible:outline-2 focus-visible:outline-ring" href="/dashboard">
          <span aria-hidden="true" className="size-2.5 rounded-full bg-brand" />
          OfferPilot
        </Link>
        <nav aria-label="主要导航" className="flex items-center gap-0.5 sm:gap-1">
          {[...primaryLinks, ...secondaryLinks].map((link) => {
            const active = isActive(link.href);
            const secondary = secondaryLinks.some((item) => item.href === link.href);
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={cn(navControl, active ? activeStyle : idleStyle, secondary && "hidden sm:inline-flex")}
                href={link.href}
                key={link.href}
              >
                {link.label}
              </Link>
            );
          })}
          <Menu.Root key={pathname} modal={false}>
            <Menu.Trigger className={cn(navControl, secondaryActive ? activeStyle : idleStyle, "gap-2 sm:hidden")}>
              更多
              <span aria-hidden="true" className="mb-0.5 size-1.5 rotate-45 border-r border-b border-current" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" className="z-60 sm:hidden" sideOffset={8}>
                <Menu.Popup className="training-surface w-44 rounded-xl border bg-card p-1 text-foreground shadow-lg outline-none">
                  {secondaryLinks.map((link) => (
                    <Menu.LinkItem
                      aria-current={isActive(link.href) ? "page" : undefined}
                      className={cn(menuItemStyle, isActive(link.href) && activeStyle)}
                      closeOnClick
                      key={link.href}
                      render={<Link href={link.href} />}
                    >
                      {link.label}
                    </Menu.LinkItem>
                  ))}
                  <Menu.Separator className="my-1 border-t" />
                  <Menu.Item className={menuItemStyle} onClick={toggleTheme}>切换颜色模式</Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </nav>
        <button
          aria-label="切换颜色模式"
          className="ml-auto hidden size-11 shrink-0 items-center justify-center rounded-full border bg-card text-base transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
          onClick={toggleTheme}
          type="button"
        >
          <span aria-hidden="true">◐</span>
        </button>
      </div>
    </header>
  );
}
