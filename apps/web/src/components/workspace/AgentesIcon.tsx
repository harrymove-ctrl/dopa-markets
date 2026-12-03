import type { SVGAttributes } from "react";

export type AgentesIconName =
  | "home"
  | "approvals"
  | "threads"
  | "tasks"
  | "drive"
  | "team"
  | "wiki"
  | "routines"
  | "calendar"
  | "dashboards"
  | "compute"
  | "search"
  | "chevronDown"
  | "chevronRight"
  | "hash"
  | "lock"
  | "bell"
  | "sun"
  | "moon"
  | "send"
  | "plus"
  | "pin"
  | "settings"
  | "members"
  | "shield"
  | "check"
  | "close"
  | "sidebarLeft"
  | "external"
  | "more"
  | "download"
  | "sparkles"
  | "updates";

export function AgentesIcon({
  name,
  size = 16,
  ...rest
}: { name: AgentesIconName; size?: number } & Omit<SVGAttributes<SVGSVGElement>, "width" | "height">) {
  const common: SVGAttributes<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.65,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    ...rest,
  };

  switch (name) {
    case "home":
      return (
        <svg {...common}>
          <path d="M3.5 9.2 10 3.5l6.5 5.7v7a1 1 0 0 1-1 1h-3.8v-4.5H8.3v4.5H4.5a1 1 0 0 1-1-1z" />
        </svg>
      );
    case "approvals":
      return (
        <svg {...common}>
          <path d="M10 2.8 4.2 5.2v4.6c0 3.7 2.4 6.3 5.8 7.4 3.4-1.1 5.8-3.7 5.8-7.4V5.2z" />
          <path d="m7.4 10.2 1.8 1.8 3.6-3.8" />
        </svg>
      );
    case "threads":
      return (
        <svg {...common}>
          <path d="M4 5.5h12M4 10h9M4 14.5h6.5" />
          <circle cx="14.5" cy="14" r="2.2" />
        </svg>
      );
    case "tasks":
      return (
        <svg {...common}>
          <rect x="3.5" y="4" width="13" height="12" rx="2.2" />
          <path d="M7.5 4v12M12.5 4v12M7.5 10h9" />
        </svg>
      );
    case "drive":
      return (
        <svg {...common}>
          <path d="M3.5 6.2A1.7 1.7 0 0 1 5.2 4.5h3.2l1.6 1.8h4.8a1.7 1.7 0 0 1 1.7 1.7v6.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" />
        </svg>
      );
    case "team":
      return (
        <svg {...common}>
          <circle cx="7.5" cy="7.2" r="2.5" />
          <path d="M3.2 15.8c0-2.3 1.9-3.8 4.3-3.8s4.3 1.5 4.3 3.8" />
          <circle cx="13.8" cy="8.2" r="2" />
          <path d="M13 12.4c1.9.2 3.5 1.4 3.5 3.4" />
        </svg>
      );
    case "wiki":
      return (
        <svg {...common}>
          <path d="M4.5 4.2h4.2c1 0 1.8.8 1.8 1.8v10.2c-.6-.6-1.4-.9-2.3-.9H4.5z" />
          <path d="M15.5 4.2h-4.2c-1 0-1.8.8-1.8 1.8v10.2c.6-.6 1.4-.9 2.3-.9h3.7z" />
        </svg>
      );
    case "routines":
      return (
        <svg {...common}>
          <path d="M15.6 8.5A5.8 5.8 0 0 0 5.4 6.2" />
          <path d="M4.4 11.5A5.8 5.8 0 0 0 14.6 13.8" />
          <path d="M5.2 3.8v2.6h2.6M14.8 16.2v-2.6h-2.6" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="3.5" y="4.8" width="13" height="11.7" rx="2" />
          <path d="M6.8 3.2v2.5M13.2 3.2v2.5M3.5 8.5h13" />
        </svg>
      );
    case "dashboards":
      return (
        <svg {...common}>
          <path d="M4 15.5h12M6.2 15.5V10.5M10 15.5V5.8M13.8 15.5V8.4" />
        </svg>
      );
    case "compute":
      return (
        <svg {...common}>
          <rect x="3.5" y="4.5" width="13" height="5" rx="1.2" />
          <rect x="3.5" y="11" width="13" height="5" rx="1.2" />
          <circle cx="6.2" cy="7" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="6.2" cy="13.5" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="5.2" />
          <path d="m13 13 3.6 3.6" />
        </svg>
      );
    case "chevronDown":
      return (
        <svg {...common}>
          <path d="m5.5 7.8 4.5 4.5 4.5-4.5" />
        </svg>
      );
    case "chevronRight":
      return (
        <svg {...common}>
          <path d="m7.8 5.5 4.5 4.5-4.5 4.5" />
        </svg>
      );
    case "hash":
      return (
        <svg {...common}>
          <path d="M7.6 4 6 16M14 4l-1.6 12M4 8h12.5M3.5 12.5H16" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="5" y="9" width="10" height="7.5" rx="1.6" />
          <path d="M7.2 9V6.8a2.8 2.8 0 0 1 5.6 0V9" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M14.5 11.2V8.8a4.5 4.5 0 0 0-9 0v2.4l-1.3 2.5h11.6z" />
          <path d="M8.5 16a1.6 1.6 0 0 0 3 0" />
        </svg>
      );
    case "sun":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="3.4" />
          <path d="M10 2.5v1.6M10 15.9v1.6M2.5 10h1.6M15.9 10h1.6M4.7 4.7l1.1 1.1M14.2 14.2l1.1 1.1M15.3 4.7l-1.1 1.1M5.8 14.2l-1.1 1.1" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M15.5 11.9A5.8 5.8 0 0 1 8.1 4.5a5.8 5.8 0 1 0 7.4 7.4z" />
        </svg>
      );
    case "send":
      return (
        <svg {...common}>
          <path d="M10 15V5M5.5 9.2 10 4.7l4.5 4.5" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <path d="M10 4.2v11.6M4.2 10h11.6" />
        </svg>
      );
    case "pin":
      return (
        <svg {...common}>
          <path d="m12.2 3.8 4 4-2.5 1.8-.4 3.4-2.2-2.2L6.5 15l-.8.5.5-.8 4.2-4.6-2.2-2.2 3.4-.4z" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="2.7" />
          <path d="M10 3.2v1.6M10 15.2v1.6M3.2 10h1.6M15.2 10h1.6M5.2 5.2l1.1 1.1M13.7 13.7l1.1 1.1M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1" />
        </svg>
      );
    case "members":
      return (
        <svg {...common}>
          <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2" />
          <path d="M12.2 4.2v11.6" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M10 2.8 4.2 5.2v4.6c0 3.7 2.4 6.3 5.8 7.4 3.4-1.1 5.8-3.7 5.8-7.4V5.2z" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="m5 10.5 3.3 3.3L15.2 6.8" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />
        </svg>
      );
    case "sidebarLeft":
      return (
        <svg {...common}>
          <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2" />
          <path d="M7.8 4.2v11.6" />
        </svg>
      );
    case "external":
      return (
        <svg {...common}>
          <path d="M11 4.5h4.5V9M15 5 9 11M8.5 5.5H5a1.2 1.2 0 0 0-1.2 1.2v8.3A1.2 1.2 0 0 0 5 16.2h8.3a1.2 1.2 0 0 0 1.2-1.2v-3.5" />
        </svg>
      );
    case "more":
      return (
        <svg {...common}>
          <circle cx="5.2" cy="10" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="10" cy="10" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="14.8" cy="10" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "download":
      return (
        <svg {...common}>
          <path d="M10 4v8.2M6.8 9.2 10 12.4l3.2-3.2M4.2 15.8h11.6" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...common}>
          <path d="m10 3.2 1.3 3.9 3.9 1.3-3.9 1.3L10 13.6l-1.3-3.9-3.9-1.3 3.9-1.3z" />
          <path d="M15.2 13.2v2.4M14 14.4h2.4" />
        </svg>
      );
    case "updates":
      return (
        <svg {...common}>
          <path d="M4.2 6.8A6 6 0 0 1 15 5.6M15.8 13.2A6 6 0 0 1 5 14.4" />
          <path d="M15.4 3.4v2.8h-2.8M4.6 16.6v-2.8h2.8" />
        </svg>
      );
  }
}
