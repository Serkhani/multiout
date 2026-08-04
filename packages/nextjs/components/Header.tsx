"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hardhat } from "viem/chains";
import { ArrowPathIcon, Bars3Icon, BugAntIcon, ShieldCheckIcon } from "@heroicons/react/24/outline";
import { FaucetButton, RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";
import { useOutsideClick, useTargetNetwork } from "~~/hooks/scaffold-eth";

type HeaderMenuLink = {
  label: string;
  href: string;
  icon?: React.ReactNode;
};

export const menuLinks: HeaderMenuLink[] = [
  {
    label: "Mixer",
    href: "/mixer",
    icon: <ArrowPathIcon className="h-4 w-4 animate-spin-slow text-primary" />,
  },
  {
    label: "Debug Contracts",
    href: "/debug",
    icon: <BugAntIcon className="h-4 w-4 opacity-70" />,
  },
];

export const HeaderMenuLinks = () => {
  const pathname = usePathname();

  return (
    <>
      {menuLinks.map(({ label, href, icon }) => {
        const isActive = pathname === href || (href === "/mixer" && pathname === "/");
        return (
          <li key={href} className="h-full">
            <Link
              href={href}
              passHref
              className={`${
                isActive
                  ? "bg-primary/10 text-primary font-bold border-b-2 border-primary glow-mint-sm"
                  : "text-base-content/70 hover:text-base-content hover:bg-base-300/40"
              } h-full px-4 text-sm gap-2 flex items-center whitespace-nowrap transition-all duration-200`}
            >
              {icon}
              <span>{label}</span>
            </Link>
          </li>
        );
      })}
    </>
  );
};

/**
 * Site header with Tornado Cash privacy dApp styling
 */
export const Header = () => {
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;

  const burgerMenuRef = useRef<HTMLDetailsElement>(null);
  useOutsideClick(burgerMenuRef, () => {
    burgerMenuRef?.current?.removeAttribute("open");
  });

  return (
    <div className="sticky lg:static top-0 navbar bg-base-100/90 backdrop-blur-md min-h-16 shrink-0 justify-between z-20 border-b border-base-300/60 px-4">
      <div className="navbar-start w-auto self-stretch flex items-center gap-2">
        <details className="dropdown" ref={burgerMenuRef}>
          <summary className="btn btn-ghost lg:hidden hover:bg-transparent p-2">
            <Bars3Icon className="h-6 w-6 text-primary" />
          </summary>
          <ul
            className="menu menu-compact dropdown-content mt-3 p-2 shadow-2xl bg-base-100/95 backdrop-blur-lg rounded-xl border border-base-300 w-52 z-30"
            onClick={() => {
              burgerMenuRef?.current?.removeAttribute("open");
            }}
          >
            <HeaderMenuLinks />
          </ul>
        </details>

        {/* Tornado Cash Inspired Cyclone Logo & Branding */}
        <Link href="/mixer" passHref className="flex items-center gap-3 mr-6 shrink-0 group">
          <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-primary/30 to-secondary/10 border border-primary/40 glow-mint-sm group-hover:scale-105 transition-transform duration-200">
            <div className="absolute inset-0 rounded-xl bg-primary/10 animate-pulse" />
            <svg
              viewBox="0 0 24 24"
              className="w-6 h-6 text-primary stroke-current fill-none stroke-[2] animate-[spin_10s_linear_infinite]"
            >
              <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
              <circle cx="12" cy="12" r="4" className="stroke-primary fill-primary/20" />
            </svg>
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold tracking-wider text-base text-base-content group-hover:text-primary transition-colors">
                TORNADO<span className="text-primary font-black ml-0.5">ZK</span>
              </span>
              <span className="badge badge-xs badge-success text-[10px] uppercase font-bold tracking-widest px-1.5 py-0.5">
                v2.0
              </span>
            </div>
            <span className="text-[11px] font-mono text-base-content/50 tracking-tight flex items-center gap-1">
              <ShieldCheckIcon className="w-3 h-3 text-primary inline" /> Non-Custodial Privacy
            </span>
          </div>
        </Link>

        <ul className="hidden lg:flex lg:flex-nowrap h-full m-0 p-0 list-none">
          <HeaderMenuLinks />
        </ul>
      </div>

      <div className="navbar-end grow flex items-center justify-end gap-3">
        <RainbowKitCustomConnectButton />
        {isLocalNetwork && <FaucetButton />}
      </div>
    </div>
  );
};
